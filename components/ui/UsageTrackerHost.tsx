"use client";

/**
 * Page and error tracking for Petty Cash (`@minty/shared/usageTracker`, the user, 2026-12-22): a
 * `page_view` with its load time and a `page_leave` per route, named by its TEMPLATE; errors
 * from the shared pieces, the toasts and the crash screen. The cookie token says who and which
 * company - verified by accounts-api, never trusted. Drawn once, in app/layout.tsx.
 */

import { UsageTracker } from "@minty/shared/usageTracker";

import { getAuth } from "@/lib/auth";
import { env } from "@/lib/env";

/** A report's step is part of the screen (`.../reports/[reportId]/expense`), never its id. */
const STEP = /^[a-z][a-z-]{0,23}$/;

export function UsageTrackerHost() {
  return (
    <UsageTracker
      app="petty_cash"
      accountsApiUrl={env.ACCOUNTS_API_URL}
      appVersion={env.APP_VERSION}
      getToken={() => getAuth()?.token}
      getEntityId={() => getAuth()?.entityId}
      screenFor={(template, params) =>
        typeof params.step === "string" && STEP.test(params.step)
          ? template.replace("[step]", params.step)
          : template
      }
    />
  );
}
