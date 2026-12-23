/**
 * The one way this app talks to its backends:
 *
 * - `pettyCashFetch` - Petty Cash's bearer API in Flask, `/api/petty-cash/v1/companies/<id>/...`
 *   (Minty `blueprints/petty_cash_api`, docs/features/petty-cash-api.md). The company is in the
 *   path and nowhere else; Flask checks it against membership on every call.
 * - `mintyFetch` - Flask's hub surface (`/api/me/profile`) for the sidebar's person.
 * - `subscriptionFetch` - minty-subscription-api's person-scoped `/api/me/*` for its Subscriptions.
 *
 * All three share everything below except where they go:
 * - The bearer is the cookie token (lib/auth.ts). Never `X-Entity-Id`: Flask's CORS allows only
 *   `Authorization` and `Content-Type`, so the header would fail every preflight.
 * - A 401 means the token has lapsed (or was never valid): the browser goes back through Flask's
 *   re-handoff (lib/handoff.ts) and the call rejects. Nothing retries, nothing refreshes. A 401
 *   carrying `reason: "session_expired"` (the hub sign-in behind the token has ended, 2026-11-19)
 *   goes to `sessionExpired` instead: "Your session has expired", then the sign-in page with
 *   the way back to this page (lib/sessionExpired.ts).
 * - Every other non-2xx rejects with an `ApiError` carrying the status and the body's `error`
 *   sentence - the API answers `{"error": "<sentence>"}`, and screens show it as it stands.
 * - Every call sends a fresh `X-Request-ID` and this tab's `X-Minty-Session` (ui_event,
 *   2026-12-22): the API's error row carries both, a refusal's `requestId` names the call, and
 *   the failure is noted so the error toast it causes names it too (`noteFailure`).
 */

import { goToTermsPanel, isTermsOwed } from "@minty/shared/termsOwed";
import { noteFailure, tabSessionId, uuid } from "@minty/shared/tracker";

import { getAuth } from "@/lib/auth";
import { env } from "@/lib/env";
import { redirectToHandoff, sessionExpired, termsPanelAddress } from "@/lib/handoff";
import { announceModuleOff, isModuleOff } from "@/lib/moduleOff";
import { isSessionExpired } from "@/lib/sessionExpired";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  /** The `X-Request-ID` the refused call was sent with. */
  readonly requestId: string | null;

  constructor(
    status: number,
    message: string,
    body: unknown = null,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.requestId = requestId;
  }
}

/** Shown when a backend gave no sentence of its own - the same fallback Flask uses. */
export const HOUSE_FALLBACK = "Something went wrong on our side. Please try again.";
const SESSION_ENDED = "Your session has ended. Signing you back in…";

export type ApiRequest = Omit<RequestInit, "body"> & {
  /** JSON body; serialised here. */
  json?: unknown;
  /** A multipart body (a file upload); the browser writes its Content-Type and boundary. */
  form?: FormData;
  /** Query string, appended to the path. */
  query?: Record<string, string | number | boolean | undefined>;
  /**
   * What a 401 means to the caller. `"handoff"` (the default): the token lapsed, so the browser
   * goes back through Flask for a fresh one. `"reject"`: only reject - for a read that is
   * decoration (the header's initials), which must never move the page.
   */
  onUnauthorized?: "handoff" | "reject";
};

function withQuery(path: string, query?: ApiRequest["query"]): string {
  if (!query) return path;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${path}${path.includes("?") ? "&" : "?"}${s}` : path;
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function errorSentence(body: unknown): string | null {
  if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
    return (body as { error: string }).error;
  }
  return null;
}

/** The call itself: the bearer, a 401 back through Flask, any other failure an `ApiError`. */
async function send(
  base: string,
  path: string,
  init: ApiRequest,
  accept: string,
): Promise<Response> {
  const { json, form, query, headers: extraHeaders, onUnauthorized = "handoff", ...rest } = init;
  const auth = getAuth();

  const headers = new Headers(extraHeaders);
  headers.set("Accept", accept);
  if (auth?.token) headers.set("Authorization", `Bearer ${auth.token}`);
  if (json !== undefined) headers.set("Content-Type", "application/json");
  const requestId = uuid();
  headers.set("X-Request-ID", requestId);
  headers.set("X-Minty-Session", tabSessionId());

  let res: Response;
  try {
    res = await fetch(`${base}${withQuery(path, query)}`, {
      ...rest,
      headers,
      body: form ?? (json === undefined ? undefined : JSON.stringify(json)),
    });
  } catch (dropped) {
    noteFailure(dropped);
    throw dropped;
  }

  if (res.status === 401) {
    // The sign-in behind the token has ended (`reason: session_expired`, 2026-11-19): say so and
    // go to sign in - whatever the caller asked a 401 to mean. Any other 401: a fresh token.
    if (isSessionExpired(await readBody(res).catch(() => null))) sessionExpired();
    else if (onUnauthorized === "handoff") redirectToHandoff();
    throw new ApiError(401, SESSION_ENDED);
  }
  if (!res.ok) {
    const body = await readBody(res);
    // The person owes the Terms (the T&C rework, 2026-12-02): the hub's acceptance panel, once.
    if (isTermsOwed(res.status, body)) goToTermsPanel(termsPanelAddress());
    // Petty Cash is off - its free trial ended mid-session, say (2026-12-04): the dialog says so,
    // with the way to Module & Subscription, in place of an error toast per action.
    if (isModuleOff(res.status, body)) announceModuleOff(body);
    const refused = new ApiError(
      res.status,
      errorSentence(body) ?? HOUSE_FALLBACK,
      body,
      requestId,
    );
    noteFailure(refused);
    throw refused;
  }
  return res;
}

async function requestJson<T>(base: string, path: string, init: ApiRequest): Promise<T> {
  const res = await send(base, path, init, "application/json");
  return (await readBody(res)) as T;
}

/** The company the cookie is for - every Petty Cash API path is under it. */
function companyBase(): string {
  const entityId = getAuth()?.entityId ?? "";
  if (!entityId) {
    // No company means no token worth sending: go and get one rather than call with a hole.
    redirectToHandoff();
    throw new ApiError(401, SESSION_ENDED);
  }
  return `${env.PETTY_CASH_API_URL}/api/petty-cash/v1/companies/${encodeURIComponent(entityId)}`;
}

/**
 * Call Petty Cash's API for the cookie's company. `path` is relative to the company - `""` for
 * the company itself, `"/home"`, `"/reports/<id>"` - and the parsed JSON comes back.
 */
export async function pettyCashFetch<T = unknown>(path: string, init: ApiRequest = {}): Promise<T> {
  return requestJson<T>(companyBase(), path, init);
}

/**
 * A file from Petty Cash's API for the cookie's company - a receipt's bytes - as a Blob typed by
 * the answer's Content-Type, for an object URL. Fails as `pettyCashFetch` does.
 */
export async function pettyCashBlob(path: string, init: ApiRequest = {}): Promise<Blob> {
  const res = await send(companyBase(), path, init, "*/*");
  return res.blob();
}

/**
 * The file name a `Content-Disposition` header gives (`filename*=UTF-8''...` first, then
 * `filename=`, quoted or not), or null. Cross-origin, the browser shows the header only when the
 * API lists it in `Access-Control-Expose-Headers`.
 */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim().replace(/^"|"$/g, "")) || null;
    } catch {
      // a malformed escape: fall through to the plain name
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/.exec(header);
  const name = plain ? (plain[2] ?? plain[1]).trim() : "";
  return name || null;
}

/**
 * A download from Petty Cash's API for the cookie's company - its bytes and the name its
 * `Content-Disposition` gives (null when there is none or the browser hides it). Fails as
 * `pettyCashFetch` does, so a refusal's sentence is the `ApiError`'s message.
 */
export async function pettyCashDownload(
  path: string,
  init: ApiRequest = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await send(companyBase(), path, init, "*/*");
  return {
    blob: await res.blob(),
    filename: filenameFromDisposition(res.headers.get("Content-Disposition")),
  };
}

/** The only paths `pettyCashPublicFetch` may call. */
const PUBLIC_SURFACE = "/api/petty-cash/v1/public/";

/**
 * Petty Cash's PUBLIC surface (`/api/petty-cash/v1/public/...`): a shared report, read by someone
 * outside the company. It is never `send`: no bearer even when the person happens to be signed in
 * (the token must not travel with a link meant for anyone), no cookies, no referrer (the page's
 * address carries the link's secret), nothing cached, and a 401 is just a refusal - no hand-off.
 * Rejects with an `ApiError` carrying the status; its message is the house sentence, never the
 * answer's text, so nothing from the request can reach the screen through it.
 */
export async function pettyCashPublicFetch<T = unknown>(path: string): Promise<T> {
  if (!path.startsWith(PUBLIC_SURFACE))
    throw new Error("pettyCashPublicFetch calls only the public surface");
  const res = await fetch(`${env.PETTY_CASH_API_URL}${path}`, {
    headers: new Headers({ Accept: "application/json" }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  const body = await readBody(res);
  if (!res.ok) throw new ApiError(res.status, HOUSE_FALLBACK, body);
  return body as T;
}

/** Flask's hub surface (`/api/me/profile`); a company travels as `?entity=`. */
export function mintyFetch<T = unknown>(path: string, init: ApiRequest = {}): Promise<T> {
  return requestJson<T>(env.ACCOUNTS_API_URL, path, init);
}

/** minty-subscription-api's person-scoped `/api/me/*`. */
export function subscriptionFetch<T = unknown>(path: string, init: ApiRequest = {}): Promise<T> {
  return requestJson<T>(env.SUBSCRIPTION_API_URL, path, init);
}
