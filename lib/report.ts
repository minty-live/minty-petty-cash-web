/**
 * A report after it is submitted: what `GET /reports/<id>` and `GET /reports/<id>/outcome` answer
 * (Minty `petty_cash_api/routes/report.py` and `close.py`), and the wording Flask's ORIGINAL
 * `report/submitted.html` and `report/ending.html` choose by the report's state.
 */

import { cents, reasonProblem, type Denomination, type DifferenceKind } from "@/lib/cash";
import type { ClosePage, SummarySales } from "@/lib/ending";
import { receiptProblem, type Account, type ExpenseLine, type Supplier } from "@/lib/expenses";
import type { SalesMethod } from "@/lib/sales";

/** A line as the Expenses step's read has it (`line_payload`): its item is its account's name. */
export type ReportLine = ExpenseLine;

/** `GET /reports/<id>`: the Daily Report, and what this person may do to it. */
export type DailyReport = {
  report_id: string;
  transaction_date: string;
  currency_code: string | null;
  company_name: string | null;
  status: string | null;
  status_label: string;
  status_tone: string;
  /** No report after it: only the latest can be reopened or deleted. */
  is_latest: boolean;
  submitted_at: string | null;
  submitted_by: string | null;
  published_at: string | null;
  publishing_status: string | null;
  xero_integrated: boolean;
  /** Ever sent to Xero (an edit after a publish clears `xero_integrated`, not this). */
  was_published: boolean;
  /** Changed since it went to Xero: the page says so, a publish warns (owner, 2026-12-01). */
  updated_after_publish: boolean;
  /** Its entries are recorded for the company's Xero organisation: a delete takes them out (2026-11-17). */
  xero_removable: boolean;
  kpis: { total_sales: number; total_expenses: number; cash_position: number };
  sales: {
    /** Every method with an amount on the report - the cash row (`cash_sales`) among them. */
    methods: (Omit<SalesMethod, "type" | "amount"> & { type: string; amount: number })[];
    cash: number;
    total: number;
    /** The day before's total sales; null when that day has none. As on `GET /reports/close`. */
    yesterday_total: ClosePage["sales"]["yesterday_total"];
    /** The 30 days up to the day, the day last. As on `GET /reports/close`. */
    history: ClosePage["sales"]["history"];
    groups?: ClosePage["sales"]["groups"];
  };
  expenses: { lines: ReportLine[]; total: number };
  cash: {
    opening_balance: number;
    cash_addition: number;
    cash_addition_type: string | null;
    cash_sales: number;
    expenses: number;
    bank_deposit: number;
    expected: number;
    /** Counted in the till, the Adjustment included. */
    counted: number;
    /** The Cash Count's Adjustment: the deposit corrected after submit; null when never changed. */
    deposit_correction?: number | null;
    safe_box: number;
    difference: { amount: number; kind: DifferenceKind; reason: string };
    /** The safebox the day opened with (the report before's; 0 with none) - the Opening view's split. */
    opening_safe_box: number;
    /** The Cash Count step's rows with the report's counts - the Cash Count view's calculator. */
    denominations: Denomination[];
  };
  closing_balance: number;
  /**
   * `edit_details`: the three edits that move no balance (the difference reason, the withdrawal
   * source, an expense line) - any submitted report not being published.
   */
  permissions: {
    edit: boolean;
    delete: boolean;
    publish: boolean;
    share: boolean;
    edit_details: boolean;
  };
  /** What a line may be changed to; only with `edit_details`. */
  options: { suppliers: Supplier[]; accounts: Account[] } | null;
};

/** `GET /reports/<id>/outcome`: what the Submitted page says. */
export type ReportOutcome = {
  report_id: string;
  transaction_date: string;
  currency_code: string | null;
  company_name: string | null;
  status: string;
  submitted: boolean;
  submitted_at: string | null;
  submitted_by: string | null;
  cash_counted: number;
  difference: { amount: number; kind: DifferenceKind; has_reason: boolean };
  /** `was_published`: it has been to Xero, even if changed since (Flask's `was_previously_published`) - a publish warns. */
  xero: {
    publishing_status: string | null;
    published_at: string | null;
    xero_integrated: boolean;
    was_published: boolean;
    /** Changed since it went to Xero: the page says so (owner, 2026-12-01). */
    updated_after_publish: boolean;
  };
  can_publish: boolean;
  is_today: boolean;
  /** The day after, for "Continue to next day report". */
  next_day: string;
};

/**
 * The Total Sales card's methods for a submitted report: the electronic and delivery ones. The API
 * lists the cash row with them (the Ending step's read leaves it out); Total Sales takes cash from
 * `cash`, so the row would count twice.
 */
export function summarySales(sales: DailyReport["sales"]): SummarySales {
  const methods = sales.methods.filter(
    (m): m is typeof m & { type: SalesMethod["type"] } =>
      m.type === "electronic" || m.type === "delivery",
  );
  return {
    methods,
    cash: sales.cash,
    total: sales.total,
    groups: sales.groups ?? "electronic_delivery",
  };
}

/**
 * The figures a submitted report's read-only steps show that the read does not name, worked out as
 * each wizard step works them out: Opening's split of the starting balance (till and safebox) and
 * its Opening Cash Balance, Deposit's Current Balance (the cash on hand before the deposit) and
 * Cash Count's Total Cash Count (till and safebox).
 */
export function stepViewFigures(cash: DailyReport["cash"]): {
  openingTill: number;
  openingCash: number;
  cashOnHand: number;
  totalCount: number;
} {
  return {
    openingTill: cents(cash.opening_balance - cash.opening_safe_box),
    openingCash: cents(cash.opening_balance + cash.cash_addition),
    cashOnHand: cents(cash.opening_balance + cash.cash_addition + cash.cash_sales - cash.expenses),
    totalCount: cents(cash.counted + cash.safe_box),
  };
}

/** The Submitted page's heading, two lines (Flask's `is_published_to_xero`). */
export function submittedHeading(xero: ReportOutcome["xero"]): [string, string] {
  return [xero.xero_integrated ? "Report Published to Xero" : "Report Submitted", "Successfully!"];
}

/** Flask's Xero button: "Republish to Xero" once it is in Xero, else "Publish to Xero". */
export function publishLabel(xero: ReportOutcome["xero"]): string {
  return xero.xero_integrated ? "Republish to Xero" : "Publish to Xero";
}

/** Flask's Delete Report warning, word for word. */
export const DELETE_WARNING =
  "Are you sure you want to delete this report? This action cannot be undone.";

/**
 * Said before deleting a report that has been to Xero (owner, 2026-11-17): its entries come out of
 * Xero with it - or, with no record of them (the old system's reports, another organisation), stay
 * there. Only an accountant and up sees Delete on such a report (the API's `permissions.delete`).
 */
export const DELETE_IN_XERO = {
  title: "It is in Xero",
  removes:
    "Deleting it here also removes its entries from Xero. If Xero refuses any of them, the report is kept and I'll list what to sort out in Xero first.",
  stays:
    "I can't remove this report's entries from Xero, so they stay there. Remove them in Xero by hand after deleting.",
} as const;

/** What the delete modal says about Xero: its entries come out, stay, or it was never there. */
export type DeleteXero = "removes" | "stays" | null;

export function deleteXero(wasPublished: boolean, xeroRemovable: boolean): DeleteXero {
  if (!wasPublished) return null;
  return xeroRemovable ? "removes" : "stays";
}

/** The overlay while a delete takes a report's entries out of Xero (a few seconds). */
export const REMOVING_FROM_XERO = "Removing it from Xero...";

/** Said on the dashboard after a delete. */
export const DELETED = "That report's deleted.";

/**
 * Said when a report that has been to Xero is changed (owner, 2026-11-17): before reopening it (an
 * in-page modal, no native browser dialog, owner 2026-11-16) and while its Edit Details is open. A
 * republish updates the entries it made in Xero (minty-petty-cash-api `xero/publish_record.py`), so
 * nothing here warns of duplicates any more - Flask's "will create duplicate entries ... voided in
 * Xero by hand" no longer held.
 */
export const EDIT_PUBLISHED = {
  title: "This report is in Xero.",
  body: "Your changes reach Xero only when you publish the report again.",
} as const;

/**
 * Said on a report edited after a publish (the API's `updated_after_publish`; owner, 2026-12-01):
 * Xero holds the copy from before the edit until it is published again. Its view, its step views
 * (outside Edit Details, where `EDIT_PUBLISHED` says it) and the Submitted page.
 */
export const UPDATED_AFTER_PUBLISH = {
  title: "Updated after publishing",
  body: "This report has changed since it was published to Xero. Publish it again so Xero matches.",
} as const;

/** The API's limit on a line's description (`MAX_DESCRIPTION` in `report_edits.py`). */
export const MAX_DESCRIPTION = 300;

/**
 * The difference reason as it is typed on a submitted report, in the API's words: at most 300
 * characters, and never emptied while the cash was short or over. Null when it may be saved.
 */
export function editReasonProblem(reason: string, kind: DifferenceKind): string | null {
  const tooLong = reasonProblem(reason);
  if (tooLong) return tooLong;
  if (kind !== "none" && reason.trim() === "")
    return `The cash was ${kind}, so the reason is still needed. Add the reason to save it.`;
  return null;
}

/** A line's description as it is typed, in the API's words; null when it fits. */
export function descriptionProblem(description: string): string | null {
  return description.trim().length > MAX_DESCRIPTION
    ? `Keep the description to ${MAX_DESCRIPTION} characters or fewer.`
    : null;
}

/** A replacement receipt, checked before it is sent (the Expenses step's sentences); null when fine. */
export function editReceiptProblem(file: File): string | null {
  return receiptProblem([file], "picked");
}

/** What the line editor holds: the description, the chosen ids ("" for none) and a new receipt. */
export type LineEdit = {
  description: string;
  supplierId: string;
  accountId: string;
  receipt: File | null;
};

/** The fields of `PATCH /reports/<id>/expense-lines/<line id>`. */
export type LineChanges = {
  description?: string;
  supplier_id?: string;
  account_id?: string;
  receipt?: File;
};

/**
 * Only what changed, as the API asks: a description that differs once trimmed, a supplier or an
 * account other than the line's (never an empty one - the API cannot clear them), a new receipt.
 */
export function lineChanges(line: ReportLine, edit: LineEdit): LineChanges {
  const changes: LineChanges = {};
  const description = edit.description.trim();
  if (description !== line.description.trim()) changes.description = description;
  if (edit.supplierId && edit.supplierId !== (line.supplier?.id ?? ""))
    changes.supplier_id = edit.supplierId;
  if (edit.accountId && edit.accountId !== (line.account?.id ?? ""))
    changes.account_id = edit.accountId;
  if (edit.receipt) changes.receipt = edit.receipt;
  return changes;
}

/** Flask's toasts after each edit, word for word. */
export const EDIT_SAVED = {
  reason: "Your discrepancy reason is saved.",
  withdrawal: "Your withdrawal source is saved.",
  line: "Expense updated successfully!",
} as const;

/** Flask's hold on a line editor with unsaved changes. */
export const EDIT_UNSAVED = "You have unsaved changes. Please save your changes first.";
