// The dashboard's rules (../dashboard.ts), ported from Flask's entity_dashboard_v2.html.

import { describe, expect, it } from "vitest";

import {
  balanceFor,
  catchUpDay,
  catchUpWarning,
  CHOOSE_CURRENCY,
  dayState,
  isToday,
  selectedDay,
  depositToConfirm,
  firstDayNote,
  firstReportDay,
  isClickable,
  lastEditText,
  monthCounts,
  needsOpening,
  NO_CURRENCY,
  PREVIOUS_DAY_FIRST,
  setupMissing,
  startProblem,
  stepStates,
  type Home,
} from "@/lib/dashboard";

const TODAY = "2026-10-14";

function home(over: Partial<Home> = {}): Home {
  return {
    server_today: TODAY,
    user_count: 1,
    currency_code: "HKD",
    latest: {
      date: null,
      closing_balance: 0,
      deposit: 0,
      deposit_bank_name: "No deposit",
      deposit_bank_number: "",
      deposit_correction_missing_settings: [],
      can_correct_deposit: true,
      submitter_first_name: null,
    },
    draft: null,
    draft_date: null,
    start_date: null,
    published: {},
    today_has_report: false,
    today_is_latest_report: false,
    xero_settings: { complete: true, missing: [] },
    permissions: { read_only: false, correct_deposit: true },
    ...over,
  };
}

function day(closing = 100, deposit = 0) {
  return {
    id: "r",
    closing_balance: closing,
    bank_deposit: deposit,
    xero_integrated: false,
    submitter_first_name: "Olive",
  };
}

describe("the calendar", () => {
  const withReports = home({ published: { "2026-10-10": day(80), "2026-10-11": day(90) } });

  it("draws today, submitted days, missing days, the next day and the rest", () => {
    expect(dayState(withReports, TODAY)).toBe("open"); // today is a marker, not a state
    expect(dayState(withReports, "2026-10-10")).toBe("submitted");
    expect(dayState(withReports, "2026-10-13")).toBe("missing");
    expect(dayState(withReports, "2026-10-12")).toBe("missing"); // missing wins over clickable
    expect(dayState(withReports, "2026-10-09")).toBe("idle"); // before the first report
    expect(dayState(withReports, "2026-10-20")).toBe("idle");
  });

  it("opens only today, submitted days and the day after the last report", () => {
    expect(isClickable(withReports, TODAY)).toBe(true);
    expect(isClickable(withReports, "2026-10-11")).toBe(true);
    expect(isClickable(withReports, "2026-10-12")).toBe(true);
    expect(isClickable(withReports, "2026-10-13")).toBe(false);
  });

  it("before any report, opens the past from the onboarding floor up to today", () => {
    const fresh = home({ draft_date: "2026-10-01" });
    expect(isClickable(fresh, "2026-10-01")).toBe(true);
    expect(isClickable(fresh, "2026-09-30")).toBe(false);
    expect(isClickable(home(), "2020-01-01")).toBe(true); // no floor at all
  });

  // The user, 2026-12-12: the first report is the start date's and no other day's.
  it("before any submitted report, only the start date can be picked", () => {
    const fresh = home({ start_date: "2026-10-05" });
    expect(isClickable(fresh, "2026-10-05")).toBe(true);
    expect(isClickable(fresh, "2026-10-04")).toBe(false);
    expect(isClickable(fresh, "2026-10-06")).toBe(false);
    expect(isClickable(fresh, TODAY)).toBe(false);
    expect(dayState(fresh, "2026-10-04")).toBe("idle");
    const both = home({ start_date: "2026-10-05", draft_date: "2026-10-05" });
    expect(isClickable(both, "2026-10-06")).toBe(false);
    // a start date still to come: nothing until it arrives
    const later = home({ start_date: "2026-10-20" });
    expect(isClickable(later, "2026-10-20")).toBe(false);
    expect(isClickable(later, TODAY)).toBe(false);
  });

  // The user, 2026-12-07: a company reporting since its start date with nothing submitted yet saw
  // no red day at all - Not Submitted counts from the day reporting starts, not the first report.
  it("before any report, marks the days from the onboarding start date to yesterday not submitted", () => {
    const fresh = home({ start_date: "2026-10-05", draft_date: "2026-10-08" });
    expect(dayState(fresh, "2026-10-04")).toBe("idle"); // before the start date
    expect(dayState(fresh, "2026-10-05")).toBe("missing");
    expect(dayState(fresh, "2026-10-08")).toBe("missing"); // the draft's day is not submitted either
    expect(dayState(fresh, "2026-10-13")).toBe("missing");
    expect(dayState(fresh, TODAY)).toBe("idle"); // never red: the day is not over (and not the start date)
    expect(dayState(fresh, "2026-10-15")).toBe("idle"); // the future is never red, nor open
  });

  it("without a start date, counts from the earliest draft's day", () => {
    const fresh = home({ draft_date: "2026-10-08" });
    expect(dayState(fresh, "2026-10-07")).toBe("idle");
    expect(dayState(fresh, "2026-10-08")).toBe("missing");
    expect(dayState(fresh, "2026-10-13")).toBe("missing");
  });

  it("marks nothing before the start date arrives, and nothing without a start or a draft", () => {
    expect(dayState(home({ start_date: "2026-10-20" }), "2026-10-13")).not.toBe("missing");
    expect(dayState(home(), "2026-10-13")).not.toBe("missing");
  });

  // The user, 2026-12-07: today is a quiet marker with no legend item, so it shows its real state.
  it("draws today in its own state - submitted once reported - and marks it apart", () => {
    const reported = home({ published: { "2026-10-13": day(), [TODAY]: day() } });
    expect(dayState(reported, TODAY)).toBe("submitted");
    expect(isToday(reported, TODAY)).toBe(true);
    expect(isToday(reported, "2026-10-13")).toBe(false);
  });

  // "Selected report" (the user, 2026-12-07): the report on screen - the day clicked, else the open
  // draft Daily Report Progress shows, else none.
  it("selects the clicked day, else the open draft's day, else nothing", () => {
    const draft = {
      id: "d",
      current_section: "sales",
      completed_sections: [],
      last_edit_seconds: 1,
    };
    const withDraft = home({ draft, draft_date: "2026-10-08" });
    expect(selectedDay(withDraft, "2026-10-10")).toBe("2026-10-10");
    expect(selectedDay(withDraft, null)).toBe("2026-10-08");
    expect(selectedDay(home({ draft_date: "2026-10-08" }), null)).toBeNull(); // no open draft
    expect(selectedDay(home(), null)).toBeNull();
  });

  it("once reports exist, counts from the first report as before", () => {
    const h = home({ start_date: "2026-10-01", published: { "2026-10-10": day() } });
    expect(dayState(h, "2026-10-05")).not.toBe("missing");
    expect(dayState(h, "2026-10-11")).toBe("missing");
  });

  it("counts the shown month's submitted and missing days for the header's pills (2026-12-08)", () => {
    // October (month 9): 10th and 11th submitted; 12th and 13th missing; today the 14th is open
    expect(monthCounts(withReports, 2026, 9)).toEqual({ submitted: 2, missing: 2 });
    // another month counts only its own days
    expect(monthCounts(withReports, 2026, 8)).toEqual({ submitted: 0, missing: 0 });
    const nov = home({ published: { "2026-10-31": day(), "2026-11-01": day() } });
    expect(monthCounts(nov, 2026, 9)).toEqual({ submitted: 1, missing: 0 });
  });
});

describe("starting a report", () => {
  it("must be the day after the last submitted report", () => {
    const h = home({ published: { "2026-10-12": day(), "2026-10-13": day() } });
    expect(startProblem(h, TODAY)).toBeNull();
    expect(startProblem(h, "2026-10-15")).toBe(
      "Transaction date must be 2026-10-14, the day after your last submitted report (2026-10-13).",
    );
  });

  // The user, 2026-12-07: a future day can never be picked or started - shut on the calendar.
  it("shuts every future day, before any report and after the last one", () => {
    expect(isClickable(home({ start_date: "2026-10-01" }), "2026-10-15")).toBe(false);
    expect(isClickable(home(), "2026-11-02")).toBe(false); // no floor at all
    // today is reported, so the day after the last report is tomorrow: still shut
    const reported = home({ published: { "2026-10-13": day(), [TODAY]: day() } });
    expect(isClickable(reported, "2026-10-15")).toBe(false);
    expect(dayState(reported, "2026-10-15")).toBe("idle");
  });

  it("never starts a first report in the future either", () => {
    expect(startProblem(home(), "2026-10-15")).toBe(
      "Transaction date cannot be in the future. You can only create reports for dates up to 2026-10-14.",
    );
  });

  it("never in the future", () => {
    const h = home({ published: { [TODAY]: day() } });
    expect(startProblem(h, "2026-10-15")).toBe(
      "Transaction date cannot be in the future. You can only create reports for dates up to 2026-10-14.",
    );
  });

  it("before any report with no start date, not before the earliest draft's day", () => {
    const h = home({ draft_date: "2026-10-05" });
    expect(startProblem(h, "2026-10-04")).toBe(
      "Transaction date must be on or after your onboarding date (2026-10-05).",
    );
    expect(startProblem(h, "2026-10-13")).toBeNull();
    // the future is not (the user, 2026-12-07 - Flask allowed it before the first report)
    expect(startProblem(h, "2026-10-20")).toContain("cannot be in the future");
  });

  // The user, 2026-12-12: start date 3 Dec, the only first report is 3 Dec - the server's sentences.
  it("before any submitted report, only on the start date, and not before it comes", () => {
    const h = home({ start_date: "2026-10-07" });
    expect(startProblem(h, "2026-10-07")).toBeNull();
    for (const other of ["2026-10-06", "2026-10-08", TODAY]) {
      expect(startProblem(h, other)).toBe(
        "Your first report must be for your start date, 7 Oct 2026. To start from another day, change the start date in Settings.",
      );
    }
    const later = home({ start_date: "2026-10-20" });
    expect(startProblem(later, "2026-10-20")).toBe(
      "Your first report opens on 20 Oct 2026, your start date.",
    );
    // after the first submitted report, the next day as before
    const going = home({ start_date: "2026-10-07", published: { "2026-10-07": day() } });
    expect(startProblem(going, "2026-10-08")).toBeNull();
  });

  it("says the start date under the calendar until the first report is submitted", () => {
    expect(firstDayNote(home({ start_date: "2026-10-03" }))).toEqual({
      lead: "Your start date is 3 Oct 2026.",
      opensOn: null,
    });
    expect(firstDayNote(home({ start_date: "2026-10-20" }))).toEqual({
      lead: "Your start date is 20 Oct 2026.",
      opensOn: "Your first report opens on 20 Oct 2026.",
    });
    expect(firstDayNote(home())).toBeNull(); // no start date: today's behaviour
    expect(
      firstDayNote(home({ start_date: "2026-10-03", published: { "2026-10-03": day() } })),
    ).toBeNull();
  });

  it("a company's first report opens on its onboarding start date", () => {
    expect(firstReportDay(home({ start_date: "2026-10-07" }))).toBe("2026-10-07");
    expect(firstReportDay(home({ start_date: TODAY }))).toBe(TODAY);
    expect(firstReportDay(home())).toBeNull();
    expect(firstReportDay(home({ start_date: "2026-10-20" }))).toBeNull(); // a future start waits for its day
    expect(
      firstReportDay(home({ start_date: "2026-10-07", published: { "2026-10-07": day() } })),
    ).toBeNull();
    const draft = {
      id: "d",
      current_section: "opening",
      completed_sections: [],
      last_edit_seconds: 5,
    };
    expect(firstReportDay(home({ start_date: "2026-10-07", draft }))).toBeNull(); // Continue owns it
  });

  it("after skipped days, opens on the day after the last submitted report", () => {
    expect(catchUpDay(home({ published: { "2026-10-12": day() } }))).toBe("2026-10-13");
    expect(catchUpDay(home({ published: { "2026-10-01": day(), "2026-10-10": day() } }))).toBe(
      "2026-10-11",
    );
    const h = home({ published: { "2026-10-11": day() } });
    expect(startProblem(h, catchUpDay(h)!)).toBeNull(); // exactly the day the start rules accept
  });

  it("opens on no other day when nothing was skipped, nothing is submitted, or a draft is open", () => {
    expect(catchUpDay(home({ published: { "2026-10-13": day() } }))).toBeNull();
    expect(
      catchUpDay(home({ published: { "2026-10-10": day(), "2026-10-13": day() } })),
    ).toBeNull(); // a hole further back
    expect(catchUpDay(home())).toBeNull();
    expect(catchUpDay(home({ published: { "2026-10-11": day(), [TODAY]: day() } }))).toBeNull();
    const draft = {
      id: "d",
      current_section: "opening",
      completed_sections: [],
      last_edit_seconds: 5,
    };
    expect(catchUpDay(home({ published: { "2026-10-12": day() }, draft }))).toBeNull(); // Continue owns it
  });

  it("not today while yesterday is unfinished", () => {
    const h = home({ published: { "2026-10-12": day() } });
    // the expected day is the 13th, so today fails on the sequence rule first
    expect(startProblem(h, TODAY)).toContain("must be 2026-10-13");
    const gap = home({ published: { "2026-10-11": day(), "2026-10-13": day() } });
    expect(startProblem(gap, TODAY)).toBeNull(); // yesterday (13th) is there
    const noYesterday = home({ published: { "2026-10-10": day() }, server_today: "2026-10-11" });
    expect(startProblem(noYesterday, "2026-10-11")).toBeNull();
    expect(PREVIOUS_DAY_FIRST).toMatch(/previous report needs finishing/);
  });

  it("never while the company has no currency (owner, 2026-10-21), in the API's words, before any date rule", () => {
    expect(startProblem(home({ currency_code: null }), TODAY)).toBe(NO_CURRENCY);
    expect(
      startProblem(home({ currency_code: null, published: { "2026-10-12": day() } }), "2026-10-20"),
    ).toBe(NO_CURRENCY);
    expect(NO_CURRENCY).toBe(
      "No currency is selected for this entity. Choose one in Settings, under General, to start a report.",
    );
  });
});

// 2026-11-23: the amber banner stayed on while the person was already on the day that catches up
// (the day after the last submitted report). It is about today's report, so it shows only while
// the day in hand is not that day.
describe("the catch-up warning", () => {
  const behind = { published: { "2026-10-01": day(), "2026-10-03": day() } }; // next day: 4th
  const draft = {
    id: "d",
    current_section: "opening",
    completed_sections: [],
    last_edit_seconds: 5,
  };

  it("is off on the next day to do, picked or open as a draft", () => {
    expect(catchUpWarning(home(behind), "2026-10-04")).toBe(false);
    expect(catchUpWarning(home({ ...behind, draft, draft_date: "2026-10-04" }), null)).toBe(false);
    // a submitted day looked at while the draft on the next day is open: already catching up
    expect(catchUpWarning(home({ ...behind, draft, draft_date: "2026-10-04" }), "2026-10-01")).toBe(
      false,
    );
  });

  it("is on while yesterday is unfinished and another day is in hand", () => {
    expect(catchUpWarning(home(behind), "2026-10-03")).toBe(true); // a submitted day
    expect(catchUpWarning(home(behind), null)).toBe(true); // nothing picked: today
    expect(catchUpWarning(home(behind), TODAY)).toBe(true);
    // a stale draft dated before the last submitted day
    expect(catchUpWarning(home({ ...behind, draft, draft_date: "2026-10-02" }), null)).toBe(true);
  });

  it("is off when yesterday is in, or nothing is submitted", () => {
    expect(catchUpWarning(home({ published: { "2026-10-13": day() } }), null)).toBe(false);
    expect(catchUpWarning(home(), null)).toBe(false);
  });
});

describe("Setup Required", () => {
  it("is not needed while the currency and Xero settings are there", () => {
    expect(setupMissing(home())).toEqual([]);
  });

  it("asks for the company's currency first when it has none", () => {
    expect(setupMissing(home({ currency_code: null }))).toEqual([CHOOSE_CURRENCY]);
    expect(CHOOSE_CURRENCY).toBe("Choose your entity's currency");
    const both = home({
      currency_code: null,
      xero_settings: { complete: false, missing: ["Main Bank Account"] },
    });
    expect(setupMissing(both)).toEqual([CHOOSE_CURRENCY, "Main Bank Account"]);
  });

  it("lists the missing Xero settings, or Flask's catch-all when the API names none", () => {
    expect(
      setupMissing(
        home({
          xero_settings: { complete: false, missing: ["Main Bank Account", "Cash Sale Contact"] },
        }),
      ),
    ).toEqual(["Main Bank Account", "Cash Sale Contact"]);
    expect(setupMissing(home({ xero_settings: { complete: false, missing: [] } }))).toEqual([
      "One or more required settings are missing",
    ]);
  });
});

describe("Before You Start", () => {
  it("asks only when the day before put cash in the bank", () => {
    const h = home({ published: { "2026-10-13": day(100, 50) } });
    expect(depositToConfirm(h, TODAY)).toEqual({ day: "2026-10-13", report: day(100, 50) });
    expect(depositToConfirm(home({ published: { "2026-10-13": day(100, 0) } }), TODAY)).toBeNull();
    expect(depositToConfirm(home(), TODAY)).toBeNull();
  });
});

describe("the balance shown for a day", () => {
  const h = home({ published: { "2026-10-10": day(80), "2026-10-12": day(120) } });
  it("is the day's own, else the last before it, else 0", () => {
    expect(balanceFor(h, "2026-10-10")).toBe(80);
    expect(balanceFor(h, "2026-10-11")).toBe(80);
    expect(balanceFor(h, TODAY)).toBe(120);
    expect(balanceFor(h, "2026-10-01")).toBe(0);
  });

  it("before the first report, is the opening balance the API sends (2026-10-27)", () => {
    const fresh = home();
    fresh.latest = { ...fresh.latest, date: null, closing_balance: 5525 };
    expect(balanceFor(fresh, TODAY)).toBe(5525);
  });
});

describe("Last edit … ago", () => {
  it.each([
    [1, "1 sec"],
    [59, "59 secs"],
    [60, "1 min"],
    [3599, "59 mins"],
    [3600, "1 hour"],
    [86399, "23 hours"],
    [86400, "1 day"],
    [172800, "2 days"],
  ])("%i seconds reads %s", (seconds, text) => {
    expect(lastEditText(seconds)).toBe(text);
  });
});

describe("the progress steps", () => {
  it("marks current, completed, next and locked, and opens what Flask opened", () => {
    const steps = stepStates({
      current_section: "expenses",
      completed_sections: ["opening", "sales"],
    });
    expect(steps.map((s) => s.state)).toEqual([
      "completed",
      "completed",
      "current",
      "locked",
      "locked",
      "locked",
    ]);
    expect(steps.map((s) => s.open)).toEqual([true, true, true, false, false, false]);
    expect(steps.map((s) => s.label)).toEqual([
      "Opening",
      "Sales",
      "Expenses",
      "Bank Deposit",
      "Cash Count",
      "Ending",
    ]);
  });

  it("opens the first step of a draft that is still on it", () => {
    const [first, second] = stepStates({ current_section: "opening", completed_sections: [] });
    expect(first).toMatchObject({ state: "current", open: true });
    expect(second).toMatchObject({ state: "locked", open: false });
  });

  it("shows the next step after a completed one", () => {
    const steps = stepStates({ current_section: null, completed_sections: ["opening"] });
    expect(steps[1]).toMatchObject({ state: "next", open: true });
  });
});

describe("the progress steps on a wizard page", () => {
  it("make the page current and still open what the draft has done", () => {
    const steps = stepStates(
      { current_section: "expenses", completed_sections: ["opening", "sales"] },
      "opening",
    );
    expect(steps.map((s) => s.state)).toEqual([
      "current",
      "completed",
      "next",
      "locked",
      "locked",
      "locked",
    ]);
    expect(steps.map((s) => s.open)).toEqual([true, true, true, false, false, false]);
  });

  it("on a new report, the first step is current and opens", () => {
    const [first, second] = stepStates(
      { current_section: null, completed_sections: [] },
      "opening",
    );
    expect(first).toMatchObject({ state: "current", open: false });
    expect(second).toMatchObject({ state: "locked", open: false });
  });
});

// The starting cash (the user, 2026-11-26): onboarding may skip it; then the first report asks.
describe("the starting cash", () => {
  it("is asked for when it is not set and the company has no report and no draft", () => {
    expect(needsOpening(home({ opening_set: false }))).toBe(true);
  });

  it("is not asked for once it is set (a 0 counts) or when the API does not say", () => {
    expect(needsOpening(home({ opening_set: true }))).toBe(false);
    expect(needsOpening(home({}))).toBe(false); // an API before the field: never ask
  });

  it("is never asked of a company that already reports or has a draft", () => {
    expect(needsOpening(home({ opening_set: false, published: { "2026-10-13": day() } }))).toBe(
      false,
    );
    expect(
      needsOpening(
        home({
          opening_set: false,
          draft: {
            id: "d",
            current_section: "opening",
            completed_sections: [],
            last_edit_seconds: 5,
          },
        }),
      ),
    ).toBe(false);
    expect(
      needsOpening(home({ opening_set: false, latest: { ...home().latest, date: "2026-10-13" } })),
    ).toBe(false);
  });
});
