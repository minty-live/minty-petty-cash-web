"use client";

import {
  ContactLauncher,
  contactFormData,
  type ContactMessage,
  type ContactReceipt,
} from "@minty/shared/contact";
import { ProfilePanel, SubscriptionsOverviewCard } from "@minty/shared/profile";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useToast } from "@/components/flask/Toasts";
import { SidebarProvider } from "@/components/ui/Sidebar";
import { mintyFetch } from "@/lib/apiClient";
import { profileApi } from "@/lib/profileApi";
import { loadSubscriptions } from "@/lib/subscriptionsApi";
import { isSharePage } from "@/lib/share";
// the chat previews an attached PDF through the shared viewer (user, 2026-12-08)
import "@/lib/filePreview";

/**
 * The app's sidebar around every page but the public share page (`/share/...`, lib/share.ts): a
 * report shared with someone outside the company carries no navigation at all - not even the
 * closed drawer's links in the page. Its PhoneCard (`publicView`) draws no button that opens one.
 *
 * My Profile is the sidebar's second view - the shared panel, over the page, never minty-web's
 * page (the owner, 2026-10-20): this app hands it its Flask calls, its toast and the Subscriptions
 * Overview (subscription-api's list, every page).
 *
 * The Minty cat at the bottom right (`@minty/shared/contact`, owner 2026-11-05) sits in the same
 * shell, so the share page carries none either: its "Talk to Minty" chat posts to Flask's
 * `POST /api/me/contact` (`mintyFetch`; a form since v0.49, carrying any attached files), which
 * mails the team with the person as Reply-To.
 */
const sendContact = (message: ContactMessage) =>
  mintyFetch<ContactReceipt>("/api/me/contact", { method: "POST", form: contactFormData(message) });

// My Profile is switched off for now (the user, 2026-12-09): with no profile slot the
// sidebar draws the person as plain text and the header's initials go to Select Entity
// (@minty/shared's no-slot path). Set to true to bring both doors back.
const MY_PROFILE_ON = false;

export function SidebarShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const toast = useToast();
  if (isSharePage(pathname)) return <>{children}</>;
  const profile = (
    <ProfilePanel
      api={profileApi}
      notify={toast}
      subscriptions={<SubscriptionsOverviewCard load={loadSubscriptions} />}
    />
  );
  // main is the original design (the owner, 2026-10-20); development draws the redesign (v2).
  return (
    <SidebarProvider look="classic" profile={MY_PROFILE_ON ? profile : undefined}>
      {children}
      <ContactLauncher send={sendContact} notify={toast} />
    </SidebarProvider>
  );
}
