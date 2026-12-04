/**
 * Petty Cash switched off mid-session (known gap 2026-12-02): petty-cash-api refuses every call
 * with 403 `code: "module_off"` and a `reason` - `"trial_ended"` (the free trial is over: expired
 * by subscription-api's hourly pass, or past `trial_end` and certain to be) or `"module_off"`
 * (cancelled, never subscribed, switched off).
 *
 * The API client (lib/apiClient.ts) records the first such refusal here; ModuleOffDialog (in the
 * root layout) then says why, with the one way on - the hub's Module & Subscription tab - and
 * the error toasts the screens would have shown for it, and for every call after it, are dropped
 * (components/flask/Toasts.tsx): the dialog says it once instead of one toast per action.
 */

export const MODULE_OFF_CODE = "module_off";

export type ModuleOffReason = "trial_ended" | "module_off";

/** A 403 from petty-cash-api's module gate. */
export function isModuleOff(status: number, body: unknown): boolean {
  return (
    status === 403 &&
    !!body &&
    typeof body === "object" &&
    (body as { code?: unknown }).code === MODULE_OFF_CODE
  );
}

function reasonOf(body: unknown): ModuleOffReason {
  return (body as { reason?: unknown }).reason === "trial_ended" ? "trial_ended" : "module_off";
}

let current: ModuleOffReason | null = null;
const listeners = new Set<() => void>();

/** Record the refusal (the first one wins) and tell the dialog. */
export function announceModuleOff(body: unknown): void {
  if (current !== null) return;
  current = reasonOf(body);
  listeners.forEach((listener) => listener());
}

/** Why Petty Cash is off, or null while it is on - `useSyncExternalStore`'s snapshot. */
export function moduleOffReason(): ModuleOffReason | null {
  return current;
}

export function subscribeModuleOff(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function _resetModuleOffForTests(): void {
  current = null;
  listeners.clear();
}
