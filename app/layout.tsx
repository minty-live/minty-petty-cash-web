import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";

import { ToastProvider } from "@/components/flask/Toasts";
import { ModuleOffDialog } from "@/components/ui/ModuleOffDialog";
import { SidebarShell } from "@/components/ui/SidebarShell";
import { UsageTrackerHost } from "@/components/ui/UsageTrackerHost";

import { ThemeScript } from "@minty/shared/theme";
import { SessionExpiredHost } from "@minty/shared/ui";
import "./globals.css";

// The face every Minty app sets (minty-web's and minty-payment-request-web's app/layout.tsx):
// a page here must read as one of theirs, with only the contents differing.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Petty Cash",
  description: "Petty Cash - the day's cash, the expenses and the reports.",
  // A shared link's preview card: the image is app/opengraph-image.png (and twitter-image.png).
  openGraph: { siteName: "Minty", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// The sidebar, with My Profile as its sheet (@minty/shared/profile, wired in SidebarShell). None on
// the public share page (SidebarShell).
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      {/* The theme - Auto (the device), Light or Dark, from the sidebar's button - drawn before the
          first paint so Dark never flashes white (@minty/shared/theme). */}
      <head>
        <ThemeScript />
      </head>
      <body className="m-0 min-w-0 overflow-x-clip antialiased">
        <ToastProvider>
          <SidebarShell>{children}</SidebarShell>
          <ModuleOffDialog />
        </ToastProvider>
        <SessionExpiredHost />
        <UsageTrackerHost />
      </body>
    </html>
  );
}
