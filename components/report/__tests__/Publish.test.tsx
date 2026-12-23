// The publishing overlay while a report goes to Xero (components/report/Publish.tsx `usePublish`):
// the spinner, the label, the bar and its NN%, the hint; after the cap, "Still publishing to Xero"
// with Check again (the same publish, never a second start) and Close. Since 2026-12-21 it is
// `@minty/shared`'s overlay, the same one Payment Request shows (the user).

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PublishEnd, PublishRun } from "@/lib/publish";

const runs = vi.hoisted(() => [] as { reportId: string; run: PublishRun }[]);
vi.mock("@/lib/publish", async (original) => ({
  ...(await original<typeof import("@/lib/publish")>()),
  runPublish: (reportId: string, run: PublishRun) => {
    runs.push({ reportId, run });
    return () => undefined;
  },
}));

import { ToastProvider } from "@/components/flask/Toasts";
import { usePublish } from "@/components/report/Publish";

function Harness() {
  const publish = usePublish({
    place: "submitted",
    entityId: "360812e1-9f3a-4c21-8e5b-1a2b3c4d5e6f",
    entityName: "DB Test Co",
    onChanged: () => undefined,
  });
  return (
    <>
      <button type="button" onClick={() => publish.ask({ reportId: "r-1", confirm: null })}>
        Publish to Xero
      </button>
      {publish.ui}
    </>
  );
}

const show = () =>
  render(
    <ToastProvider>
      <Harness />
    </ToastProvider>,
  );

const last = () => runs[runs.length - 1].run;

beforeEach(() => {
  runs.length = 0;
});

describe("the publishing overlay", () => {
  it("covers the page with the label, the bar and its percentage, and the hint", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Publish to Xero" }));

    expect(screen.getByRole("dialog", { name: "Publishing to Xero..." })).toBeInTheDocument();
    act(() => last().onProgress(10, "Sending request to Xero..."));

    expect(screen.getByRole("status")).toHaveTextContent("Sending request to Xero...");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("Please do not close or navigate away.")).toBeInTheDocument();
  });

  it("after the cap says it is still going; Check again watches the same publish", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Publish to Xero" }));
    act(() => last().onEnd({ kind: "slow" } as PublishEnd));

    const dialog = screen.getByRole("alertdialog", { name: "Still publishing to Xero" });
    expect(dialog).toHaveTextContent(
      "Publishing is taking longer than expected. Please check again later.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));

    expect(runs).toHaveLength(2);
    expect(runs[1].reportId).toBe("r-1");
    expect(runs[1].run.start).toBe(false);
    expect(screen.getByRole("dialog", { name: "Publishing to Xero..." })).toBeInTheDocument();
  });

  it("Close puts it away", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Publish to Xero" }));
    act(() => last().onEnd({ kind: "slow" } as PublishEnd));

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes when the publish ends", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Publish to Xero" }));
    act(() => last().onEnd({ kind: "failed" } as PublishEnd));

    expect(screen.queryByRole("dialog", { name: /Publishing to Xero/ })).toBeNull();
  });
});
