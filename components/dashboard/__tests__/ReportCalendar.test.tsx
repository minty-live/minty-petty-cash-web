// The Report Calendar (components/dashboard/ReportCalendar.tsx). The user, 2026-12-08: keep today's
// grid, with Layout E's header (outlined arrows, the month, the counts as pills) and legend (one
// plain line: Submitted · Missing · Selected), all in one bordered card on the white page.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ReportCalendar } from "@/components/dashboard/ReportCalendar";
import type { Home } from "@/lib/dashboard";

const day = () => ({
  id: "r",
  closing_balance: 100,
  bank_deposit: 0,
  xero_integrated: false,
  submitter_first_name: "Olive",
});

const home: Home = {
  server_today: "2026-10-14",
  user_count: 1,
  currency_code: "HKD",
  latest: {
    date: "2026-10-11",
    closing_balance: 100,
    deposit: 0,
    deposit_bank_name: "No deposit",
    deposit_bank_number: "",
    deposit_correction_missing_settings: [],
    can_correct_deposit: true,
    submitter_first_name: "Olive",
  },
  draft: null,
  draft_date: null,
  start_date: null,
  // 10th and 11th submitted; 12th and 13th missing; today the 14th
  published: { "2026-10-10": day(), "2026-10-11": day() },
  today_has_report: false,
  today_is_latest_report: false,
  xero_settings: { complete: true, missing: [] },
  permissions: { read_only: false, correct_deposit: true },
};

const SETTINGS = "https://my.example/entity/x/settings/petty-cash";

const show = (selected: string | null = "2026-10-10") => {
  const onPick = vi.fn();
  const view = render(
    <ReportCalendar home={home} selected={selected} onPick={onPick} settingsHref={SETTINGS} />,
  );
  return { ...view, onPick };
};

describe("ReportCalendar", () => {
  // The user, 2026-12-12: the first report is the start date's - one day open, and a note says why.
  it("before any submitted report, opens only the start date and links Settings", async () => {
    const fresh: Home = {
      ...home,
      published: {},
      latest: { ...home.latest, date: null },
      start_date: "2026-10-03",
    };
    const onPick = vi.fn();
    render(<ReportCalendar home={fresh} selected={null} onPick={onPick} settingsHref={SETTINGS} />);
    const enabled = screen
      .getAllByRole("button")
      .filter((b) => /^\d+$/.test(b.textContent ?? "") && !b.hasAttribute("disabled"));
    expect(enabled.map((b) => b.textContent)).toEqual(["3"]);
    await userEvent.click(enabled[0]);
    expect(onPick).toHaveBeenCalledWith("2026-10-03");
    const note = screen.getByTestId("first-day-note");
    expect(note).toHaveTextContent(
      "Your start date is 3 Oct 2026. To start from another day, change the start date in Settings.",
    );
    expect(within(note).getByRole("link", { name: "Settings" })).toHaveAttribute("href", SETTINGS);
  });

  it("a start date still to come: no day open, and the day it opens", () => {
    const later: Home = {
      ...home,
      published: {},
      latest: { ...home.latest, date: null },
      start_date: "2026-10-20",
    };
    render(
      <ReportCalendar home={later} selected={null} onPick={vi.fn()} settingsHref={SETTINGS} />,
    );
    const enabled = screen
      .getAllByRole("button")
      .filter((b) => /^\d+$/.test(b.textContent ?? "") && !b.hasAttribute("disabled"));
    expect(enabled).toEqual([]);
    expect(screen.getByTestId("first-day-note")).toHaveTextContent(
      "Your first report opens on 20 Oct 2026.",
    );
  });

  it("says nothing once a report is submitted", () => {
    show();
    expect(screen.queryByTestId("first-day-note")).toBeNull();
  });

  it("sits in one bordered card under its heading", () => {
    show();
    const card = screen.getByRole("heading", { name: "Report Calendar" }).nextElementSibling;
    expect(card).toHaveClass("border", "border-border-subtle", "bg-surface-card");
    expect(card).toHaveTextContent("October 2026");
  });

  it("counts the month's submitted and missing days in pills under the month", () => {
    show();
    expect(screen.getByText("2 submitted")).toBeVisible();
    expect(screen.getByText("2 missing")).toBeVisible();
  });

  it("moves the month with the outlined arrows, and hides a pill at 0", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByText("September 2026")).toBeVisible();
    expect(screen.queryByText(/ submitted$/)).toBeNull();
    expect(screen.queryByText(/ missing$/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("October 2026")).toBeVisible();
  });

  it("explains the grid in one line: Submitted · Missing · Selected", () => {
    show();
    const legend = screen.getByTestId("calendar-legend");
    expect(within(legend).getByText("Submitted")).toBeVisible();
    expect(within(legend).getByText("Missing")).toBeVisible();
    expect(within(legend).getByText("Selected")).toBeVisible();
    expect(screen.queryByText("Not Submitted")).toBeNull();
  });

  it("keeps today's grid: 42 days, the same names, the selected day pressed, the future shut", async () => {
    const { container, onPick } = show();
    expect(container.querySelectorAll(".calendar-day")).toHaveLength(42);
    expect(screen.getByRole("button", { name: "10 Oct 2026, submitted" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "12 Oct 2026, not submitted" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "14 Oct 2026, today" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "20 Oct 2026" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "11 Oct 2026, submitted" }));
    expect(onPick).toHaveBeenCalledWith("2026-10-11");
  });
});
