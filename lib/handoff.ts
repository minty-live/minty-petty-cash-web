/**
 * Getting a token, and getting a new one.
 *
 * This app never mints a token and never refreshes one: Flask is the single minter. Both the
 * first arrival and a lapsed session go through Flask's login-gated
 * `GET /handoff/petty-cash-web?next=<path>&entity_id=<company>` (Minty
 * `blueprints/entity/routes/modules.py`): with a live Flask session it mints the module token and
 * sends the browser straight back to `/landing?token=…&next=<path>` here - a silent round trip,
 * because Flask's session outlives the 30-minute token; without one it shows the login first and
 * then does the same. minty-web's lib/handoff.ts, for this app's route.
 *
 * The company is the cookie's id when there is one, else the address's own `<shortid>/<name>`
 * (the cookie lapses with the token, so after a lapse the address is all this app knows) - Flask
 * accepts either.
 *
 * Flask is a backend only (the owner, 2026-10-16): no screen here links to a Flask PAGE. The
 * Flask addresses this app may build are all here - the hand-offs below, which mint a token and
 * redirect, `/logout`, and an old caller's backend path passed on after the host switch
 * (`flaskBackendUrl`) - plus the APIs in lib/apiClient.ts (`no_flask_pages` guard test).
 */

import { safeNextPath } from "@minty/shared/safeNext";
import { termsPanelUrl } from "@minty/shared/termsOwed";

import { clearAuth, getAuth } from "@/lib/auth";
import { companyRefFromPath } from "@/lib/companyPages";
import { env } from "@/lib/env";
import { sessionExpiredShown, showSessionExpired } from "@/lib/sessionExpired";

/** Where a hand-off with nowhere better to go lands: the company's Petty Cash, via the root. */
export const APP_HOME = "/";

/** A path this app may land on after the handoff (`@minty/shared/safeNext` has the rule). */
export function safeNext(raw: string | null | undefined, fallback: string = APP_HOME): string {
  return safeNextPath(raw, fallback);
}

/**
 * `origin` is where Flask should hand back to: the page's own origin, or - in the proxy, which
 * runs on the server - the request's. Flask uses it only for a branch preview set (Minty
 * `blueprints/shared/preview_origin.py`) and ignores it everywhere else.
 */
export function handoffUrl(next: string, company?: string, origin?: string): string {
  const safe = safeNext(next);
  const qs = new URLSearchParams({ next: safe });
  const entity = company || companyRefFromPath(safe);
  if (entity) qs.set("entity_id", entity);
  return withReturnOrigin(
    `${env.ACCOUNTS_API_URL}/handoff/petty-cash-web?${qs.toString()}`,
    origin,
  );
}

/**
 * minty-web's page `next` through Flask's login-gated `GET /handoff/minty-web` (it mints
 * minty-web's token and redirects), scoped to `entityId` when given. `origin` as for `handoffUrl`
 * (the proxy passes the request's).
 */
export function hubUrl(next: string, entityId?: string, origin?: string): string {
  const qs = new URLSearchParams({ next });
  if (entityId) qs.set("entity_id", entityId);
  return withReturnOrigin(`${env.ACCOUNTS_API_URL}/handoff/minty-web?${qs.toString()}`, origin);
}

/**
 * Petty Cash Settings at accounts-api's company address (`/entity/<shortid>/<name>/settings/
 * petty-cash`), whose gated hand-off (the CoA permission, Petty Cash on) opens the hub's tab - the
 * page is minty-web's since 2026-11-10 (owner). Where this app's old address for it sends people.
 */
export function hubPettyCashSettingsUrl(ref: string, slug: string): string {
  return `${env.ACCOUNTS_API_URL}/entity/${encodeURIComponent(ref)}/${encodeURIComponent(slug)}/settings/petty-cash`;
}

/**
 * The payments app's home (`/entity/<id>/payment-request`), through accounts-api's hand-off that
 * mints its token - or its old settings address (`/entity/<id>/settings/payment-request`), which
 * accounts-api now sends to the hub's Payment Settings tab (2026-11-10). Neither is a Flask page.
 */
export function paymentsUrl(entityId: string, page: "home" | "settings"): string {
  const id = encodeURIComponent(entityId);
  return withReturnOrigin(
    page === "home"
      ? `${env.ACCOUNTS_API_URL}/entity/${id}/payment-request`
      : `${env.ACCOUNTS_API_URL}/entity/${id}/settings/payment-request`,
  );
}

/**
 * Flask's BACKEND paths - never a page: routes that mint a token and redirect, take an OAuth or
 * an email link's return, or answer JSON. Before the host switch they were served on
 * `pettycash.dailyminty.com`, which is this app's host now, so an old caller (Xero's registered
 * `/callback`, a sign-in or invitation email, an API client) is sent on to the same path on
 * accounts-api (proxy.ts, lib/oldLinks.ts):
 *
 * - `/handoff/...` - the hand-offs (`/handoff/petty-cash-web`, `/handoff/minty-web`);
 * - `/api/...`, `/minty/api/...` - Flask's JSON APIs;
 * - `/callback`, `/xero_auth`, `/xero_connect`, `/xero_reconnect` - Xero's OAuth;
 * - `/logout`; `/auth/...` (the email sign-in hand-off); `/invitation/accept/<token>` (validates
 *   the invitation and bounces to minty-web's sign-in);
 * - the payments app's hand-offs: `/entity/<company>/payment-request`,
 *   `/entity/<company>/settings/payment-request`, and their older `/entity/<uuid>/bills` and
 *   `/entity/settings/payments/<uuid>`.
 */
const FLASK_BACKEND = [
  /^\/(?:handoff|api|auth)(?:\/|$)/,
  /^\/minty\/api(?:\/|$)/,
  /^\/(?:callback|logout|xero_auth|xero_connect|xero_reconnect)$/,
  /^\/invitation\/accept\/[^/]+$/,
  /^\/entity\/(?:[0-9a-fA-F]{8}\/[^/]+|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\/(?:settings\/)?payment-request$/,
  /^\/entity\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\/bills$/,
  /^\/entity\/settings\/payments\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/,
];

/** True for one of Flask's backend paths (above), and never for a page. */
export function isFlaskBackendPath(path: string): boolean {
  return FLASK_BACKEND.some((re) => re.test(path));
}

/** The same backend path and query on accounts-api, or null for anything that is not one. */
export function flaskBackendUrl(backendPath: string, search: string): string | null {
  return isFlaskBackendPath(backendPath) ? `${env.ACCOUNTS_API_URL}${backendPath}${search}` : null;
}

/** accounts-api's base: where `/landing` swaps the one-time code for this app's token (gap 4). */
export const accountsApiUrl = (): string => env.ACCOUNTS_API_URL;

/** Flask's `/logout`: ends the session everywhere - POST only (`postNavigate`). */
/** The hub's acceptance panel (the T&C rework, 2026-12-02): accounts-api's company list hand-off,
 * where minty-web opens it - for a call refused because the Terms are owed (lib/apiClient.ts). */
export function termsPanelAddress(): string {
  return termsPanelUrl(env.ACCOUNTS_API_URL);
}

export function logoutUrl(): string {
  return `${env.ACCOUNTS_API_URL}/logout`;
}

/** `url` (a Flask address) naming this app's origin as `return_origin`; unchanged with none. */
export function withReturnOrigin(url: string, origin?: string): string {
  const own = origin ?? (typeof window === "undefined" ? undefined : window.location.origin);
  if (!own) return url;
  const target = new URL(url);
  target.searchParams.set("return_origin", own);
  return target.toString();
}

type Navigate = (url: string) => void;

const defaultNavigate: Navigate = (url) => {
  window.location.href = url;
};

let navigate: Navigate = defaultNavigate;
let redirecting = false;

/**
 * Send the browser to Flask for a fresh token, once. Several requests in flight fail together
 * on an expired token, and each one reassigning `location.href` while the first navigation is
 * already under way is how a redirect turns into a flicker.
 */
export function redirectToHandoff(next?: string, company?: string) {
  if (redirecting || sessionExpiredShown() || typeof window === "undefined") return;
  redirecting = true;
  const entity = company ?? (getAuth()?.entityId || undefined);
  clearAuth();
  const target = next ?? window.location.pathname + window.location.search;
  navigate(handoffUrl(target, entity));
}

/**
 * The hub's sign-in page when the sign-in behind the token has ENDED (lib/sessionExpired.ts,
 * 2026-11-19): accounts-api's front door (`/`), which sends the person to minty-web's `/login` -
 * the right copy of it on a preview set - with `next` = the re-hand-off (a path on accounts-api)
 * back to this page; someone signed in again meanwhile (another tab) goes straight back.
 */
export function sessionExpiredLoginUrl(company?: string): string {
  const entity = company ?? (getAuth()?.entityId || undefined);
  const back = new URL(handoffUrl(window.location.pathname + window.location.search, entity));
  return `${env.ACCOUNTS_API_URL}/?${new URLSearchParams({ next: back.pathname + back.search }).toString()}`;
}

/** "Your session has expired": the cookie cleared, then `showSessionExpired` - once. */
export function sessionExpired(company?: string) {
  if (sessionExpiredShown() || typeof window === "undefined") return;
  const url = sessionExpiredLoginUrl(company);
  clearAuth();
  showSessionExpired(url);
}

/** The company list: accounts-api's `/entity`, which hands the browser to minty-web's list
 * (ModuleOffDialog's Company list) - the same hand-off the Terms panel opens on. */
export function companyListAddress(): string {
  return termsPanelUrl(env.ACCOUNTS_API_URL);
}

/** Leave the app for another Minty address through the same seam (tests capture it). */
export function leaveTo(url: string) {
  navigate(url);
}

/**
 * Leave by a top-level form POST (no body) - Minty's `/logout` answers a GET with 405 and takes a
 * POST only from a front end's `Origin`. Never `fetch` (the session cookie and the 302 belong to
 * the browser's navigation). The meta first: this app's `Referrer-Policy: same-origin` makes the
 * browser send `Origin: null` on a cross-origin POST, and `strict-origin` names only the origin -
 * what `Origin` says anyway, never a path or query. The page is leaving, so it stays.
 */
export function postNavigate(url: string) {
  const meta = document.createElement("meta");
  meta.name = "referrer";
  meta.content = "strict-origin";
  document.head.appendChild(meta);
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url;
  form.hidden = true;
  document.body.appendChild(form);
  form.submit();
}

/** Test seam: forget that a redirect is under way, and optionally capture the navigation
 * instead of assigning `location.href` (jsdom does not allow `location` to be replaced). */
export function _resetHandoffForTests(capture?: Navigate) {
  redirecting = false;
  navigate = capture ?? defaultNavigate;
}
