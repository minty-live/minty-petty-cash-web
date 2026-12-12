/**
 * The Petty Cash dashboard's rules - a faithful port of Flask's `entity_dashboard_v2.html`
 * (its inline JS), as pure functions over what `GET /home` answers (Minty
 * `blueprints/petty_cash_api/routes/home.py`). The page component only draws what these say.
 *
 * Kept from Flask: which days are clickable, the red "missing" days, the start-date rules and
 * their wording, the "Before You Start" deposit check, the six-step progress.
 * Changed on purpose: "today" is always the server's (Hong Kong) date - Flask mixed the
 * browser's, UTC's and Hong Kong's - and starting a report always runs the date rules (Flask
 * skipped them after a calendar click).
 */

import { addDays, formatDay, monthGrid } from "@/lib/dates";
import type { WizardStep } from "@/lib/wizardPages";

export type PublishedDay = {
  id: string;
  closing_balance: number;
  bank_deposit: number;
  xero_integrated: boolean;
  submitter_first_name: string | null;
};

export type Home = {
  server_today: string;
  /** The company's approved members - Quick Actions' "N users". */
  user_count: number;
  currency_code: string | null;
  latest: {
    date: string | null;
    closing_balance: number;
    deposit: number;
    deposit_bank_name: string;
    deposit_bank_number: string;
    deposit_correction_missing_settings: string[];
    can_correct_deposit: boolean;
    submitter_first_name: string | null;
  };
  draft: {
    id: string;
    current_section: string | null;
    completed_sections: string[];
    last_edit_seconds: number;
  } | null;
  draft_date: string | null;
  /** Onboarding's start date (`entity_pettycash_settings.start_date`): the first report's ONLY day
   * (the user, 2026-12-12) until one is submitted; changed in the hub's Petty Cash Settings. */
  start_date: string | null;
  /**
   * The starting cash is saved (a 0 counts). `false` = not set - onboarding skipped it - and the
   * first report asks for it first (the user, 2026-11-26). Absent from an older API: never asks.
   */
  opening_set?: boolean;
  published: Record<string, PublishedDay>;
  today_has_report: boolean;
  today_is_latest_report: boolean;
  xero_settings: { complete: boolean; missing: string[] };
  permissions: { read_only: boolean; correct_deposit: boolean };
};

/** First and last submitted days, or null when none. */
export function reportSpan(home: Home): { earliest: string; latest: string } | null {
  const days = Object.keys(home.published).sort();
  return days.length ? { earliest: days[0], latest: days[days.length - 1] } : null;
}

/**
 * A past day with no submitted report: red on the calendar. It counts from the first report or,
 * before any, from the day reporting starts - the onboarding floor (the user, 2026-12-07: a company
 * with only a draft saw no red day at all). No report and no floor: nothing is red.
 */
export function isMissing(home: Home, day: string): boolean {
  const from = reportSpan(home)?.earliest ?? onboardingFloor(home);
  return !!from && from <= day && day < home.server_today && !home.published[day];
}

/**
 * The earliest day a first report may use: onboarding's start date (the server's own floor),
 * else the earliest draft's day (companies onboarded before the start date existed).
 */
function onboardingFloor(home: Home): string | null {
  return home.start_date ?? home.draft_date;
}

/**
 * Whether Start New Report must first ask for the starting cash (the user, 2026-11-26): it is not
 * set, and the company has no report and no draft - one already reporting is never asked.
 */
export function needsOpening(home: Home): boolean {
  return home.opening_set === false && !reportSpan(home) && !home.draft && !home.latest.date;
}

/**
 * The day a company's first report opens on: its onboarding start date, while it has no report,
 * no draft (Continue owns that) and the start date has arrived.
 */
export function firstReportDay(home: Home): string | null {
  if (reportSpan(home) || home.draft || !home.start_date) return null;
  return home.start_date <= home.server_today ? home.start_date : null;
}

/** "3 Dec 2026" - the day as the API's first-report sentences write it. */
export function shortDay(iso: string): string {
  return formatDay(iso).replace(/^0/, "");
}

/** The first report's one day (the user, 2026-12-12): the start date, while nothing is submitted. */
function firstDayOnly(home: Home): string | null {
  return reportSpan(home) ? null : home.start_date;
}

/**
 * The line under the calendar while the first report is the start date's (the user, 2026-12-12):
 * "Your start date is 3 Dec 2026." then "To start from another day, change the start date in
 * Settings." (the page links Settings), and for a start date still to come, the day it opens.
 * Null once a report is submitted, or with no start date (today's rules).
 */
export function firstDayNote(home: Home): { lead: string; opensOn: string | null } | null {
  const start = firstDayOnly(home);
  if (!start) return null;
  return {
    lead: `Your start date is ${shortDay(start)}.`,
    opensOn: start > home.server_today ? `Your first report opens on ${shortDay(start)}.` : null,
  };
}

/**
 * Whether a calendar day does anything when tapped (Flask's `isClickable`): today; a submitted day;
 * the day after the last submitted report; and, before any report, a past day on or after the
 * onboarding floor. Never a future day (the user, 2026-12-07 - Flask opened them before the first
 * report, and the day after the last report even when that was tomorrow). With a start date and
 * nothing submitted, the start date and no other day (the user, 2026-12-12).
 */
export function isClickable(home: Home, day: string): boolean {
  if (day > home.server_today) return false;
  if (home.published[day]) return true;
  const only = firstDayOnly(home);
  if (only) return day === only;
  if (day === home.server_today) return true;
  const span = reportSpan(home);
  if (span) return day === addDays(span.latest, 1);
  const floor = onboardingFloor(home);
  return !floor || day >= floor;
}

export type DayState = "submitted" | "missing" | "open" | "idle";

/**
 * A day's look, first match wins: submitted, missing, clickable, the rest. Today is no longer a
 * state (the user, 2026-12-07): it shows its own state and carries a quiet marker (`isToday`).
 */
export function dayState(home: Home, day: string): DayState {
  if (home.published[day]) return "submitted";
  if (isMissing(home, day)) return "missing";
  return isClickable(home, day) ? "open" : "idle";
}

/** The server's today: the calendar's quiet marker (a bold number and a dot), not a legend item. */
export function isToday(home: Home, day: string): boolean {
  return day === home.server_today;
}

/**
 * The calendar's "Selected" day (the user, 2026-12-07): the report on screen - the day clicked,
 * else the open draft Daily Report Progress shows, else none.
 */
export function selectedDay(home: Home, selected: string | null): string | null {
  return selected ?? (home.draft ? home.draft_date : null);
}

/**
 * The calendar header's pills (the user, 2026-12-08): how many of the shown month's own days are
 * submitted and how many are missing, by the same rules the grid draws them (`dayState`).
 */
export function monthCounts(
  home: Home,
  year: number,
  month: number,
): { submitted: number; missing: number } {
  let submitted = 0;
  let missing = 0;
  for (const { iso, inMonth } of monthGrid(year, month)) {
    if (!inMonth) continue;
    const state = dayState(home, iso);
    if (state === "submitted") submitted += 1;
    else if (state === "missing") missing += 1;
  }
  return { submitted, missing };
}

/** Yesterday has no report although earlier days do: today's must wait. */
export function previousDayUnfinished(home: Home): boolean {
  const yesterday = addDays(home.server_today, -1);
  const span = reportSpan(home);
  return !!span && span.earliest <= yesterday && !home.published[yesterday];
}

/**
 * The amber "Earlier reports need finishing before today's" banner: yesterday is unfinished and the
 * day in hand - the open draft's, else the one picked (none = today) - is not the day after the last
 * submitted report. On that day the person is already catching up, so it stays quiet (2026-11-23).
 */
export function catchUpWarning(home: Home, selected: string | null): boolean {
  const span = reportSpan(home);
  if (!span || !previousDayUnfinished(home)) return false;
  const inHand = home.draft ? home.draft_date : selected;
  return inHand !== addDays(span.latest, 1);
}

/**
 * The day the page opens on after skipped days (development's `gateDay`): yesterday is unfinished,
 * so the day after the last submitted report - the only day `startProblem` accepts - is picked,
 * while no draft is open (Continue owns that).
 */
export function catchUpDay(home: Home): string | null {
  const span = reportSpan(home);
  if (!span || home.draft || !previousDayUnfinished(home)) return null;
  const expected = addDays(span.latest, 1);
  return expected < home.server_today ? expected : null;
}

export const PREVIOUS_DAY_FIRST =
  "The previous report needs finishing before today's. Shall we do that first?";

/** The petty-cash API's own refusal (409, `to: "dashboard"`) of a report for a company with no currency. */
export const NO_CURRENCY =
  "No currency is selected for this entity. Choose one in Settings, under General, to start a report.";

/** Setup Required's line for a company with no currency; it links to Petty Cash Settings' Country & currency. */
export const CHOOSE_CURRENCY = "Choose your entity's currency";

/**
 * What Setup Required lists, empty when nothing is missing: the currency first (owner, 2026-10-21 -
 * no report without one), then the Xero settings, or Flask's catch-all when the API names none.
 */
export function setupMissing(home: Home): string[] {
  const currency = home.currency_code ? [] : [CHOOSE_CURRENCY];
  if (home.xero_settings.complete) return currency;
  const xero = home.xero_settings.missing.length
    ? home.xero_settings.missing
    : ["One or more required settings are missing"];
  return [...currency, ...xero];
}

/** Flask's sentence for a day after today; the Submitted page says it too (2026-11-03). */
export function futureDayProblem(today: string): string {
  return `Transaction date cannot be in the future. You can only create reports for dates up to ${today}.`;
}

/**
 * Whether a new report may start on `day`, and if not, why - Flask's
 * `showStartNewReportMessage`, wording kept; and never while the company has no currency.
 */
export function startProblem(home: Home, day: string): string | null {
  if (!home.currency_code) return NO_CURRENCY;
  const span = reportSpan(home);
  if (span) {
    const expected = addDays(span.latest, 1);
    if (expected > home.server_today) return futureDayProblem(home.server_today);
    if (day !== expected) {
      return `Transaction date must be ${expected}, the day after your last submitted report (${span.latest}).`;
    }
  } else if (home.start_date) {
    // the start date and no other day (the user, 2026-12-12) - the API's own 422 / 409 sentences
    if (day !== home.start_date)
      return `Your first report must be for your start date, ${shortDay(home.start_date)}. To start from another day, change the start date in Settings.`;
    if (home.start_date > home.server_today)
      return `Your first report opens on ${shortDay(home.start_date)}, your start date.`;
  } else {
    const floor = onboardingFloor(home);
    if (floor && day < floor)
      return `Transaction date must be on or after your onboarding date (${floor}).`;
    // a first report is never in the future either (the server refuses it; say so first)
    if (day > home.server_today) return futureDayProblem(home.server_today);
  }
  if (day === home.server_today && previousDayUnfinished(home)) return PREVIOUS_DAY_FIRST;
  return null;
}

/** The submitted day before `day`, when it put cash in the bank: "Before You Start" asks about it. */
export function depositToConfirm(
  home: Home,
  day: string,
): { day: string; report: PublishedDay } | null {
  const before = addDays(day, -1);
  const report = home.published[before];
  return report && report.bank_deposit > 0 ? { day: before, report } : null;
}

/** "Current balance" for a day: its own closing balance, else the last one before it. With no
 * report at all, the API's `latest.closing_balance` is onboarding's opening balance (0 without
 * one; 2026-10-27), so that is what the drawer holds; otherwise 0. */
export function balanceFor(home: Home, day: string): number {
  if (home.published[day]) return home.published[day].closing_balance;
  const before = Object.keys(home.published)
    .filter((d) => d < day)
    .sort();
  if (before.length) return home.published[before[before.length - 1]].closing_balance;
  return home.latest.date === null ? home.latest.closing_balance : 0;
}

/** "5 mins" - the draft card's "Last edit … ago" (integer division, singular only for 1). */
export function lastEditText(seconds: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (seconds < 60) return unit(seconds, "sec");
  if (seconds < 3600) return unit(Math.floor(seconds / 60), "min");
  if (seconds < 86400) return unit(Math.floor(seconds / 3600), "hour");
  return unit(Math.floor(seconds / 86400), "day");
}

/** The six steps of a daily report, in order, as the progress card labels them. */
export const STEPS: { key: WizardStep; label: string }[] = [
  { key: "opening", label: "Opening" },
  { key: "sales", label: "Sales" },
  { key: "expenses", label: "Expenses" },
  { key: "deposit", label: "Bank Deposit" },
  { key: "cash_count", label: "Cash Count" },
  { key: "ending", label: "Ending" },
];

export type StepState = "current" | "completed" | "next" | "locked";

/** A report's progress, as a draft carries it (a new report: no section, nothing completed). */
export type Progress = { current_section: string | null; completed_sections: string[] };

/** A submitted report's progress: every step done, so its stepper opens all six. */
export const ALL_DONE: Progress = {
  current_section: null,
  completed_sections: STEPS.map((s) => s.key),
};

/**
 * Each step's state and whether it opens - Flask's `stepper.html`. On the dashboard the current
 * step is the draft's own; on a wizard page it is that page (`page`), while what opens still
 * follows the draft (the first step opens once done, or while the draft is on it).
 */
export function stepStates(
  progress: Progress,
  page?: WizardStep,
): { key: WizardStep; label: string; state: StepState; open: boolean }[] {
  const done = new Set(progress.completed_sections);
  const current = page ?? progress.current_section;
  return STEPS.map((step, i) => {
    const previousDone = i > 0 && done.has(STEPS[i - 1].key);
    const state: StepState =
      step.key === current
        ? "current"
        : done.has(step.key)
          ? "completed"
          : previousDone
            ? "next"
            : "locked";
    const open =
      i === 0 ? done.has("opening") || progress.current_section === "opening" : previousDone;
    return { ...step, state, open };
  });
}
