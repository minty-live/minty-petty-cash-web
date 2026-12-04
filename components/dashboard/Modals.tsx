"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useAmountInput } from "@minty/shared/amountInput";

import { FieldMessage } from "@/components/report/ReportChrome";
import { QuestionDialog } from "@/components/ui/QuestionDialog";
import { parseMoney } from "@/lib/currencyInput";
import { CHOOSE_CURRENCY } from "@/lib/dashboard";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

export type Confirmation = "yes" | "change" | "no";

const BACK_BUTTON =
  "flex flex-1 items-center justify-center gap-2 rounded-flask-xl border-2 border-flask-secondary-edge px-4 py-3 font-medium text-flask-secondary-ink transition-colors hover:bg-flask-teal-soft disabled:cursor-not-allowed disabled:opacity-50";
const PROCEED_BUTTON =
  "flex flex-1 items-center justify-center gap-2 rounded-flask-xl bg-flask-teal px-4 py-3 font-medium text-flask-on-primary transition-colors hover:bg-flask-teal-hover active:bg-flask-teal-pressed disabled:cursor-not-allowed disabled:opacity-70";

const CLOSE_ICON = (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const NOTE_ICON = (tone: string) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth="2"
    stroke="currentColor"
    className={`h-5 w-5 ${tone}`}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
    />
  </svg>
);

/**
 * Flask's modal frame: a half-black backdrop over the phone card (`absolute inset-0`, not the
 * whole window) with a white panel - 384px, 448px from 640px up, at most 90% / 80% of the height.
 * `onBackdrop` closes on a click outside the panel, as "Before You Start" does; Escape closes too
 * when there is a way to close.
 */
function Frame({
  title,
  z,
  onClose,
  onBackdrop,
  narrow = false,
  children,
}: {
  title: string;
  z: "z-30" | "z-50";
  onClose?: () => void;
  onBackdrop?: () => void;
  narrow?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className={`absolute inset-0 ${z} flex items-center justify-center bg-flask-scrim p-4`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onBackdrop?.();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`max-h-[90vh] w-full min-w-0 overflow-y-auto rounded-flask-lg bg-flask-white p-4 outline-none sm:p-6 ${
          narrow ? "mx-auto max-w-sm" : "max-w-sm sm:max-h-[80vh] sm:max-w-md"
        }`}
      >
        <span id={titleId} className="sr-only">
          {title}
        </span>
        {children}
      </div>
    </div>
  );
}

/**
 * Flask's "Before You Start" (#startNewReportModal), exactly: before a report whose previous day put
 * cash in the bank, confirm that deposit - as stated, changed, or none. Changed or none reverses it
 * (in Xero too when that report was published), so they are greyed out when the company lacks the accounts for that (the red box says
 * which) or the person lacks the right.
 */
export function BeforeYouStartModal({
  onClose,
  day,
  amount,
  bankName,
  bankNumber,
  submitter,
  currencyCode,
  blockedBy,
  mayCorrect,
  settingsHref,
  onProceed,
}: {
  onClose: () => void;
  day: string;
  amount: number;
  bankName: string;
  bankNumber: string;
  submitter: string | null;
  currencyCode: string | null;
  blockedBy: string[];
  mayCorrect: boolean;
  settingsHref: string;
  onProceed: (choice: Confirmation | null) => void;
}) {
  const [choice, setChoice] = useState<Confirmation | null>(null);
  const blocked = blockedBy.length > 0;
  const correctionOff = blocked || !mayCorrect;
  const to = amount > 0 ? (bankNumber ? `${bankName} (${bankNumber})` : bankName) : "No deposit";

  const radio = (value: Confirmation, label: string, disabled: boolean) => (
    <div className="flex items-center">
      <input
        type="radio"
        id={`confirm-${value}`}
        name="confirmation"
        value={value}
        checked={choice === value}
        disabled={disabled}
        onChange={() => setChoice(value)}
        className="flask-radio flask-radio-grey"
      />
      <label
        htmlFor={`confirm-${value}`}
        className={`ml-2 text-sm ${disabled ? "text-flask-gray-400" : "text-flask-gray-700"}`}
      >
        {label}
      </label>
    </div>
  );

  return (
    <Frame
      title="Before You Start"
      z="z-30"
      onClose={onClose}
      onBackdrop={onClose}
      narrow={choice === "change"}
    >
      <div className="mb-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-flask-gray-900">Before You Start</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-flask-gray-400 hover:text-flask-gray-600"
          >
            {CLOSE_ICON}
          </button>
        </div>
        <p className="mt-1 text-sm text-flask-gray-500">
          Previous report submitted by {submitter || "—"}
        </p>
      </div>

      <div className="space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-flask-gray-600">Deposited</span>
            <span className="text-sm font-bold text-flask-gray-900">
              {formatMoney(amount, currencyCode)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-flask-gray-600">To</span>
            <span className="min-w-0 break-words text-right text-sm text-flask-gray-900">{to}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-flask-gray-600">On</span>
            <span className="text-sm text-flask-gray-900">{formatDay(day)}</span>
          </div>
        </div>

        {blocked ? (
          <div className="rounded-flask-lg border border-flask-danger-edge bg-flask-danger-bg p-4">
            <div className="flex items-start">
              <div className="flex-shrink-0">{NOTE_ICON("text-flask-danger")}</div>
              <div className="ml-3">
                <p className="text-sm font-bold text-flask-danger-ink">
                  Deposit cannot be corrected
                </p>
                <p className="mt-1 text-sm text-flask-danger-ink">
                  The following entity setting(s) are not configured:{" "}
                  <span className="font-semibold">{blockedBy.join(", ")}</span>. Configure them in{" "}
                  <a href={settingsHref} className="font-semibold underline">
                    Settings → Petty Cash
                  </a>{" "}
                  before changing or removing this deposit.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <fieldset className="space-y-3">
          <legend className="sr-only">Was the deposit made as stated?</legend>
          {radio("yes", "Yes, amount deposited as stated", false)}
          {radio("change", "No, there was a change in the details", correctionOff)}
          {radio("no", "No, there was no deposit", correctionOff)}
        </fieldset>

        {choice === "yes" ? (
          <div className="rounded-flask-lg bg-flask-amber-bg p-4">
            <div className="flex items-start">
              <div className="flex-shrink-0">{NOTE_ICON("text-flask-amber")}</div>
              <div className="ml-3">
                <p className="text-sm text-flask-amber-ink">
                  <span className="font-bold">Please Note:</span>
                </p>
                <p className="mt-1 text-sm text-flask-amber-ink">
                  By proceeding, you confirm that the stated deposit is accurate and has been
                  deposited to the specified bank.
                </p>
              </div>
            </div>
          </div>
        ) : choice ? (
          <div className="rounded-flask-lg border border-flask-danger-edge bg-flask-danger-bg p-4">
            <div className="flex items-start">
              <div className="flex-shrink-0">{NOTE_ICON("text-flask-danger")}</div>
              <div className="ml-3">
                <p className="text-sm text-flask-danger-ink">
                  <span className="font-bold">Please Note:</span>
                </p>
                <p className="mt-1 text-sm text-flask-danger-ink">
                  {/* no "in Xero" (2026-11-18): a company on its own has none, and the API
                      reverses it there only when the earlier report was published */}
                  By proceeding, you confirm that the stated deposit amount will be reversed.
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-6 flex gap-3">
        <button type="button" onClick={onClose} className={BACK_BUTTON}>
          Back
        </button>
        <button type="button" onClick={() => onProceed(choice)} className={PROCEED_BUTTON}>
          Proceed
        </button>
      </div>
    </Frame>
  );
}

/**
 * Flask's "Deposit to Bank" (#depositModal), reached by "No, there was a change": the amount really
 * deposited. Its Bank Account and Deposit Date fields were always hidden in Flask and are not drawn.
 */
export function DepositModal({
  onBack,
  onClose,
  currencyCode,
  busy,
  onProceed,
}: {
  onBack: () => void;
  onClose: () => void;
  currencyCode: string | null;
  busy: boolean;
  onProceed: (amount: number) => void;
}) {
  const [value, setValue] = useState("");
  // An empty amount is refused, never read as 0: a forgotten amount would reverse the deposit in
  // Xero (owner, 2026-10-26). A 0 typed on purpose still goes through.
  const [emptyRefused, setEmptyRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const amountInput = useAmountInput({
    value,
    onValue: (v) => {
      setValue(v);
      setEmptyRefused(false);
    },
  });
  const fieldId = useId();
  const messageId = `${fieldId}-message`;
  const proceed = () => {
    if (busy) return;
    if (value.trim() === "") {
      setEmptyRefused(true);
      field.current?.focus();
      return;
    }
    onProceed(parseMoney(value));
  };
  return (
    <Frame title="Deposit to Bank" z="z-50" onClose={busy ? undefined : onClose}>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-xl font-bold text-flask-gray-900">Deposit to Bank</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-flask-gray-400 hover:text-flask-gray-600"
        >
          {CLOSE_ICON}
        </button>
      </div>
      <div className="space-y-6">
        <div>
          <label htmlFor={fieldId} className="mb-2 block text-sm font-medium text-flask-gray-700">
            Deposit Amount <span className="text-flask-red-500">*</span>
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <span className="text-sm text-flask-gray-500">{currencyCode}</span>
            </div>
            <input
              ref={field}
              id={fieldId}
              autoComplete="off"
              placeholder="Enter amount deposited to bank"
              aria-required="true"
              aria-invalid={emptyRefused || undefined}
              aria-describedby={emptyRefused ? messageId : undefined}
              {...amountInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") proceed();
              }}
              className={`w-full rounded-flask-2xl border bg-flask-white py-3 pl-12 pr-3 text-flask-gray-700 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-flask-focus ${
                emptyRefused ? "border-flask-red-500" : "border-flask-gray-300"
              }`}
            />
          </div>
          {emptyRefused ? (
            <FieldMessage id={messageId}>
              The deposit amount is still empty. Add the amount to continue.
            </FieldMessage>
          ) : null}
        </div>
      </div>
      <div className="mt-6 flex gap-3">
        <button type="button" onClick={onBack} disabled={busy} className={BACK_BUTTON}>
          Back
        </button>
        <button type="button" onClick={proceed} disabled={busy} className={PROCEED_BUTTON}>
          {busy ? (
            <>
              <span
                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-flask-on-primary border-t-transparent"
                aria-hidden="true"
              />
              Please wait...
            </>
          ) : (
            "Proceed"
          )}
        </button>
      </div>
    </Frame>
  );
}

/**
 * The starting cash, asked before the company's FIRST report when onboarding skipped it (the user,
 * 2026-11-26): the start date (today by default, never later) and the cash in the petty cash box that
 * day. An empty amount is refused, never read as 0; a 0 typed on purpose goes through. The caller
 * saves it (PUT /opening-balance) and opens that day's Opening step; a refusal comes back as `error`.
 */
export function OpeningBalanceModal({
  today,
  currencyCode,
  busy,
  error,
  onClose,
  onSave,
}: {
  today: string;
  currencyCode: string | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (startDate: string, amount: number) => void;
}) {
  const [startDate, setStartDate] = useState(today);
  const [value, setValue] = useState("");
  const [emptyRefused, setEmptyRefused] = useState(false);
  const [dateRefused, setDateRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const amountInput = useAmountInput({
    value,
    onValue: (v) => {
      setValue(v);
      setEmptyRefused(false);
    },
  });
  const dateId = useId();
  const fieldId = useId();
  const messageId = `${fieldId}-message`;
  const dateMessageId = `${dateId}-message`;
  const noteId = `${fieldId}-note`;
  const save = () => {
    if (busy) return;
    if (!startDate || startDate > today) {
      setDateRefused(true);
      dateField.current?.focus();
      return;
    }
    if (value.trim() === "") {
      setEmptyRefused(true);
      field.current?.focus();
      return;
    }
    onSave(startDate, parseMoney(value));
  };
  return (
    <Frame title="Set your starting cash" z="z-50" onClose={busy ? undefined : onClose}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-flask-gray-900">Set your starting cash</h2>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          className="flex h-11 w-11 items-center justify-center text-flask-gray-400 hover:text-flask-gray-600"
        >
          {CLOSE_ICON}
        </button>
      </div>
      <p
        id={noteId}
        role="note"
        className="mb-6 flex items-start gap-2 rounded-flask-xl bg-flask-teal-soft px-4 py-3 text-sm text-flask-secondary-ink"
      >
        {NOTE_ICON("mt-0.5 shrink-0")}
        <span>
          Count the cash in your petty cash box at the start of that day and enter it here. Minty
          tracks every expense and top-up from this amount.
        </span>
      </p>
      <form
        className="space-y-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <label htmlFor={dateId} className="mb-2 block text-sm font-medium text-flask-gray-700">
            Start date
          </label>
          <input
            ref={dateField}
            id={dateId}
            type="date"
            value={startDate}
            max={today}
            onChange={(e) => {
              setStartDate(e.target.value);
              setDateRefused(e.target.value > today);
            }}
            aria-invalid={dateRefused || undefined}
            aria-describedby={dateRefused ? dateMessageId : undefined}
            className={`min-h-11 w-full rounded-flask-2xl border bg-flask-white px-3 py-3 text-flask-gray-700 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-flask-focus ${
              dateRefused ? "border-flask-red-500" : "border-flask-gray-300"
            }`}
          />
          {dateRefused ? (
            <FieldMessage id={dateMessageId}>
              {startDate
                ? `The start date can't be after today. Choose ${formatDay(today)} or earlier.`
                : "The start date is still empty. Choose the day to continue."}
            </FieldMessage>
          ) : null}
        </div>
        <div>
          <label htmlFor={fieldId} className="mb-2 block text-sm font-medium text-flask-gray-700">
            Cash in your petty cash box on that day{" "}
            <span className="text-flask-red-500" aria-hidden="true">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <span className="text-sm text-flask-gray-500">{currencyCode}</span>
            </div>
            <input
              ref={field}
              id={fieldId}
              autoComplete="off"
              placeholder="0.00"
              aria-required="true"
              aria-invalid={emptyRefused || undefined}
              aria-describedby={emptyRefused ? messageId : noteId}
              {...amountInput}
              className={`w-full rounded-flask-2xl border bg-flask-white py-3 pl-12 pr-3 text-flask-gray-700 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-flask-focus ${
                emptyRefused ? "border-flask-red-500" : "border-flask-gray-300"
              }`}
            />
          </div>
          {emptyRefused ? (
            <FieldMessage id={messageId}>
              The cash in your petty cash box is still empty. Add the amount to continue.
            </FieldMessage>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-flask-red-600">
            {error}
          </p>
        ) : null}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} disabled={busy} className={BACK_BUTTON}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={PROCEED_BUTTON}>
            {busy ? (
              <>
                <span
                  className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-flask-on-primary border-t-transparent"
                  aria-hidden="true"
                />
                Please wait...
              </>
            ) : (
              "Continue"
            )}
          </button>
        </div>
      </form>
    </Frame>
  );
}

/**
 * "Setup Required" (Flask's #setupSettingsModal) on minty-web's dialog (owner, 2026-11-17: every question in its
 * design): it cannot be dismissed - the only way on is the settings.
 * `missing` is lib/dashboard.ts `setupMissing`; its currency line links to minty-web's General tab
 * (`currencyHref`), the one place the country and currency are set (owner, 2026-11-03), and Set Up Settings to
 * the hub's Petty Cash Settings tab for the rest (both in the hub since 2026-11-10).
 */
export function SetupRequiredModal({
  missing,
  settingsHref,
  currencyHref,
}: {
  missing: string[];
  settingsHref: string;
  currencyHref: string;
}) {
  const stay = () => undefined; // it cannot be dismissed: the only way on is the settings
  return (
    <QuestionDialog
      title="Setup Required"
      image="dont"
      busy={false}
      hideBack
      confirmLabel="Set Up Settings"
      confirmHref={settingsHref}
      onConfirm={stay}
      onBack={stay}
      onDismiss={stay}
    >
      <p>Please complete your entity settings before proceeding.</p>
      <div>
        <p className="mb-2 font-semibold">Missing Settings:</p>
        <ul className="list-inside list-disc space-y-1">
          {missing.map((m) => (
            <li key={m}>
              {m === CHOOSE_CURRENCY ? (
                <a href={currencyHref} className="underline">
                  {m}
                </a>
              ) : (
                m
              )}
            </li>
          ))}
        </ul>
      </div>
    </QuestionDialog>
  );
}
