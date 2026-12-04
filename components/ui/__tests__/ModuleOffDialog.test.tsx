// Petty Cash switched off mid-session (known gap 2026-12-02): company MY's trial ended at 13:13, the
// module went off at the 14:00 pass, and adding a supplier answered seven error toasts. Now the first
// refusal (403 `code: module_off`) opens one dialog with the way to Module & Subscription, and no
// error toast follows it.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, useToast } from "@/components/flask/Toasts";
import { ModuleOffDialog } from "@/components/ui/ModuleOffDialog";
import { pettyCashFetch } from "@/lib/apiClient";
import { setAuth } from "@/lib/auth";
import { env } from "@/lib/env";
import { _resetHandoffForTests } from "@/lib/handoff";
import { _resetModuleOffForTests } from "@/lib/moduleOff";

const ENTITY = "7e3d3107-9f3a-4c21-8e5b-1a2b3c4d5e6f";

function refuse(reason: "trial_ended" | "module_off") {
  return new Response(
    JSON.stringify({ error: "Your Petty Cash free trial has ended.", code: "module_off", reason }),
    { status: 403 },
  );
}

type Show = ReturnType<typeof useToast>;
const held: { toast: Show } = { toast: () => undefined };
const toast: Show = (message, kind) => held.toast(message, kind);

function ToastGrab({ onReady }: { onReady: (show: Show) => void }) {
  const show = useToast();
  useEffect(() => onReady(show), [show, onReady]);
  return null;
}

function mount() {
  render(
    <ToastProvider>
      <ToastGrab onReady={(show) => (held.toast = show)} />
      <ModuleOffDialog />
    </ToastProvider>,
  );
}

beforeEach(() => {
  _resetModuleOffForTests();
  setAuth("tok", ENTITY, "MY");
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  _resetModuleOffForTests();
  _resetHandoffForTests();
});

describe("ModuleOffDialog", () => {
  it("stays hidden while Petty Cash is on", () => {
    mount();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says the trial ended and links to the company's Module & Subscription tab", async () => {
    vi.mocked(fetch).mockResolvedValue(refuse("trial_ended"));
    mount();
    await act(async () => {
      await expect(pettyCashFetch("/suppliers", { method: "POST" })).rejects.toMatchObject({
        status: 403,
      });
    });

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Your free trial has ended")).toBeTruthy();
    const go = screen.getByRole("link", { name: "Subscribe" });
    const next = new URL(go.getAttribute("href") ?? "").searchParams.get("next");
    expect(next).toBe(`/entity/${ENTITY.slice(0, 8)}/my/settings/modules`);
  });

  it("offers the company list as the way out, for someone who cannot subscribe", async () => {
    const go = vi.fn<(url: string) => void>();
    _resetHandoffForTests(go);
    vi.mocked(fetch).mockResolvedValue(refuse("module_off"));
    mount();
    await act(async () => {
      await expect(pettyCashFetch("/home")).rejects.toMatchObject({ status: 403 });
    });

    fireEvent.click(screen.getByRole("button", { name: "Company list" }));

    expect(go).toHaveBeenCalledWith(`${env.ACCOUNTS_API_URL}/entity`);
  });

  it("names a module that is simply off without talking of a trial", async () => {
    vi.mocked(fetch).mockResolvedValue(refuse("module_off"));
    mount();
    await act(async () => {
      await expect(pettyCashFetch("/home")).rejects.toMatchObject({ status: 403 });
    });
    expect(screen.getByText("Petty Cash is switched off")).toBeTruthy();
  });

  it("drops the error toasts once it is up - one dialog, not one toast per action", async () => {
    vi.mocked(fetch).mockImplementation(async () => refuse("trial_ended"));
    mount();
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await pettyCashFetch("/suppliers", { method: "POST" }).catch((err: Error) =>
          toast(err.message),
        );
      });
    }
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    act(() => toast("Saved", "success"));
    expect(screen.getByRole("status").textContent).toContain("Saved");
  });
});
