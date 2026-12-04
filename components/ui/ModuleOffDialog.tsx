"use client";

import { useSyncExternalStore } from "react";

import { QuestionDialog } from "@/components/ui/QuestionDialog";
import { getAuthSnapshot } from "@/lib/auth";
import { companyListAddress, leaveTo } from "@/lib/handoff";
import { moduleOffReason, subscribeModuleOff } from "@/lib/moduleOff";
import { settingsTabUrl } from "@/lib/settings";

const noAuth = () => null;
const noReason = () => null;

/**
 * Petty Cash switched off mid-session (lib/moduleOff.ts; known gap 2026-12-02): minty-web's question
 * dialog, which cannot be dismissed: Subscribe (to Module & Subscription, the company's tab in the
 * hub, where an ended trial reads "Trial Expired" beside Activate Subscription) or Company list
 * (owner, 2026-12-04 - for someone who cannot subscribe, a cashier say). Mounted once, in the root
 * layout; it shows on the first refusal and stays. minty-payment-request-web's ModuleOffDialog is
 * its twin.
 */
export function ModuleOffDialog() {
  const reason = useSyncExternalStore(subscribeModuleOff, moduleOffReason, noReason);
  const auth = useSyncExternalStore(subscribeModuleOff, getAuthSnapshot, noAuth);
  if (reason === null || !auth?.entityId) return null;

  const stay = () => undefined; // it cannot be dismissed: Escape and the backdrop do nothing
  const trialEnded = reason === "trial_ended";
  return (
    <QuestionDialog
      title={trialEnded ? "Your free trial has ended" : "Petty Cash is switched off"}
      image="dont"
      entityName={auth.entityName || null}
      busy={false}
      backLabel="Company list"
      confirmLabel="Subscribe"
      confirmHref={settingsTabUrl(auth.entityId, auth.entityName, "modules")}
      onConfirm={stay}
      onBack={() => leaveTo(companyListAddress())}
      onDismiss={stay}
    >
      <p>
        {trialEnded
          ? "This company's free trial of Petty Cash has ended. Subscribe in Module & Subscription to keep using it - what you have saved is kept."
          : "Petty Cash isn't switched on for this company. An admin can turn it on in Module & Subscription."}
      </p>
    </QuestionDialog>
  );
}
