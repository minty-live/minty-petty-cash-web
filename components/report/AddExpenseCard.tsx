"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { useAmountInput } from "@minty/shared/amountInput";
import { UploadBox } from "@minty/shared/ui";
import {
  confirmed,
  IN_FIELD_CONFIRM_PADDING,
  InFieldConfirm,
  outlineOf,
  unconfirmed,
  unconfirmedWarning,
} from "@minty/shared/reader";

import { useToast } from "@/components/flask/Toasts";
import {
  canReadNow,
  outlineRing,
  ReadFailed,
  ReaderBlockedNote,
  ReadingInPreview,
  ReceiptNote,
  SuggestedLine,
  useReceiptReader,
} from "@/components/report/ReceiptReader";
import { DuplicateDialog } from "@/components/report/DuplicateDialog";
import { receiptPreviewItem, useReceiptUrls } from "@/components/report/receiptPreview";
import { ReceiptRow } from "@/components/report/ReceiptRow";
import { FieldMessage } from "@/components/report/ReportChrome";
import { QuestionDialog } from "@/components/ui/QuestionDialog";
import { ApiError, pettyCashFetch } from "@/lib/apiClient";
import { parseMoney } from "@/lib/currencyInput";
import { CONFIRM_DUPLICATE, duplicatesOf, type DuplicateWarning } from "@/lib/duplicates";
import {
  AttachmentFullScreenViewer,
  FilePreviewPane,
  fileToPreviewItem,
  type AttachmentPreviewItem,
} from "@/lib/filePreview";
import {
  edited,
  entryState,
  FIELD_NAMES,
  MISSING_TEXT,
  AI_READ_ID,
  NEW_SUPPLIER_TOKEN,
  readIdOf,
  rateMissingText,
  readerOff,
  readSupplier,
  SEVERAL_RECEIPTS,
  usedNote,
  showedAnything,
  withoutSuggestions,
  withSuggestions,
  type EntryState,
  type EntryValues,
  type SuggestedField,
} from "@/lib/expenseAi";
import {
  lineEdits,
  missingFields,
  newContactProblem,
  RECEIPT_ACCEPT,
  RECEIPT_FORMATS,
  RECEIPT_MISSING,
  receiptProblem,
  searchAccounts,
  searchSuppliers,
  type Account,
  type ExpenseLine,
  type RequiredField,
  type Supplier,
} from "@/lib/expenses";
import { descriptionProblem } from "@/lib/report";
import {
  AiCaution,
  convertedShortText,
  documentWarningText,
  exchangeFailedOf,
  exchangeFields,
  exchangeKept,
  exchangeOf,
  photoQuality,
  photoQualityText,
  ReadFailedLine,
  type DocumentWarning,
  type EvidenceRefusal,
  type Exchange,
  type PhotoFinding,
  type ReaderStatus,
} from "@minty/shared/reader";
import { CARD } from "@/components/flask/card";

const FIELD =
  "w-full rounded-flask-2xl border bg-flask-white py-3 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-flask-focus cursor-pointer";
const LABEL = "mb-2 block text-sm font-medium text-flask-gray-700";
const OUTLINE_BUTTON =
  "flex flex-1 items-center justify-center gap-2 rounded-flask-xl border border-flask-gray-300 bg-flask-white px-4 py-3 font-semibold text-flask-gray-900 transition-colors hover:bg-flask-hover";
const FILLED_BUTTON =
  "flex flex-1 items-center justify-center gap-2 rounded-flask-xl bg-flask-teal px-4 py-3 font-semibold text-flask-on-primary transition-colors hover:bg-flask-teal-hover active:bg-flask-teal-pressed disabled:opacity-70";
const ADD_FAILED = "An error occurred while adding the expense. Please try again.";
const EDIT_FAILED = "An error occurred while updating the expense. Please try again.";

/** A saved line as the card's values, for Edit Expense. */
function lineValues(line: ExpenseLine): EntryValues {
  return {
    amount: line.amount.toFixed(2),
    description: line.description ?? "",
    supplierText: line.supplier?.name ?? "",
    supplier: line.supplier,
    accountText: line.account?.name ?? "",
    account: line.account,
    newSupplier: null,
  };
}

const Star = () => (
  <>
    <span className="text-flask-red-500" aria-hidden="true">
      *
    </span>
    <span className="sr-only">(required)</span>
  </>
);

/** The sentence a refusal carried, or null when the API gave none (Flask's `fromServer`). */
function sentenceOf(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const body = err.body as { error?: unknown } | null;
  return body && typeof body.error === "string" ? body.error : null;
}

export type AddExpenseProps = {
  day: string;
  code: string | null;
  suppliers: Supplier[];
  accounts: Account[];
  canCreateSupplier: boolean;
  /**
   * The receipt reader's status (the page's `reader`, then each read's): switched on, a picked
   * receipt offers "Read receipt"; used up, the button is disabled with the reason (no count shown).
   */
  reader: ReaderStatus | null;
  /** A read's answer carried the company's new allowance: the page keeps it for every card. */
  onReaderStatus: (status: ReaderStatus) => void;
  /** A supplier made here, for the page's list (Flask pushes it onto `allContacts`). */
  onSupplierCreated: (supplier: Supplier) => void;
  onAdded: (line: ExpenseLine, total: number) => void;
  /** Edit Expense: the saved draft line the card opens filled in with; Save changes it in place. */
  line?: ExpenseLine | null;
  /** Edit Expense: the line as the API answers it after Save, with the new total. */
  onSaved?: (line: ExpenseLine, total: number) => void;
  onCancel: () => void;
  /** Whether the card holds input not saved yet - the wizard asks before leaving it (2026-11-17). */
  onDirty?: (dirty: boolean) => void;
  /** A restored auto-saved draft (2026-11-20): the card opens with these values and receipt. */
  start?: { values: EntryValues; file: File | null } | null;
  /** Each change to the typed values or the picked receipt, for the page's auto-saved draft. */
  onEntry?: (values: EntryValues, file: File | null) => void;
  /** The phone card's overlay: its text while something is sent, null when done. */
  setBusy: (text: string | null) => void;
  /** The API found no draft for the day: back to Opening with its sentence. */
  onNoDraft: (sentence: string) => void;
};

/**
 * Flask's "Add New Expense" card (`#addExpenseForm` in `report/expense.html`), inline below the
 * list: the receipt drop zone, Expense Amount, Description, the searchable Suppliers dropdown with
 * its "New Contact" panel, the Account Code dropdown, and Cancel / Add. Add checks the four
 * required fields as Flask does (red borders and one toast), then sends the line with its receipt
 * as one multipart `POST /reports/expenses/lines`; the server checks it all again.
 *
 * A picked receipt can be read (components/report/ReceiptReader.tsx, `POST /reports/expenses/extract`)
 * - only when the person presses "Read receipt", never on picking it (owner, 2026-11-18): its
 * suggestions fill only empty fields, ringed and marked, and the card never waits for it.
 *
 * With `line` it is "Edit Expense" (owner, 2026-11-16): the same card filled in from a saved draft
 * line, its receipt named in the drop zone. Save sends only what changed as one multipart
 * `PATCH /expense-lines/{id}` (a picked file replaces the line's receipt); nothing changed just
 * closes it.
 *
 * Either save may come back as DUP1's 409 (another line of the day with the same supplier and
 * amount; `lib/duplicates.ts`): `DuplicateDialog` asks, Go back keeps the card as typed, and Save
 * anyway sends the same form again with `confirm_duplicate=true`.
 *
 * The step's Save & Next / Save & Exit can press Add (Save) for the person through `ref`'s
 * `submit` - its "Add it and continue" (components/report/ExpensesStep.tsx).
 */
export function AddExpenseCard(props: AddExpenseProps) {
  const {
    day,
    code,
    suppliers,
    accounts,
    canCreateSupplier,
    reader: readerStatus,
    onReaderStatus,
    onSupplierCreated,
    onAdded,
    line = null,
    onSaved,
    onCancel,
    onDirty,
    start = null,
    onEntry,
    setBusy,
    onNoDraft,
  } = props;
  const editing = line !== null;
  const toast = useToast();
  const card = useRef<HTMLFormElement>(null);
  // the four typed fields, with the receipt reader's marks and notes on them (lib/expenseAi.ts)
  const [entry, setEntry] = useState<EntryState>(() =>
    entryState(start ? start.values : line ? lineValues(line) : undefined),
  );
  const { amount, description, supplierText, supplier, accountText, account } = entry.values;
  // the receipt's supplier the company lacks, added by the API when the line is saved (2026-11-23)
  const newSupplier = readSupplier(entry.values);
  const change = (field: SuggestedField, patch: Partial<EntryValues>) =>
    setEntry((state) => edited(state, field, patch));
  const amountInput = useAmountInput({
    value: amount,
    onValue: (v) => {
      change("amount", { amount: v });
      clearError("amount");
    },
  });
  const descriptionField = useRef<HTMLInputElement>(null);
  const descriptionMessage = descriptionProblem(description);
  // The card's latest state, for the answer that arrives seconds after the read started.
  const entryRef = useRef(entry);
  useEffect(() => {
    entryRef.current = entry;
  }, [entry]);
  // a read filled the card: the owner's caution stays under the fields until the line is saved
  // (2026-11-19); another receipt takes it away with the old suggestions
  const [aiFilled, setAiFilled] = useState(false);
  // a receipt in another currency (owner, 2026-11-19): the read's conversion and the figure it
  // gave - kept with the line only while the amount still holds that figure - or the currency no
  // rate was found for
  const [exchange, setExchange] = useState<{ how: Exchange; converted: string } | null>(null);
  // the read the card was filled from, sent with the line (the user, 2026-12-23: what the AI
  // answered is kept beside what is saved); another receipt forgets it
  const [readId, setReadId] = useState<string | null>(null);
  const [rateMissing, setRateMissing] = useState<string | null>(null);
  // the supplier's name as the last read receipt prints it, said beside the picked contact
  // several receipts in one file - the only refusal (the user, 2026-11-25): nothing filled, and
  // an OK-only question says why
  const [refused, setRefused] = useState<EvidenceRefusal | null>(null);
  // Add is refused while amber suggestions are not confirmed (a warning with "Add anyway" from the
  // owner, 2026-12-02; a block since the user, 2026-12-07; Go back / Confirm all since 2026-12-09, Confirm all adds since 12-11):
  // the fields it names
  const [unconfirmedAsk, setUnconfirmedAsk] = useState<SuggestedField[] | null>(null);
  // a wrong or poor receipt (the user, 2026-11-24) - warnings only, Add is never stopped: what the
  // read says it may be instead, and the free photo check (no AI) on the picked photo
  const [documentWarning, setDocumentWarning] = useState<DocumentWarning | null>(null);
  const [photoCheck, setPhotoCheck] = useState<{ file: File; finding: PhotoFinding | null } | null>(
    null,
  );
  // the required fields shown red: after a refused Add, or (owner, 2026-11-23) left empty by a read
  const [errors, setErrors] = useState<Set<RequiredField>>(new Set());
  const reader = useReceiptReader(
    (suggestions) => {
      const next = withSuggestions(entryRef.current, suggestions, {
        suppliers,
        accounts,
        code,
        day,
        canCreateSupplier,
      });
      entryRef.current = next;
      setEntry(next);
      setReadId(readIdOf(suggestions));
      const how = exchangeOf(suggestions);
      setExchange(
        how && suggestions.amount?.value ? { how, converted: suggestions.amount.value } : null,
      );
      const missing = exchangeFailedOf(suggestions);
      setRateMissing(missing);
      const showed = showedAnything(next) || missing !== null;
      if (showed) {
        setAiFilled(true);
        // owner, 2026-11-23: a required field the read left empty is red at once, with its
        // sentence (focus stays put - it moves only on a refused Add)
        const empty = missingFields({
          ...next.values,
          newSupplier: next.values.newSupplier ?? null,
          file: null,
        }).filter((field) => field !== "file");
        setErrors(new Set(empty));
      }
      return showed;
    },
    onReaderStatus,
    day,
    setRefused,
    setDocumentWarning,
  );
  // the receipt and an object URL of it, made when it is picked and let go when it is replaced
  const [picked, setPicked] = useState<Picked | null>(() =>
    start?.file ? { file: start.file, url: URL.createObjectURL(start.file) } : null,
  );
  const pickedRef = useRef<Picked | null>(picked);
  useEffect(() => () => revoke(pickedRef.current), []);
  const file = picked?.file ?? null;
  // Edit Expense: the saved receipt, read for its preview while no other file is picked; its row's
  // × takes it off, and Save is then refused until one is attached (the user, 2026-12-10)
  const [savedRemoved, setSavedRemoved] = useState(false);
  const savedReceipt = savedRemoved ? null : (line?.receipts[0] ?? null);
  const savedUrls = useReceiptUrls(line);
  const savedGot = savedReceipt ? savedUrls[savedReceipt.id] : undefined;
  // the free photo check on every receipt picked or restored, kept with the file it is about
  useEffect(() => {
    if (!file) return;
    let current = true;
    void photoQuality(file).then((finding) => {
      if (current) setPhotoCheck({ file, finding: finding ?? null });
    });
    return () => {
      current = false;
    };
  }, [file]);
  const photoFinding = photoCheck && photoCheck.file === file ? photoCheck.finding : null;
  // input not saved yet: a saved line's fields changed or a new receipt; a new line's anything typed
  const holdsInput =
    file !== null ||
    (line
      ? Object.keys(lineEdits(line, { amount, description, supplier, account })).length > 0 ||
        newSupplier !== null
      : [amount, description, supplierText, accountText].some((v) => (v ?? "").trim() !== ""));
  const onDirtyRef = useRef(onDirty);
  useEffect(() => {
    onDirtyRef.current = onDirty;
  });
  useEffect(() => {
    onDirtyRef.current?.(holdsInput);
  }, [holdsInput]);
  useEffect(() => () => onDirtyRef.current?.(false), []);
  const onEntryRef = useRef(onEntry);
  useEffect(() => {
    onEntryRef.current = onEntry;
  });
  useEffect(() => {
    onEntryRef.current?.(entry.values, file);
  }, [entry.values, file]);
  const [newContact, setNewContact] = useState<string | null>(null);
  const newContactField = useRef<HTMLInputElement>(null);
  const newContactMessage = newContact === null ? null : newContactProblem(newContact);
  const [sending, setSending] = useState(false);
  // DUP1: the API found a line like this one; the question is open until Go back or Save anyway
  const [duplicate, setDuplicate] = useState<{
    warning: DuplicateWarning;
    again: () => void;
  } | null>(null);

  // Flask scrolls the card into view as it opens.
  useEffect(() => {
    const timer = window.setTimeout(
      () => card.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      100,
    );
    return () => window.clearTimeout(timer);
  }, []);

  const clearError = (field: RequiredField) =>
    setErrors((all) => {
      if (!all.has(field)) return all;
      const next = new Set(all);
      next.delete(field);
      return next;
    });

  function pickSupplier(s: Supplier) {
    change("supplier", { supplier: s, supplierText: s.name, newSupplier: null });
    clearError("supplier");
  }

  function pickAccount(a: Account) {
    change("account", { account: a, accountText: a.name });
    clearError("account");
  }

  // the conversion holds while the amount is still the converted figure
  const converted = exchange && exchangeKept(amount, exchange.converted) ? exchange.how : null;
  const convertedDetail = converted ? `${convertedShortText(converted, code)}.` : null;

  /** Amount and description are text inputs: their Confirm sits inside the input (the user, 2026-12-10). */
  const confirmInField = (field: SuggestedField) =>
    // the user, 2026-12-10: the account's too, just left of its arrow
    (field === "amount" || field === "description" || field === "account") &&
    outlineOf(entry, field) === "check";
  function confirmField(field: SuggestedField, inputId: string) {
    setEntry((state) => confirmed(state, field));
    // the button goes with the line: the keyboard goes to its field
    document.getElementById(inputId)?.focus();
  }
  const inFieldConfirm = (field: SuggestedField, inputId: string) =>
    confirmInField(field) ? (
      <InFieldConfirm
        onConfirm={() => confirmField(field, inputId)}
        confirmLabel={`Confirm the ${FIELD_NAMES[field]}`}
      />
    ) : null;
  const confirmPadding = (field: SuggestedField) =>
    confirmInField(field) ? IN_FIELD_CONFIRM_PADDING : "pr-3";

  /** A field holding the reader's suggestion: its ring, the line under it, or the note offering another reading. */
  function readerExtras(field: SuggestedField, inputId: string) {
    const band = entry.marks[field];
    const note = entry.notes[field];
    // the user, 2026-11-25: an inferred description and its account - orange
    const check = outlineOf(entry, field) === "check";
    return (
      <>
        {band ? (
          <SuggestedLine
            id={`${inputId}_suggested`}
            field={field}
            check={check}
            // the user, 2026-12-10: the phrase alone - the amount's conversion only after it
            detail={field === "amount" ? convertedDetail : null}
            onConfirm={() => confirmField(field, inputId)}
            confirmInField={confirmInField(field)}
          />
        ) : null}
        {note ? (
          <ReceiptNote
            text={note.text}
            onAction={() => setEntry((state) => usedNote(state, field))}
          />
        ) : null}
      </>
    );
  }
  // the read's outline (the user, 2026-11-25): teal suggested, orange to check, red left empty -
  // the red is a warning only, and gives way to a required field's own red border and sentence
  const suggested = (field: SuggestedField) =>
    field !== "description" && invalid(field) ? "" : outlineRing(entry, field);
  const describedBy = (field: SuggestedField, inputId: string, ...others: (string | null)[]) =>
    [entry.marks[field] ? `${inputId}_suggested` : null, ...others].filter(Boolean).join(" ") ||
    undefined;

  async function createSupplier() {
    if (newContactMessage) {
      newContactField.current?.focus();
      return;
    }
    const name = (newContact ?? "").trim();
    setNewContact(name);
    if (!name) {
      toast("Who should I put down as the contact?", "error");
      return;
    }
    setBusy("Creating Contact...");
    try {
      const made = await pettyCashFetch<Supplier>("/suppliers", { method: "POST", json: { name } });
      onSupplierCreated(made);
      pickSupplier(made);
      setNewContact(null);
      toast("That contact's added!", "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      toast(sentenceOf(err) ?? "I couldn't add that contact. Mind trying again?", "error");
    } finally {
      setBusy(null);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    void submit();
  }

  /**
   * Add (Save, editing): true once the line is saved, false on a refusal. `suggestionsConfirmed`:
   * the refusal's Confirm all has just confirmed them (its state not yet rendered).
   */
  async function submit({ suggestionsConfirmed = false } = {}): Promise<boolean> {
    if (sending) return false;
    if (descriptionMessage) {
      descriptionField.current?.focus();
      return false;
    }
    // a saved line keeps its receipt unless another is picked or it was removed
    const keepsReceipt = savedReceipt !== null;
    const missing = missingFields({
      amount,
      supplierText,
      supplier,
      newSupplier,
      accountText,
      account,
      file,
    }).filter((field) => !(field === "file" && keepsReceipt && !file));
    setErrors(new Set(missing));
    if (missing.length > 0 || (!supplier && !newSupplier) || !account || (!file && !keepsReceipt)) {
      toast("Please fill out the Required Fields", "error");
      return false;
    }
    // amber suggestions not confirmed: refused, every time (the user, 2026-12-07)
    const open = suggestionsConfirmed ? [] : unconfirmed(entry, SUGGESTED_ORDER);
    if (open.length > 0) {
      setUnconfirmedAsk(open);
      return false;
    }
    // what is on the card is what is sent: a reading still out is dropped
    reader.cancel();
    if (line) return save(line, file);
    if (!file) return false;
    const form = new FormData();
    form.append("transaction_date", day);
    form.append("amount", String(parseMoney(amount)));
    form.append("description", description);
    if (supplier) form.append("supplier_id", supplier.id);
    else if (newSupplier) form.append(NEW_SUPPLIER_TOKEN, newSupplier.token);
    form.append("account_id", account.id);
    form.append("receipt", file, file.name);
    if (converted)
      for (const [name, value] of Object.entries(exchangeFields(converted)))
        form.append(name, value);
    if (readId) form.append(AI_READ_ID, readId);
    return sendNew(form);
  }

  /** DUP1's 409 (`lib/duplicates.ts`): ask, and Save anyway sends `form` again with the flag. */
  function askDuplicate(err: unknown, form: FormData, send: (form: FormData) => Promise<unknown>) {
    const warning = duplicatesOf(err);
    if (!warning) return false;
    setDuplicate({
      warning,
      again: () => {
        form.set(CONFIRM_DUPLICATE, "true");
        void send(form);
      },
    });
    return true;
  }

  /** Add's multipart `POST /reports/expenses/lines`: true once the line is added. */
  async function sendNew(form: FormData): Promise<boolean> {
    setSending(true);
    setBusy("Saving...");
    try {
      const answer = await pettyCashFetch<{ line: ExpenseLine; total: number }>(
        "/reports/expenses/lines",
        { method: "POST", form },
      );
      setBusy(null);
      if (form.has(NEW_SUPPLIER_TOKEN) && answer.line.supplier)
        onSupplierCreated(answer.line.supplier);
      onAdded(answer.line, answer.total);
      toast("Expense added successfully!", "success");
      return true;
    } catch (err) {
      setBusy(null);
      setSending(false);
      if (err instanceof ApiError && err.status === 401) return false;
      if (askDuplicate(err, form, sendNew)) return false;
      const body = err instanceof ApiError ? (err.body as { to?: string } | null) : null;
      if (body?.to === "opening") {
        onNoDraft(err instanceof ApiError ? err.message : ADD_FAILED);
        return false;
      }
      toast(sentenceOf(err) ?? ADD_FAILED, "error");
      return false;
    }
  }

  /** Edit Expense's Save: only the changed fields, and a picked file as the new receipt. */
  async function save(saved: ExpenseLine, newReceipt: File | null): Promise<boolean> {
    const changes = lineEdits(saved, { amount, description, supplier, account });
    if (newSupplier) changes[NEW_SUPPLIER_TOKEN] = newSupplier.token;
    if (Object.keys(changes).length === 0 && !newReceipt) {
      onCancel();
      return true;
    }
    const form = new FormData();
    for (const [name, value] of Object.entries(changes)) form.append(name, value);
    if (newReceipt) form.append("receipt", newReceipt, newReceipt.name);
    // the new receipt's read
    if (newReceipt && readId) form.append(AI_READ_ID, readId);
    // a new receipt's conversion goes with its amount (a changed amount without it clears the old one)
    if (converted) {
      if (!form.has("amount")) form.append("amount", String(parseMoney(amount)));
      for (const [name, value] of Object.entries(exchangeFields(converted)))
        form.append(name, value);
    }
    return sendEdit(saved, form);
  }

  /** Edit Expense's multipart `PATCH /expense-lines/{id}`: true once the line is saved. */
  async function sendEdit(saved: ExpenseLine, form: FormData): Promise<boolean> {
    setSending(true);
    setBusy("Saving...");
    try {
      const answer = await pettyCashFetch<{ line: ExpenseLine; total: number }>(
        `/expense-lines/${encodeURIComponent(saved.id)}`,
        { method: "PATCH", form },
      );
      setBusy(null);
      if (form.has(NEW_SUPPLIER_TOKEN) && answer.line.supplier)
        onSupplierCreated(answer.line.supplier);
      onSaved?.(answer.line, answer.total);
      toast("Expense updated successfully!", "success");
      return true;
    } catch (err) {
      setBusy(null);
      setSending(false);
      if (err instanceof ApiError && err.status === 401) return false;
      if (askDuplicate(err, form, (again) => sendEdit(saved, again))) return false;
      const body = err instanceof ApiError ? (err.body as { to?: string } | null) : null;
      if (body?.to === "opening") {
        onNoDraft(err instanceof ApiError ? err.message : EDIT_FAILED);
        return false;
      }
      toast(sentenceOf(err) ?? EDIT_FAILED, "error");
      return false;
    }
  }

  // a field holding a suggestion has a value, so it is not red whatever a refused Add said before
  const invalid = (field: RequiredField) =>
    errors.has(field) && !(field !== "file" && entry.marks[field]);
  const border = (field: RequiredField) =>
    invalid(field) ? "border-flask-red-500" : "border-flask-gray-300";
  // a red field's sentence under it (Part 11: the issue, then the action)
  type Missing = keyof typeof MISSING_TEXT;
  const missingId = (field: Missing) => (invalid(field) ? `expense_${field}_missing` : null);
  const missingLine = (field: Missing) =>
    invalid(field) ? (
      <FieldMessage id={`expense_${field}_missing`}>{MISSING_TEXT[field]}</FieldMessage>
    ) : null;

  // the refusal on Add while amber suggestions are not confirmed (the user, 2026-12-07)
  const askWords = unconfirmedAsk
    ? unconfirmedWarning(
        "receipt",
        unconfirmedAsk.map((f) => FIELD_NAMES[f]),
        editing ? "save it" : "add the expense",
      )
    : null;
  // Go back (or Escape) closes it and goes to the first field still to confirm
  const toFirstUnconfirmed = () => {
    const first = unconfirmedAsk?.[0];
    setUnconfirmedAsk(null);
    if (first) document.getElementById(SUGGESTED_INPUT[first])?.focus();
  };
  // Confirm all confirms every field it names and adds the expense in the same press (the user,
  // 2026-12-11; a second Add from 2026-12-09). Confirming changes no value, so what is sent is the
  // card as it stands; the other checks (required fields, duplicates) still apply.
  const confirmAllUnconfirmed = () => {
    const fields = unconfirmedAsk ?? [];
    setUnconfirmedAsk(null);
    setEntry((state) => fields.reduce((next, field) => confirmed(next, field), state));
    void submit({ suggestionsConfirmed: true });
  };

  return (
    <form ref={card} noValidate onSubmit={add} className={CARD} aria-labelledby="addExpenseTitle">
      <h2 id="addExpenseTitle" className="mb-6 text-xl font-bold text-flask-gray-900">
        {editing ? "Edit Expense" : "Add New Expense"}
      </h2>

      <ReceiptDrop
        picked={picked}
        kept={savedReceipt?.name ?? null}
        saved={
          savedReceipt
            ? {
                item: savedGot?.url ? receiptPreviewItem(savedReceipt, savedGot.url) : null,
                failed: savedGot?.failed === true,
              }
            : null
        }
        invalid={errors.has("file")}
        // Minty scanning in the preview's place while it reads (the user, 2026-12-07)
        busy={reader.reading ? <ReadingInPreview status={readerStatus} /> : null}
        // the second way into a read (the user, 2026-12-07): the box's own picker, on its title line
        readerStatus={readerStatus}
        onRemoveKept={() => setSavedRemoved(true)}
        onFile={(f) => {
          revoke(pickedRef.current);
          const next = f ? { file: f, url: URL.createObjectURL(f) } : null;
          pickedRef.current = next;
          setPicked(next);
          // the old receipt's suggestions go with it; what the person typed stays
          setEntry(withoutSuggestions);
          setAiFilled(false);
          setExchange(null);
          setReadId(null);
          setRateMissing(null);
          setRefused(null);
          setDocumentWarning(null);
          reader.cancel();
          if (f) clearError("file");
          // a new receipt is read at once (the user, 2026-11-26: no "Read receipt" button) - unless
          // the company's AI allowance is used up or the reader is off for the session; the same
          // receipt is never read again (Try again in a failure's message is the person's own)
          if (f && canReadNow(readerStatus)) void reader.read(f);
        }}
      >
        {reader.failure && !reader.reading ? (
          <ReadFailed
            failure={reader.failure}
            canRetry={reader.canRetry}
            onRetry={() => {
              setRefused(null);
              setDocumentWarning(null);
              void reader.retry();
            }}
            onManual={() => {
              reader.dismiss();
              card.current?.querySelector<HTMLInputElement>("#expense_amount")?.focus();
            }}
          />
        ) : null}
        {photoFinding ? <ReadFailedLine text={photoQualityText(photoFinding)} /> : null}
        {documentWarning && !reader.reading ? (
          // the more specific word on a refused read too: "a bank payment confirmation"
          <ReadFailedLine text={documentWarningText(documentWarning, "receipt")} />
        ) : null}
        {/* the used-up reason: under a receipt, and beside the disabled Read with Minty */}
        {(file !== null || readerStatus?.enabled) && !readerOff() ? (
          <ReaderBlockedNote status={readerStatus} />
        ) : null}
      </ReceiptDrop>
      <div role="status" aria-live="polite" className="sr-only">
        {entry.announcement}
      </div>

      <div className="mb-4">
        <label htmlFor="expense_amount" className={LABEL}>
          Expense Amount <Star />
        </label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
            <span className="text-sm text-flask-gray-500">{code}</span>
          </div>
          <input
            id="expense_amount"
            autoComplete="off"
            placeholder="0.00"
            aria-required="true"
            aria-invalid={invalid("amount") || undefined}
            aria-describedby={describedBy("amount", "expense_amount", missingId("amount"))}
            {...amountInput}
            className={`${FIELD} ${border("amount")} ${suggested("amount")} pl-12 ${confirmPadding("amount")} text-flask-black`}
          />
          {inFieldConfirm("amount", "expense_amount")}
        </div>
        {missingLine("amount")}
        {readerExtras("amount", "expense_amount")}
        {rateMissing && !amount.trim() ? (
          <p role="status" className="mt-1.5 break-words text-sm text-text-secondary">
            {rateMissingText(rateMissing, code)}
          </p>
        ) : null}
      </div>

      <div className="mb-4">
        <label htmlFor="expense_description" className={LABEL}>
          Description
        </label>
        <div className="relative">
          <input
            ref={descriptionField}
            id="expense_description"
            type="text"
            autoComplete="off"
            placeholder="Description (Optional)"
            value={description}
            aria-invalid={descriptionMessage ? true : undefined}
            aria-describedby={describedBy(
              "description",
              "expense_description",
              descriptionMessage ? "expense_description_message" : null,
            )}
            onChange={(e) => change("description", { description: e.target.value })}
            className={`${FIELD} ${descriptionMessage ? "border-flask-red-500" : "border-flask-gray-300"} ${suggested("description")} pl-3 ${confirmPadding("description")} truncate text-flask-gray-700`}
          />
          {inFieldConfirm("description", "expense_description")}
        </div>
        {descriptionMessage ? (
          <FieldMessage id="expense_description_message">{descriptionMessage}</FieldMessage>
        ) : null}
        {readerExtras("description", "expense_description")}
      </div>

      {newContact === null ? (
        <div className="mb-4">
          <SearchField
            id="expense_contact"
            label={
              <>
                Suppliers <Star />
              </>
            }
            placeholder="Select a contact"
            text={supplierText}
            invalid={invalid("supplier")}
            className={suggested("supplier")}
            describedBy={describedBy("supplier", "expense_contact", missingId("supplier"))}
            onText={(text) => {
              change("supplier", {
                supplierText: text,
                ...(supplier && text.trim() !== supplier.name ? { supplier: null } : {}),
                ...(entry.values.newSupplier && text.trim() !== entry.values.newSupplier.name
                  ? { newSupplier: null }
                  : {}),
              });
              clearError("supplier");
            }}
            listFor={(text, how) => {
              // a click shows every supplier - unless the box holds a name no supplier has (the
              // receipt's, owner 2026-11-23), which opens on its own search with its "+ Add"
              if ((how === "click" && supplier) || !text.trim()) {
                // the note from the moment the list opens (owner, 2026-11-12; onboarding's wording),
                // so it opens even before the company has a supplier
                const all = supplierOptions(
                  searchSuppliers(suppliers, "").matches,
                  null,
                  pickSupplier,
                  setNewContact,
                );
                const list = canCreateSupplier ? [CONTACT_HINT_ROW, ...all] : all;
                return list.length > 0 ? list : null;
              }
              const { matches, offerNew } = searchSuppliers(suppliers, text);
              const offer = canCreateSupplier ? offerNew : null;
              if (matches.length > 0)
                return supplierOptions(matches, offer, pickSupplier, setNewContact);
              return noSupplierOptions(offer, setNewContact);
            }}
          />
          {missingLine("supplier")}
          {readerExtras("supplier", "expense_contact")}
        </div>
      ) : (
        <div className="mb-4 rounded-flask-xl border border-flask-gray-300 bg-flask-white p-6 shadow-flask-lg">
          <label htmlFor="new_contact" className={LABEL}>
            New Contact <Star />
          </label>
          <input
            ref={newContactField}
            id="new_contact"
            type="text"
            autoComplete="off"
            placeholder="Enter a New Contact"
            aria-required="true"
            aria-invalid={newContactMessage ? true : undefined}
            aria-describedby={newContactMessage ? "new_contact_message" : undefined}
            value={newContact}
            onChange={(e) => setNewContact(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void createSupplier();
              }
            }}
            className={`${FIELD} ${newContactMessage ? "border-flask-red-500" : "border-flask-gray-300"} pl-3 pr-3 text-flask-gray-700`}
          />
          {newContactMessage ? (
            <FieldMessage id="new_contact_message">{newContactMessage}</FieldMessage>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setNewContact(null);
                change("supplier", { supplierText: "", supplier: null, newSupplier: null });
              }}
              className="flex-1 rounded-flask-xl border border-flask-gray-300 bg-flask-white px-4 py-2 text-sm font-medium text-flask-gray-900 transition-colors hover:bg-flask-hover"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void createSupplier()}
              className="flex-1 rounded-flask-xl bg-flask-teal px-4 py-2 text-sm font-medium text-flask-on-primary transition-colors hover:bg-flask-teal-hover active:bg-flask-teal-pressed"
            >
              Create
            </button>
          </div>
        </div>
      )}

      <div className="mb-4">
        <SearchField
          id="expense_account_code"
          label={
            <>
              Account Code <Star />
            </>
          }
          placeholder="Select an account code"
          text={accountText}
          invalid={invalid("account")}
          className={suggested("account")}
          describedBy={describedBy("account", "expense_account_code", missingId("account"))}
          onText={(text) => {
            change("account", {
              accountText: text,
              ...(account && text.trim() !== account.name ? { account: null } : {}),
            });
            clearError("account");
          }}
          listFor={(text, how) => {
            const list = how === "click" ? accounts : searchAccounts(accounts, text);
            return list.length > 0 ? accountOptions(list, pickAccount) : null;
          }}
          trailing={inFieldConfirm("account", "expense_account_code")}
        />
        {missingLine("account")}
        {readerExtras("account", "expense_account_code")}
      </div>

      {aiFilled ? <AiCaution id={AI_CAUTION_ID} /> : null}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => {
            reader.cancel();
            onCancel();
          }}
          className={OUTLINE_BUTTON}
        >
          <span>Cancel</span>
        </button>
        <button
          type="submit"
          disabled={sending}
          aria-describedby={aiFilled ? AI_CAUTION_ID : undefined}
          className={FILLED_BUTTON}
        >
          <span>{editing ? "Save" : "Add"}</span>
        </button>
      </div>
      {/* portalled to <body>: outside the form in the page, so it never submits it */}
      {duplicate ? (
        <DuplicateDialog
          warning={duplicate.warning}
          code={code}
          onSaveAnyway={() => {
            setDuplicate(null);
            duplicate.again();
          }}
          onBack={() => setDuplicate(null)}
        />
      ) : null}
      {unconfirmedAsk && askWords ? (
        <QuestionDialog
          title={askWords.title}
          image="dont"
          busy={false}
          confirmLabel="Confirm all"
          onConfirm={confirmAllUnconfirmed}
          onBack={toFirstUnconfirmed}
        >
          <p>{askWords.text}</p>
        </QuestionDialog>
      ) : null}
      {refused === "several_documents" ? (
        <QuestionDialog
          title={SEVERAL_RECEIPTS.title}
          image="dont"
          busy={false}
          confirmLabel="OK"
          hideBack
          onConfirm={() => setRefused(null)}
          onBack={() => setRefused(null)}
        >
          <p>{SEVERAL_RECEIPTS.text}</p>
        </QuestionDialog>
      ) : null}
    </form>
  );
}

const AI_CAUTION_ID = "expense_ai_caution";

/** The suggested fields in the card's order, and each one's input (the warning's Go back goes there). */
const SUGGESTED_ORDER: readonly SuggestedField[] = ["amount", "description", "supplier", "account"];
const SUGGESTED_INPUT: Record<SuggestedField, string> = {
  amount: "expense_amount",
  description: "expense_description",
  supplier: "expense_contact",
  account: "expense_account_code",
};

/* ---------- the two dropdowns ---------- */

type Option = { key: string; content: ReactNode; className: string; pick?: () => void };

const ITEM = "cursor-pointer px-4 py-2 hover:bg-flask-hover";

/** A supplier list's note, shown as it opens (onboarding's "Type a contact name..."). */
const CONTACT_HINT_ROW: Option = {
  key: "hint",
  className: "border-b border-flask-gray-100 px-4 py-2 text-xs text-flask-gray-500",
  content: <div>Type a contact name to add a new contact</div>,
};

function supplierOptions(
  matches: Supplier[],
  offerNew: string | null,
  pick: (s: Supplier) => void,
  offer: (name: string) => void,
): Option[] {
  const options: Option[] = matches.map((s, i) => ({
    key: s.id,
    // every row ruled off but the last contact (Flask: border-b, none before the "+ Add" row)
    className: `${ITEM} ${i < matches.length - 1 ? "border-b border-flask-gray-100" : ""}`,
    content: <div className="text-sm font-medium text-flask-gray-900">{s.name}</div>,
    pick: () => pick(s),
  }));
  if (offerNew) {
    options.push({
      key: "add-new",
      className: `${ITEM} border-t border-flask-gray-200`,
      content: (
        <div className="text-flask-gray-600 hover:text-flask-gray-800">
          + Add &apos;{offerNew}&apos; as a new contact
        </div>
      ),
      pick: () => offer(offerNew),
    });
  }
  return options;
}

function noSupplierOptions(offerNew: string | null, offer: (name: string) => void): Option[] {
  const options: Option[] = [
    {
      key: "none",
      className: `px-4 py-2 text-flask-gray-600 ${offerNew ? "border-b border-flask-gray-100" : ""}`,
      content: <div className="text-sm">No contact found</div>,
    },
  ];
  if (offerNew) {
    options.push({
      key: "add-new",
      className: ITEM,
      content: (
        <div className="text-flask-gray-600 hover:text-flask-gray-800">
          + Add &apos;{offerNew}&apos; as a new contact
        </div>
      ),
      pick: () => offer(offerNew),
    });
  }
  return options;
}

function accountOptions(list: Account[], pick: (a: Account) => void): Option[] {
  return list.map((a, i) => ({
    key: a.id,
    className: `${ITEM} ${i < list.length - 1 ? "border-b border-flask-gray-100" : ""}`,
    content: (
      <>
        <div className="text-sm font-medium text-flask-gray-900">{a.name}</div>
        <div className="text-xs text-flask-gray-500">{a.code}</div>
      </>
    ),
    pick: () => pick(a),
  }));
}

/**
 * Flask's searchable dropdown field (`#expense_contact`, `#expense_account_code`): a text input with
 * a chevron that turns over while the list is open. A click lists everything; typing filters; a
 * focus with text filters; leaving closes it (after 200ms, as Flask does). ↑/↓ move through the
 * rows that can be picked, Enter picks the highlighted one or the first, Escape closes.
 */
function SearchField({
  id,
  label,
  placeholder,
  text,
  invalid,
  className = "",
  describedBy,
  onText,
  listFor,
  trailing = null,
}: {
  id: string;
  label: ReactNode;
  placeholder: string;
  text: string;
  invalid: boolean;
  /** Extra classes on the input (the receipt reader's ring). */
  className?: string;
  describedBy?: string;
  onText: (text: string) => void;
  /** The rows for `text`, or null for a closed list. */
  listFor: (text: string, how: "click" | "typed") => Option[] | null;
  /** Drawn inside the box, just left of the arrow (the reader's Confirm, the user 2026-12-10). */
  trailing?: ReactNode;
}) {
  const [options, setOptions] = useState<Option[] | null>(null);
  const [active, setActive] = useState(-1);
  const blurTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(blurTimer.current), []);
  // A press on `trailing` (the reader's Confirm) hands the keyboard back to the box: that focus is
  // quiet - it never opens the list (the user, 2026-12-10), and shuts one already open (Go back's
  // focus opens it; the user, 2026-12-11).
  const quietFocus = useRef(false);

  const open = options !== null;
  const pickable = (options ?? []).filter((o) => o.pick);
  const show = (next: Option[] | null) => {
    setOptions(next);
    setActive(-1);
  };

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!open || pickable.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % pickable.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? pickable.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pickable[active < 0 ? 0 : active].pick?.();
      show(null);
    } else if (e.key === "Escape") {
      e.preventDefault();
      show(null);
    }
  }

  const listId = `${id}_list`;
  const activeOption = active >= 0 ? pickable[active] : undefined;
  return (
    <>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-required="true"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-activedescendant={activeOption ? `${listId}_${activeOption.key}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={text}
          onClick={() => show(listFor(text, "click"))}
          onChange={(e) => {
            onText(e.target.value);
            show(listFor(e.target.value, "typed"));
          }}
          onFocus={() => {
            window.clearTimeout(blurTimer.current);
            if (quietFocus.current) {
              quietFocus.current = false;
              show(null);
              return;
            }
            if (text.trim()) show(listFor(text, "typed"));
          }}
          onBlur={() => {
            blurTimer.current = window.setTimeout(() => show(null), 200);
          }}
          onKeyDown={onKeyDown}
          className={`${FIELD} ${invalid ? "border-flask-red-500" : "border-flask-gray-300"} ${className} pl-3 ${trailing ? "truncate pr-32" : "pr-10"} text-flask-gray-700 placeholder:text-flask-gray-700`}
        />
        {trailing ? (
          // the arrow keeps the right 32px; Confirm sits in the 80px before it
          <div
            className="absolute inset-y-0 right-8 w-24"
            onClickCapture={() => {
              quietFocus.current = true;
              // only the focus this press causes: never a later one
              window.setTimeout(() => (quietFocus.current = false), 0);
            }}
          >
            {trailing}
          </div>
        ) : null}
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3">
          <svg
            className={`h-5 w-5 text-flask-gray-400 transition-transform duration-200 ease-in-out ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
        {open ? (
          <div
            id={listId}
            role="listbox"
            className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-flask-lg border border-flask-gray-300 bg-flask-white shadow-flask-lg"
          >
            {options.map((o) => {
              const highlighted = o === activeOption;
              return (
                <div
                  key={o.key}
                  id={`${listId}_${o.key}`}
                  role={o.pick ? "option" : "presentation"}
                  aria-selected={o.pick ? highlighted : undefined}
                  ref={(el) => {
                    if (el && highlighted)
                      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
                  }}
                  className={`${o.className} ${highlighted ? "bg-flask-hover" : ""}`}
                  onMouseDown={(e) => {
                    // keep the focus in the input, so its blur does not close the list first
                    e.preventDefault();
                    if (!o.pick) return;
                    o.pick();
                    show(null);
                  }}
                >
                  {o.content}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ---------- the receipt drop zone ---------- */

type Picked = { file: File; url: string };

function revoke(picked: Picked | null) {
  if (picked) URL.revokeObjectURL(picked.url);
}

/** What the box says Minty does with a receipt, while the reader can read (the user's design, 2026-12-10). */
export const RECEIPT_MINTY_TEXT =
  "Minty reads it and fills in the amount, supplier and account code for you.";

/**
 * The receipt's upload box (`@minty/shared/ui`'s `UploadBox`, the user's design of 2026-12-10 - in
 * place of Flask's `#uploadArea`): "Upload a receipt", what Minty does with it while the reader can
 * read, then "Browse files or drag and drop", PDF / JPEG / PNG / HEIC up to 10MB; drawn only while
 * there is no receipt - before a new expense's first one, or on an old
 * line saved without one (the owner, 2026-12-02). Above it, the receipt is previewed as
 * Bills' Add Payment previews an attachment (the user, 2026-11-24; `@minty/shared/filePreview`):
 * its name and size, the photo or every PDF page drawn in a grey pane, and View full in the
 * pane's corner opening it full screen on this page. Under the pane the file sits in a row
 * (`ReceiptRow`, as Bills lists an uploaded file) with × (the user, 2026-12-10 - back in place of
 * the owner's Replace of 2026-12-02): on a picked file it takes it off (Edit Expense's saved receipt
 * comes back), on the saved receipt it calls `onRemoveKept`; the box comes back with the focus. A
 * refused or cancelled pick leaves the receipt as it was. Add / Save
 * are refused with `RECEIPT_MISSING` under the box while there is none. Edit Expense previews the
 * saved receipt (`saved`) until another is picked. `children` sit right under the box (the receipt
 * reader's "Reading the receipt…", where Flask put it).
 */
function ReceiptDrop({
  picked,
  kept = null,
  saved,
  invalid,
  onRemoveKept,
  onFile,
  busy = null,
  readerStatus,
  children,
}: {
  /**
   * Drawn in the preview's place while set - Minty scanning (the user, 2026-12-07; the box's place
   * from 2026-11-26), with the receipt row and the box hidden; they come back when it goes.
   */
  busy?: ReactNode;
  picked: Picked | null;
  /** Edit Expense: the saved receipt's name, shown until another file is picked. */
  kept?: string | null;
  /** Edit Expense: the saved receipt once read (`useReceiptUrls`), for its preview. */
  saved?: { item: AttachmentPreviewItem | null; failed: boolean } | null;
  invalid: boolean;
  /** Edit Expense: the saved receipt's ×. */
  onRemoveKept?: () => void;
  onFile: (file: File | null) => void;
  /** The reader's status: while it can read, the box says what Minty does, with Beta (2026-12-10). */
  readerStatus?: ReaderStatus | null;
  children?: ReactNode;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // set by ×: the box comes back on the next render, and the keyboard goes to it
  const focusBox = useRef(false);
  useEffect(() => {
    if (!focusBox.current || !box.current) return;
    focusBox.current = false;
    box.current.focus();
  });
  const [viewing, setViewing] = useState(false);
  const file = picked?.file ?? null;
  // the box is drawn only while there is no receipt (the owner, 2026-12-02)
  const attached = Boolean(file || kept);

  // the picked file, else the saved receipt once its bytes are here
  let shown: { item: AttachmentPreviewItem; size?: number } | null = null;
  if (picked) shown = { item: fileToPreviewItem(picked.file, picked.url), size: picked.file.size };
  else if (kept && saved?.item) shown = { item: saved.item };

  function take(files: File[], how: "picked" | "dropped") {
    if (files.length === 0) return; // the picker was cancelled: the file stays
    const problem = receiptProblem(files, how);
    if (problem) {
      // a refused pick or drop leaves the receipt in place
      toast(problem, "error");
      return;
    }
    onFile(files[0]);
  }

  // the row's file: the picked one, else Edit Expense's saved one
  const rowName = file?.name ?? kept;
  function remove() {
    // the box comes back only when no receipt is left (a picked file's × brings the saved one back)
    focusBox.current = !(file && kept);
    if (file) onFile(null);
    else onRemoveKept?.();
  }

  const picker = (
    <input
      ref={input}
      type="file"
      className="hidden"
      accept={RECEIPT_ACCEPT}
      data-testid="expense_files"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        take(Array.from(e.target.files ?? []), "picked");
        e.target.value = "";
      }}
    />
  );

  return (
    <div className="mb-6">
      <div className="mb-2">
        <span id="receipt_label" className="block text-sm font-medium text-flask-gray-700">
          Receipt/Document <Star />
        </span>
      </div>
      {busy ? (
        // Minty scanning in the preview's place while it reads (the user, 2026-12-07)
        <div className="mb-3 min-w-0">{busy}</div>
      ) : shown ? (
        <div className="mb-3 min-w-0">
          <FilePreviewPane
            item={shown.item}
            size={shown.size}
            onViewFull={() => setViewing(true)}
          />
        </div>
      ) : kept && !file ? (
        <div className="mb-3 flex min-h-[156px] items-center justify-center rounded-flask-md border-2 border-dashed border-flask-gray-300 bg-flask-gray-50 px-4 text-center text-sm text-flask-gray-500">
          {saved?.failed ? "This receipt can't be shown here." : "Loading preview…"}
        </div>
      ) : null}
      {/* the attachment field is hidden while Minty scans (the user, 2026-12-07) */}
      {rowName && !busy ? (
        <ReceiptRow name={rowName} onRemove={file || onRemoveKept ? remove : undefined} />
      ) : null}
      {busy || attached ? (
        // scanning, or a receipt is attached: no box; the picker stays in the page (the reader
        // and the tests reach it by its id), and nothing opens it while Minty scans
        picker
      ) : (
        <UploadBox
          boxRef={box}
          title="Upload a receipt"
          mintyText={
            readerStatus !== undefined && canReadNow(readerStatus) ? RECEIPT_MINTY_TEXT : null
          }
          formats={RECEIPT_FORMATS}
          invalid={invalid}
          labelledBy="receipt_label"
          hintId="receipt_hint"
          describedBy={invalid ? "receipt_hint expense_file_missing" : "receipt_hint"}
          onOpen={() => input.current?.click()}
          onDrop={(files) => take(files, "dropped")}
        >
          {picker}
        </UploadBox>
      )}
      {invalid ? <FieldMessage id="expense_file_missing">{RECEIPT_MISSING}</FieldMessage> : null}
      {children}
      {/* on the live object URL: replacing the file revokes it and unmounts this in one commit */}
      {viewing && shown ? (
        <AttachmentFullScreenViewer item={shown.item} onClose={() => setViewing(false)} />
      ) : null}
    </div>
  );
}
