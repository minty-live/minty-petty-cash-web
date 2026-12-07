/**
 * Report history: what `GET /reports` answers (Minty `petty_cash_api/routes/history.py`), the
 * page's filters as its address carries them, and the rules Flask's ORIGINAL
 * `report_history/report_history.html` (Minty `1c25b35^1`) draws a row and its pager by. Also a
 * report's own publish History (`GET /reports/<id>/history`, components/report/PublishHistory.tsx).
 */

import { pettyCashHome, reportHref } from "@/lib/companyPages";
import { formatDay } from "@/lib/dates";
import { formatMoney, NO_CURRENCY_NOTE } from "@/lib/money";
import { sectionStep, type WizardStep } from "@/lib/wizardPages";

/** One report on the list. Edit and delete are only ever on the latest, never on a draft. */
/**
 * What changed since a report was published (the API's `changes`, on an "Updated" row only; owner,
 * 2026-12-07): each line of its history as a sentence, with who (a first name) and when (ISO), newest
 * first, at most five - `more` counts the rest. The Updated badge's (i) shows it.
 */
export type HistoryChanges = {
  items: { text: string; by: string | null; at: string | null }[];
  more: number;
};

export type HistoryRow = {
  id: string;
  transaction_date: string;
  status: string;
  status_label: string;
  status_tone: string;
  /** Where a draft resumes (opening .. ending), as the dashboard's draft has it; null when not started. */
  current_section: string | null;
  total_sales: number;
  total_expenses: number;
  /** The first name of who submitted it (a draft: who started it), or null. */
  submitted_by: string | null;
  /** The first name of who published it last, while it is in Xero; else null. */
  published_by: string | null;
  submitted_at: string | null;
  published_at: string | null;
  /** When the day was started (Flask's `report.date`): a draft's time, and the fallback for the others. */
  created_at: string | null;
  /** Ever sent to Xero (the delete warns). */
  was_published: boolean;
  /** Changed since it went to Xero (its badge says so; a publish warns, owner 2026-12-01). */
  updated_after_publish: boolean;
  /** What changed since that publish, for the Updated badge's (i); null on any other row. Absent from an older API. */
  changes?: HistoryChanges | null;
  /** Its entries are recorded for the company's Xero organisation: a delete takes them out (2026-11-17). */
  xero_removable: boolean;
  /**
   * `edit`: reopen (the latest report only). `edit_details`: the report view's Edit Details - what
   * moves no balance, on any submitted report not being published.
   */
  permissions: { edit: boolean; delete: boolean; edit_details: boolean };
};

/** `GET /reports`: one page, newest day first. */
export type HistoryPage = {
  reports: HistoryRow[];
  page: number;
  per_page: number;
  total_pages: number;
  total_count: number;
  latest_report_id: string | null;
  currency_code: string | null;
  can_publish: boolean;
};

/** The filters as the address has them, unparsed: a bad one goes to the API, whose 422 says why. */
export type HistoryFilters = { start: string; end: string; page: string };

/** Flask's toast after a delete, the list read again in place. */
export const HISTORY_DELETED = "That report is deleted.";

/** Flask's page shows ten a page; the API's default, so it is never sent. */
export const PER_PAGE = 10;

/** The CSV export: `GET /reports/export.csv` (Minty `petty_cash_api/routes/history.py`). */
export const CSV_EXPORT_PATH = "/reports/export.csv";

/** The Petty Cash Report: `GET /reports/petty-cash-report.csv` (petty-cash-api, 2026-11-13). */
export const PETTY_CASH_REPORT_PATH = "/reports/petty-cash-report.csv";

/** The CSV button's two choices (owner, 2026-11-13), in the menu's order. */
export type CsvKind = "movements" | "report";
export const CSV_CHOICES: readonly { kind: CsvKind; label: string; path: string; file: string }[] =
  [
    {
      kind: "movements",
      label: "Cash Movement Report",
      path: CSV_EXPORT_PATH,
      file: "reports",
    },
    {
      kind: "report",
      label: "Petty Cash Report",
      path: PETTY_CASH_REPORT_PATH,
      file: "petty-cash-report",
    },
  ];

/** Flask's success toast for the export, kept as it was. */
export const CSV_EXPORTED = "Your CSV export is on its way!";

/**
 * The export's query for two days - Flask's rule: both dates, the start on or before the end;
 * null otherwise (the button stays disabled).
 */
export function csvQuery(
  start: string,
  end: string,
): { start_date: string; end_date: string } | null {
  if (!start || !end || start > end) return null;
  return { start_date: start, end_date: end };
}

/**
 * The file's name when the answer names none: the API's own pattern - `reports_<start>_to_<end>.csv`
 * for the Cash Movement Report, `petty-cash-report_<start>_to_<end>.csv` for the Petty Cash Report.
 */
export function csvFileName(start: string, end: string, kind: CsvKind = "movements"): string {
  const file = CSV_CHOICES.find((c) => c.kind === kind)?.file ?? "reports";
  return start && end ? `${file}_${start}_to_${end}.csv` : `${file}.csv`;
}

/**
 * What a CSV choice sends, or why it is held. With both dates, that range (`csvQuery`). With none,
 * the whole history - both files (owner, 2026-11-13: they download without a picker, as the bills
 * do); the API names that file by its first and last day.
 */
export function csvRequest(
  kind: CsvKind,
  start: string,
  end: string,
): { query: Record<string, string> } | { reason: string } {
  const range = csvQuery(start, end);
  if (range) return { query: range };
  if (!start && !end) return { query: {} };
  return { reason: "Choose a start on or before the end." };
}

export function filtersFromAddress(params: { get(name: string): string | null }): HistoryFilters {
  return {
    start: params.get("start_date") ?? "",
    end: params.get("end_date") ?? "",
    page: params.get("page") ?? "",
  };
}

/** `GET /reports`'s query: only what the original page offers (no status, no page size). */
export function historyQuery(f: HistoryFilters): Record<string, string> {
  const q: Record<string, string> = {};
  if (f.start) q.start_date = f.start;
  if (f.end) q.end_date = f.end;
  if (f.page) q.page = f.page;
  return q;
}

/** The page's address, `/entity/<shortid>/<name>/petty-cash/reports?start_date=&end_date=&page=`. */
export function historyHref(
  entityId: string,
  entityName: string,
  f: { start?: string; end?: string; page?: number } = {},
): string {
  const qs = new URLSearchParams();
  if (f.start) qs.set("start_date", f.start);
  if (f.end) qs.set("end_date", f.end);
  if (f.page && f.page > 1) qs.set("page", String(f.page));
  const query = qs.toString();
  return `${pettyCashHome(entityId, entityName)}/reports${query ? `?${query}` : ""}`;
}

/**
 * Flask's page numbers: the first two, the last two and the pages either side of the current
 * one; a "..." (`"gap"`) where a page two away is left out.
 */
export function pagerItems(page: number, totalPages: number): (number | "gap")[] {
  const items: (number | "gap")[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === page || p <= 2 || p > totalPages - 2 || (p >= page - 1 && p <= page + 1))
      items.push(p);
    else if (p === page - 2 || p === page + 2) items.push("gap");
  }
  return items;
}

/** "Showing 11 to 20 of 23 reports". */
export function shownRange(page: number, totalCount: number): { from: number; to: number } {
  return { from: (page - 1) * PER_PAGE + 1, to: Math.min(page * PER_PAGE, totalCount) };
}

/**
 * Flask's badge on the original page: Published (in Xero), Publish failed, Draft, Updated
 * (published, then edited; owner, 2026-12-01), else Submitted - a publish under way included, as
 * the original drew it.
 */
export function historyBadge(
  row: HistoryRow,
): "Published" | "Publish failed" | "Draft" | "Updated" | "Submitted" {
  if (row.status === "draft") return "Draft";
  if (row.status_label === "Published to Xero") return "Published";
  if (row.status_label === "Publish failed") return "Publish failed";
  if (row.status_label === "Updated") return "Updated";
  return "Submitted";
}

const HK_STAMP = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Hong_Kong",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * The time under the badge, Flask's "13 Oct 2026 20:05" in Hong Kong time, by Flask's rule: in
 * Xero, when it went there; submitted (a failed publish included), when it was submitted; else
 * (a draft) when the day was started - which is also the fallback when either time is missing.
 */
export function historyStamp(row: HistoryRow): string {
  const when =
    historyBadge(row) === "Published"
      ? (row.published_at ?? row.created_at)
      : row.status === "submitted"
        ? (row.submitted_at ?? row.created_at)
        : row.created_at;
  return hkStamp(when);
}

/** A moment as Flask's "13 Oct 2026 20:05" in Hong Kong time; "" for none or a bad one. */
export function hkStamp(when: string | null): string {
  if (!when) return "";
  const moment = new Date(when);
  if (Number.isNaN(moment.getTime())) return "";
  const p = Object.fromEntries(HK_STAMP.formatToParts(moment).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}`;
}

/**
 * One publish attempt on a report's History (`GET /reports/<id>/history`, petty-cash-api; owner's
 * H1, 2026-11-19). `resolved` is the re-check of the newest failed attempt (true fixed, false still
 * open); null on an older attempt, which is not checked again.
 */
export type PublishAttempt = {
  at: string | null;
  user_name: string | null;
  action: "published" | "publish_failed";
  details: { text: string; resolved: boolean | null }[];
};

/** `GET /reports/<id>/history`: every publish attempt, newest first. */
export type PublishHistory = { history: PublishAttempt[] };

/** The History section's anchor on a report's view: report history's ⓘ opens it there. */
export const HISTORY_ANCHOR = "history";

/** A report's view at its History section, open: `.../reports/<id>/summary#history`. */
export function reportHistoryHref(entityId: string, entityName: string, reportId: string): string {
  return `${reportHref(entityId, entityName, reportId, "summary")}#${HISTORY_ANCHOR}`;
}

/** The attempt's pill: Published (success) or Publish failed (danger), as the report's badge. */
export function attemptLabel(attempt: PublishAttempt): "Published" | "Publish failed" {
  return attempt.action === "published" ? "Published" : "Publish failed";
}

/**
 * The names under the time: "Submitted by Tess", then "Published by Sam" once it is in Xero; a
 * draft keeps "by Tess" (who started it). A name the API does not know is left out.
 */
export function historyPeople(row: HistoryRow): string[] {
  if (row.status === "draft") return row.submitted_by ? [`by ${row.submitted_by}`] : [];
  const lines = row.submitted_by ? [`Submitted by ${row.submitted_by}`] : [];
  if (historyBadge(row) === "Published" && row.published_by)
    lines.push(`Published by ${row.published_by}`);
  return lines;
}

/**
 * A Sales or Expenses figure as Flask's `amount()` macro writes it: "-" for nothing, else the
 * currency code and the amount. Its columns are a fixed width, so a longer figure steps down a
 * size (`tier` 0, 1, 2: up to 11, 14, then more characters - Flask's 10 and 13, plus the space
 * after the code). With no currency, the figure alone sets the size; the note wraps under it.
 */
export function historyAmount(
  value: number,
  currencyCode: string | null,
): { text: string; tier: 0 | 1 | 2 } {
  const text = value ? formatMoney(value, currencyCode) : "-";
  const figure = text.replace(` ${NO_CURRENCY_NOTE}`, "");
  return { text, tier: figure.length <= 11 ? 0 : figure.length <= 14 ? 1 : 2 };
}

/** The wizard step a draft resumes at: its own, else Opening - Flask's `resume_report` rule. */
export function draftStep(row: HistoryRow): WizardStep {
  return sectionStep(row.current_section);
}

/** The day's column: "13 OCT 2026", "TUE" in its circle, yellow on a weekend. */
export function dayParts(iso: string): { date: string; weekday: string; weekend: boolean } {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return {
    date: formatDay(iso).toUpperCase(),
    weekday: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][day],
    weekend: day === 0 || day === 6,
  };
}

/** The Start / End Date fields: "22/Jun/2026". */
export function fieldDate(iso: string): string {
  return iso ? formatDay(iso).replace(/ /g, "/") : "";
}

/** A click on the range calendar (Flatpickr's range mode): start, then the end in order, then anew. */
export function pickDay(picked: string[], day: string): string[] {
  if (picked.length !== 1) return [day];
  return [picked[0], day].sort();
}

/** The range picked: one day is that day at both ends. */
export function pickedRange(picked: string[]): { start: string; end: string } {
  return { start: picked[0] ?? "", end: picked[1] ?? picked[0] ?? "" };
}
