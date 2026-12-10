// The receipt reader inside Add New Expense (components/report/AddExpenseCard.tsx +
// ReceiptReader.tsx), with the Petty Cash API stubbed: a picked receipt is read, suggestions fill
// only empty fields, and nothing is sent until Add. The rules themselves: lib/__tests__/expenseAi.test.ts.

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (original) => ({
  ...(await original<typeof import("@/lib/apiClient")>()),
  pettyCashFetch: vi.fn(),
  pettyCashBlob: vi.fn(),
}));
// pdf.js needs a canvas, which jsdom has not got: the page renderer is named instead
vi.mock("@minty/shared/pdfPreview", () => ({
  PdfJsCanvasPreview: ({ title, src }: { title?: string; src?: string }) => (
    <div data-pdf={src}>{`pdf: ${title}`}</div>
  ),
}));
// jsdom can't decode a photo: the free photo check is stood in for (the user, 2026-11-24)
vi.mock("@minty/shared/reader", async (original) => ({
  ...(await original<typeof import("@minty/shared/reader")>()),
  photoQuality: vi.fn(),
}));

import { ToastProvider } from "@/components/flask/Toasts";
import { AddExpenseCard, type AddExpenseProps } from "@/components/report/AddExpenseCard";
import { ApiError, pettyCashBlob, pettyCashFetch } from "@/lib/apiClient";
import { photoQuality } from "@minty/shared/reader";
import { resetReaderLatch } from "@/lib/expenseAi";
import { RECEIPT_ACCEPT } from "@/lib/expenses";

const fetchMock = vi.mocked(pettyCashFetch);

const SUPPLIERS = [
  { id: "s-well", name: "Wellcome" },
  { id: "s-park", name: "ParknShop" },
];
const ACCOUNTS = [
  { id: "a-429", code: "429", name: "General Expenses" },
  { id: "a-461", code: "461", name: "Printing & Stationery" },
];

const SUGGESTIONS = {
  amount: { value: "48.80", confidence: 0.97, band: "high", applied: true },
  description: { value: "Copy paper", confidence: 0.9, band: "high", applied: true },
  supplier: {
    value: "Wellcome",
    confidence: 0.93,
    band: "high",
    applied: true,
    contact_id: "s-well",
  },
  account: {
    value: "461 Printing & Stationery",
    confidence: 0.7,
    band: "medium",
    applied: true,
    account_id: "a-461",
    code: "461",
    name: "Printing & Stationery",
  },
};

type Answer = unknown | (() => Promise<unknown>);

/** The API: the extract route answers `extract` (each call the next one), and Add answers a line. */
function api(...extract: Answer[]) {
  const reads: FormData[] = [];
  const adds: FormData[] = [];
  const suppliers: unknown[] = [];
  const edits: { path: string; form: FormData; method?: string }[] = [];
  fetchMock.mockImplementation(async (path, init) => {
    if (path === "/reports/expenses/extract") {
      reads.push(init?.form as FormData);
      const next = extract.length > 1 ? extract.shift() : extract[0];
      return typeof next === "function" ? (next as () => Promise<unknown>)() : next;
    }
    if (path === "/reports/expenses/lines") {
      adds.push(init?.form as FormData);
      // a reader's new supplier comes back on the line (the user, 2026-11-23)
      const made = (init?.form as FormData).has("new_supplier_token")
        ? { supplier: { id: "s-kwok", name: "Kwok Transport" } }
        : {};
      return { line: { id: "new", ...made }, total: 48.8 };
    }
    if (path.startsWith("/expense-lines/")) {
      edits.push({ path, form: init?.form as FormData, method: init?.method });
      const made = (init?.form as FormData).has("new_supplier_token")
        ? { supplier: { id: "s-kwok", name: "Kwok Transport" } }
        : {};
      return { line: { id: "l1", ...made }, total: 99.9 };
    }
    if (path === "/suppliers") {
      suppliers.push(init?.json);
      return { id: "s-new", name: "x" };
    }
    throw new Error(`unexpected ${path}`);
  });
  return { reads, adds, suppliers, edits };
}

/** The company's AI reads (owner, 2026-11-18): one allowance with Payment Request. */
const OPEN = {
  enabled: true,
  reads_used: null,
  reads_limit: null,
  reads_left: null,
  percent_left: 80,
  blocked: false,
  resumes_at: null,
};

function show(over: Partial<AddExpenseProps> = {}) {
  const props: AddExpenseProps = {
    day: "2026-10-13",
    code: "HKD",
    suppliers: SUPPLIERS,
    accounts: ACCOUNTS,
    canCreateSupplier: true,
    reader: OPEN,
    onReaderStatus: vi.fn(),
    onSupplierCreated: vi.fn(),
    onAdded: vi.fn(),
    onSaved: vi.fn(),
    onCancel: vi.fn(),
    setBusy: vi.fn(),
    onNoDraft: vi.fn(),
    ...over,
  };
  render(
    <ToastProvider>
      <AddExpenseCard {...props} />
    </ToastProvider>,
  );
  return props;
}

const png = (name = "taxi.png") => new File(["png"], name, { type: "image/png" });
const attach = (file: File) => userEvent.upload(screen.getByTestId("expense_files"), file);
/** Picks a receipt, which reads it at once (the user, 2026-11-26: no "Read receipt" button). */
const attachAndRead = attach;
const amount = () => screen.getByRole("textbox", { name: /Expense Amount/ });
const description = () => screen.getByRole("textbox", { name: "Description" });
// Add is refused while an amber suggestion is not confirmed (the user, 2026-12-07): confirm them all
const confirmAll = async () => {
  for (const button of screen.queryAllByRole("button", { name: /^Confirm the / }))
    await userEvent.click(button);
};
// the drop box shows only while there is no receipt (the owner, 2026-12-02)
const dropBox = () => screen.queryByRole("button", { name: /Receipt\/Document/ });
const supplier = () => screen.getByRole("combobox", { name: /Suppliers/ });
const account = () => screen.getByRole("combobox", { name: /Account Code/ });

beforeAll(() => {
  // jsdom has neither; the card scrolls itself into view and previews the picked file
  Element.prototype.scrollIntoView ??= () => undefined;
  URL.createObjectURL ??= () => "blob:receipt";
  URL.revokeObjectURL ??= () => undefined;
});
beforeEach(() => {
  resetReaderLatch();
  vi.mocked(photoQuality).mockResolvedValue(null); // a sharp photo, unless a test says otherwise
  // Edit Expense reads the saved receipt for its preview
  vi.mocked(pettyCashBlob).mockResolvedValue(new Blob(["png"], { type: "image/png" }));
});
afterEach(() => resetReaderLatch());

/** The reader switched off (the API without EXPENSE_AI_ENABLED). */
const READER_OFF_ANSWER = { suggestions: null, reason: "disabled" };

// A started read that fails says why (the user, 2026-11-26; before, one quiet line for every case).
const FAILED = "Minty couldn't read this receipt. Please try again or fill in the details.";
const NO_TRIES_LEFT = "Minty couldn't read this receipt. Please fill in the details.";
const tryAgain = () => screen.queryByRole("button", { name: "Try again" });

describe("the company's AI allowance", () => {
  it("says nothing about how much is left while there is room (the user, 2026-11-26)", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attach(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(screen.queryByText(/allowance/)).toBeNull();
  });

  it("used up: the receipt is still taken, nothing is read, and the reason shows", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show({ reader: { ...OPEN, percent_left: 0, blocked: true } });
    await attach(png());
    expect(screen.getByRole("button", { name: "Replace taxi.png" })).toBeInTheDocument();
    expect(dropBox()).toBeNull();
    expect(
      screen.getByText("Your entity has used its AI allowance. Fill in the details yourself."),
    ).toBeInTheDocument();
    expect(calls.reads).toHaveLength(0);
    expect(document.querySelector("video")).toBeNull();
  });

  it("hands each read's new allowance to the page, and a used-up answer is not a failure", async () => {
    const after = { ...OPEN, percent_left: 0, blocked: true };
    api({ suggestions: null, reason: "limit_reached", reader: after });
    const props = show();
    await attachAndRead(png());
    await waitFor(() => expect(props.onReaderStatus).toHaveBeenCalledWith(after));
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

// The owner, 2026-12-02: a small Confirm on every amber suggestion line. Add while any is not
// confirmed was a warning with "Add anyway"; since the user, 2026-12-07, it is refused (one OK).
describe("confirming the reader's suggestions", () => {
  const WARNING = "Confirm the suggestions";
  const confirmButtons = () => screen.queryAllByRole("button", { name: /^Confirm the / });
  // an inferred description: it and its account are amber, amount and supplier teal
  const UNSURE = {
    ...SUGGESTIONS,
    description: { ...SUGGESTIONS.description, band: "medium", inferred: true },
  };
  const readAll = async (suggestions: unknown = UNSURE) => {
    const calls = api({ suggestions, reason: null });
    const props = show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    return { calls, props };
  };

  it("puts Confirm on the amber lines only; it keeps the value and takes the line away", async () => {
    await readAll();
    // the owner, 2026-12-02: only where the read is unsure - never on a teal line
    expect(confirmButtons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Confirm the description",
      "Confirm the account",
    ]);
    expect(screen.getAllByText("AI suggested. Please check.").length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole("button", { name: "Confirm the description" }));

    expect(description()).toHaveValue("Copy paper");
    expect(screen.queryByRole("button", { name: "Confirm the description" })).toBeNull();
    expect(description()).not.toHaveAccessibleDescription(/Please check/);
    expect(description()).toHaveFocus(); // the button is gone: the keyboard goes to its field
    expect(confirmButtons()).toHaveLength(1);
  });

  it("draws Confirm inside the box: the description's at its edge, the account's left of its arrow (the user, 2026-12-10)", async () => {
    await readAll();
    const inside = screen.getByRole("button", { name: "Confirm the description" });
    // in the input's own wrapper, at its right edge; the input leaves room for it
    expect(inside.parentElement).toContainElement(description());
    expect(inside).toHaveClass("absolute", "right-3");
    expect(description()).toHaveClass("pr-24");
    // the line under it keeps Clear only
    const line = document.getElementById("expense_description_suggested")!.parentElement!
      .parentElement!.parentElement!;
    expect(within(line).queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(within(line).getByRole("button", { name: /^Clear/ })).toBeInTheDocument();
    // the account's too, in its box before the arrow; its line keeps Clear only
    const accountConfirm = screen.getByRole("button", { name: "Confirm the account" });
    expect(accountConfirm).toHaveClass("absolute");
    expect(accountConfirm.closest(".relative")).toContainElement(account());
    expect(account()).toHaveClass("pr-28");
    const accountLine = document.getElementById("expense_account_code_suggested")!.parentElement!
      .parentElement!.parentElement!;
    expect(within(accountLine).queryByRole("button", { name: /^Confirm/ })).toBeNull();
    await userEvent.click(accountConfirm);
    // the keyboard goes back to the box, quietly: the list stays closed
    expect(account()).toHaveFocus();
    expect(account()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(account()).toHaveValue("Printing & Stationery");
    expect(account()).not.toHaveClass("ring-status-warning-ink");
    expect(screen.queryByRole("button", { name: "Confirm the account" })).toBeNull();
    expect(account()).not.toHaveClass("pr-28");
  });

  it("Add with an amber suggestion not confirmed is refused; Go back sends nothing and goes to it", async () => {
    const { calls } = await readAll();
    await userEvent.click(screen.getByRole("button", { name: "Confirm the description" }));

    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    const dialog = await screen.findByRole("dialog", { name: new RegExp(WARNING) });
    expect(dialog).toHaveTextContent(
      "Minty filled the account from the receipt and it isn't confirmed yet. Confirm, change or clear it before you add the expense.",
    );
    expect(calls.adds).toEqual([]);
    // no way through: Go back and Confirm all (the user, 2026-12-09), no "Add anyway", no OK
    expect(within(dialog).queryByRole("button", { name: /anyway/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "OK" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("dialog", { name: new RegExp(WARNING) })).toBeNull();
    expect(account()).toHaveFocus();
    expect(calls.adds).toEqual([]);
  });

  it("Confirm all confirms every amber suggestion and adds nothing; the next Add adds once", async () => {
    const { calls, props } = await readAll();
    expect(confirmButtons()).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    const dialog = await screen.findByRole("dialog", { name: new RegExp(WARNING) });
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm all" }));

    expect(screen.queryByRole("dialog", { name: new RegExp(WARNING) })).toBeNull();
    expect(confirmButtons()).toHaveLength(0);
    expect(description()).toHaveValue("Copy paper");
    expect(description()).not.toHaveAccessibleDescription(/Please check/);
    expect(calls.adds).toEqual([]); // the person presses Add themselves

    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: new RegExp(WARNING) })).toBeNull();
    expect(calls.adds).toHaveLength(1);
    expect(calls.adds[0].get("description")).toBe("Copy paper");
  });

  it("Add is refused every time until each amber suggestion is confirmed, then adds once", async () => {
    const { calls, props } = await readAll();
    for (let i = 0; i < 2; i += 1) {
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      const dialog = await screen.findByRole("dialog", { name: new RegExp(WARNING) });
      expect(dialog).toHaveTextContent("Minty filled the description and account from the receipt");
      await userEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
      expect(description()).toHaveFocus(); // the first one still to confirm
    }
    expect(calls.adds).toEqual([]);

    await confirmAll();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(calls.adds).toHaveLength(1);
    expect(calls.adds[0].get("amount")).toBe("48.8");
  });

  it("changing an amber suggestion lets Add through as confirming does", async () => {
    const { calls, props } = await readAll();
    await userEvent.clear(description());
    await userEvent.type(description(), "Printer paper");
    await userEvent.click(screen.getByRole("button", { name: "Confirm the account" }));

    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(calls.adds[0].get("description")).toBe("Printer paper");
  });

  it("asks nothing once every amber suggestion is confirmed", async () => {
    const { calls, props } = await readAll();
    for (const button of confirmButtons()) await userEvent.click(button);
    expect(confirmButtons()).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: new RegExp(WARNING) })).toBeNull();
    expect(calls.adds).toHaveLength(1);
  });

  it("a read that is sure of everything (all teal) has no Confirm and asks nothing", async () => {
    const { calls, props } = await readAll(SUGGESTIONS);
    expect(confirmButtons()).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(calls.adds).toHaveLength(1);
  });

  it("asks nothing when nothing was read", async () => {
    const calls = api(READER_OFF_ANSWER);
    const props = show({ reader: { enabled: false } });
    await attach(png());
    await userEvent.type(amount(), "12");
    await userEvent.click(supplier());
    await userEvent.click(screen.getByRole("option", { name: "Wellcome" }));
    await userEvent.click(account());
    await userEvent.click(screen.getByRole("option", { name: /General Expenses/ }));

    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(calls.adds).toHaveLength(1);
  });
});

// The user, 2026-12-07: two ways into a read - attach in the box (read at once), or press
// "Read with Minty", which opens the same file picker.
describe("Read with Minty", () => {
  const readButton = () => screen.queryByRole("button", { name: "Read with Minty" });
  const picker = () => screen.getByTestId("expense_files") as HTMLInputElement;

  it("sits on the receipt's title line and opens the file picker", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    const opened = vi.spyOn(picker(), "click");
    const button = readButton();
    expect(button).not.toBeNull();
    expect(button).toHaveAttribute("type", "button");
    await userEvent.click(button!);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("a receipt picked through it is attached and read once", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await userEvent.click(readButton()!);
    await attach(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(calls.reads).toHaveLength(1);
  });

  it("with a receipt attached it still asks for a file: the new one replaces it and is read", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attach(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    const opened = vi.spyOn(picker(), "click");
    await userEvent.click(readButton()!);
    expect(opened).toHaveBeenCalledTimes(1);
    await attach(png("lunch.png"));
    expect(screen.getByRole("button", { name: "Replace lunch.png" })).toBeInTheDocument();
    await waitFor(() => expect(calls.reads).toHaveLength(2));
  });

  it("is not there with the reader switched off", () => {
    api(READER_OFF_ANSWER);
    show({ reader: { enabled: false } });
    expect(readButton()).toBeNull();
  });

  it("is disabled once the allowance is used up, with the reason beside it", () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show({ reader: { ...OPEN, percent_left: 0, blocked: true } });
    expect(readButton()).toBeDisabled();
    expect(readButton()).toHaveAccessibleDescription(/used its AI allowance/);
  });

  it("is disabled while a receipt is being read", async () => {
    let answer: (v: unknown) => void = () => undefined;
    api(() => new Promise((resolve) => (answer = resolve)));
    show();
    await attach(png());
    await waitFor(() => expect(readButton()).toBeDisabled());
    answer({ suggestions: SUGGESTIONS, reason: null });
    await waitFor(() => expect(readButton()).toBeEnabled());
  });
});

describe("the receipt reader in Add New Expense", () => {
  // The user, 2026-11-26: a receipt is read as soon as it is attached - no "Read receipt" button.
  it("attaching a receipt reads it once, with no button to press", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attach(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(calls.reads).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Read receipt/ })).toBeNull();
  });

  it("the same receipt is not read again; a new one is", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attach(png("one.png"));
    await waitFor(() => expect(calls.reads).toHaveLength(1));
    await userEvent.type(description(), " more"); // the person works on: nothing reads again
    expect(calls.reads).toHaveLength(1);
    await attach(png("two.png"));
    await waitFor(() => expect(calls.reads).toHaveLength(2));
  });

  it("the reader switched off on the API reads nothing", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show({ reader: { enabled: false } });
    await attach(png());
    expect(screen.getByRole("button", { name: "Replace taxi.png" })).toBeInTheDocument();
    expect(dropBox()).toBeNull();
    expect(calls.reads).toHaveLength(0);
  });

  it("a failed read offers Try again in its message, and a try that reads fills the fields", async () => {
    const calls = api(
      { suggestions: null, reason: "timeout" },
      { suggestions: SUGGESTIONS, reason: null },
    );
    show();
    await attachAndRead(png());
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    // the message carries the tries: no second Read receipt beside it
    expect(screen.queryByRole("button", { name: "Read receipt" })).toBeNull();
    await userEvent.click(tryAgain()!);
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(calls.reads).toHaveLength(2);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("allows two tries, then only Fill in manually (the user, 2026-11-26)", async () => {
    const calls = api({ suggestions: null, reason: "provider_error" });
    show();
    await attachAndRead(png());
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    await userEvent.click(tryAgain()!);
    await waitFor(() => expect(calls.reads).toHaveLength(2));
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText(NO_TRIES_LEFT)).toBeInTheDocument();
    expect(calls.reads).toHaveLength(3);
    expect(tryAgain()).toBeNull();
    expect(screen.queryByRole("button", { name: "Read receipt" })).toBeNull();
    // Fill in manually puts the message away and takes the person to the first field
    await userEvent.click(screen.getByRole("button", { name: "Fill in manually" }));
    expect(screen.queryByText(NO_TRIES_LEFT)).toBeNull();
    expect(amount()).toHaveFocus();
  });

  it.each([
    [{ reason: "rate_limited" }, "Minty is busy. Please try again in a minute.", true],
    [{ reason: "file_too_large", max_file_mb: 10 }, "This file is too large (max 10 MB).", false],
    [{ reason: "no_context" }, "Minty isn't available for this entity yet.", false],
  ])("says why by reason: %o", async (answer, text, retryable) => {
    api({ suggestions: null, ...answer });
    show();
    await attachAndRead(png());
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(tryAgain() !== null).toBe(retryable);
    expect(screen.getByRole("button", { name: "Fill in manually" })).toBeInTheDocument();
  });

  it("fills the empty fields, rings and marks them, and says so once", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(calls.reads).toHaveLength(1);
    expect((calls.reads[0].get("receipt") as File).name).toBe("taxi.png");

    expect(description()).toHaveValue("Copy paper");
    expect(supplier()).toHaveValue("Wellcome");
    expect(account()).toHaveValue("Printing & Stationery");
    expect(amount()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(account()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(amount()).toHaveClass("ring-border-selected");
    expect(
      screen.getByText(
        "Suggestions from the receipt filled 4 fields: amount, description, supplier, account. Please check them before adding.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the reading cat while it reads, and the card stays usable", async () => {
    // the user, 2026-11-26: the large cat in a person's first day of reading (none yet here)
    let answer: (value: unknown) => void = () => undefined;
    api(() => new Promise((resolve) => (answer = resolve)));
    show();
    await attachAndRead(png());
    expect(await screen.findByText("Minty is reading your receipt…")).toBeInTheDocument();
    expect(document.querySelector("video")).not.toBeNull();
    // the user, 2026-12-07: Minty scans in the preview's place, and the attachment field is hidden
    expect(screen.queryByTestId("file-preview-scroll")).toBeNull();
    expect(screen.queryByRole("button", { name: "Replace taxi.png" })).toBeNull();
    expect(dropBox()).toBeNull();
    expect(screen.getByRole("button", { name: "Read with Minty" })).toBeDisabled();
    await userEvent.type(description(), "Taxi");
    answer({ suggestions: SUGGESTIONS, reason: null });
    await waitFor(() => expect(screen.queryByText("Minty is reading your receipt…")).toBeNull());
    expect(document.querySelector("video")).toBeNull(); // gone when the read ends
    expect(screen.getByTestId("file-preview-scroll")).toBeInTheDocument(); // the preview is back
    // no box after it either: a receipt is attached (the owner, 2026-12-02)
    expect(dropBox()).toBeNull();
    expect(screen.getByRole("button", { name: "Replace taxi.png" })).toBeInTheDocument();
    // typed while it read: never overwritten
    expect(description()).toHaveValue("Taxi");
    expect(amount()).toHaveValue("48.80");
  });

  it("says only Reading… a day after the person's first read, the cat the same", async () => {
    api(() => new Promise(() => undefined));
    const longAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
    show({ reader: { ...OPEN, first_read_at: longAgo } });
    await attachAndRead(png());
    expect(await screen.findByText("Reading…")).toBeInTheDocument();
    expect(screen.queryByText("Minty is reading your receipt…")).toBeNull();
    // the same cat, in the preview's place (the user, 2026-12-07)
    expect(dropBox()).toBeNull();
    expect(screen.queryByTestId("file-preview-scroll")).toBeNull();
  });

  it("an error takes the cat away and says why", async () => {
    api({ suggestions: null, reason: "timeout" });
    show();
    await attachAndRead(png());
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
  });

  it("Clear empties a suggested field; typing in one makes it the person's", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    const clears = screen.getAllByRole("button", {
      name: "Clear the suggested value for this field",
    });
    expect(clears).toHaveLength(4);
    await userEvent.click(clears[0]);
    expect(amount()).toHaveValue("");
    expect(amount()).toHaveFocus();
    expect(amount()).not.toHaveClass("ring-border-selected");

    await userEvent.type(description(), "!");
    expect(description()).toHaveValue("Copy paper!");
    expect(description()).not.toHaveAccessibleDescription(/suggested/);
    expect(
      screen.getAllByRole("button", { name: "Clear the suggested value for this field" }),
    ).toHaveLength(2);
  });

  it("leaves a typed amount alone and offers the receipt's reading on a button", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    await userEvent.type(amount(), "45");
    await attachAndRead(png());
    expect(
      await screen.findByText(/^The receipt reads HKD.48\.80, not HKD.45\.00\.$/),
    ).toBeVisible();
    expect(amount()).toHaveValue("45.00");
    await userEvent.click(screen.getByRole("button", { name: "Use the value from the receipt" }));
    expect(amount()).toHaveValue("48.80");
    expect(amount()).toHaveAccessibleDescription("AI suggested. Please check.");
  });

  it("another receipt takes the old one's suggestions with it", async () => {
    const calls = api(
      { suggestions: SUGGESTIONS, reason: null },
      {
        suggestions: { amount: { value: "12", confidence: 0.9, band: "high", applied: true } },
        reason: null,
      },
    );
    show();
    await attachAndRead(png("one.png"));
    await waitFor(() => expect(supplier()).toHaveValue("Wellcome"));
    await attachAndRead(png("two.png"));
    await waitFor(() => expect(amount()).toHaveValue("12.00"));
    expect(calls.reads).toHaveLength(2);
    expect(supplier()).toHaveValue("");
    expect(description()).toHaveValue("");
  });

  it("says the phrase alone even when the receipt prints another name (the user, 2026-12-10)", async () => {
    const pick = (read_name: string) => ({
      suggestions: { supplier: { ...SUGGESTIONS.supplier, read_name } },
      reason: null,
    });
    api(pick("惠康 Wellcome Central"), pick("WELLCOME"));
    show();
    await attachAndRead(png("one.png"));
    await waitFor(() => expect(supplier()).toHaveValue("Wellcome"));
    expect(supplier()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(screen.queryByText(/The receipt reads/)).toBeNull();
    await attachAndRead(png("two.png"));
    await waitFor(() =>
      expect(supplier()).toHaveAccessibleDescription("AI suggested. Please check."),
    );
    // another supplier picked: the suggestion and its line go
    await userEvent.click(supplier());
    await userEvent.click(await screen.findByRole("option", { name: "ParknShop" }));
    expect(supplier()).not.toHaveAccessibleDescription(/AI suggested/);
  });

  it("fills an unknown supplier straight into the box - no Add button - and creates nothing itself", async () => {
    const calls = api({
      suggestions: {
        supplier: {
          value: "",
          confidence: 0,
          band: "low",
          applied: false,
          contact_id: "",
          detected_name: "Kwok Transport",
        },
      },
      reason: null,
    });
    show();
    await attachAndRead(png());
    // owner, 2026-11-23: the name goes straight into the Suppliers box, marked as a suggestion
    await waitFor(() => expect(supplier()).toHaveValue("Kwok Transport"));
    // the user, 2026-12-10: a supplier not on the list is teal like any suggestion - it is created on Add
    expect(supplier()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(supplier()).toHaveClass("ring-border-selected");
    expect(supplier()).not.toHaveClass("ring-status-warning-ink");
    expect(screen.queryByRole("button", { name: /as a new supplier/ })).toBeNull();
    expect(screen.queryByText(/which is not in your supplier list/)).toBeNull();
    // a click on the box offers to add that name; the person's press opens New Contact
    await userEvent.click(supplier());
    await userEvent.click(await screen.findByText("+ Add 'Kwok Transport' as a new contact"));
    expect(screen.getByRole("textbox", { name: /New Contact/ })).toHaveValue("Kwok Transport");
    expect(calls.suppliers).toEqual([]); // nothing is created until the person adds it
  });

  it("with the API's token, Add sends it instead of a supplier and the page learns the new contact", async () => {
    const calls = api({
      suggestions: {
        ...SUGGESTIONS,
        supplier: {
          value: "",
          confidence: 0,
          band: "medium",
          applied: false,
          contact_id: "",
          detected_name: "Kwok Transport",
          new_supplier_token: "signed",
        },
      },
      reason: null,
    });
    const props = show({ canCreateSupplier: false });
    await attachAndRead(png());
    await waitFor(() => expect(supplier()).toHaveValue("Kwok Transport"));
    expect(supplier()).toHaveAccessibleDescription("AI suggested. Please check.");
    // a new supplier is teal, not amber: nothing to confirm, Add goes straight through
    expect(screen.queryByRole("button", { name: "Confirm the supplier" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    const sent = calls.adds[0];
    expect(sent.get("new_supplier_token")).toBe("signed");
    expect(sent.has("supplier_id")).toBe(false);
    expect(props.onSupplierCreated).toHaveBeenCalledWith({ id: "s-kwok", name: "Kwok Transport" });
    expect(calls.suppliers).toEqual([]);
  });

  it("typing over the read supplier drops it: Add then asks for a supplier from the list", async () => {
    const calls = api({
      suggestions: {
        ...SUGGESTIONS,
        supplier: {
          value: "",
          confidence: 0,
          band: "medium",
          applied: false,
          contact_id: "",
          detected_name: "Kwok Transport",
          new_supplier_token: "signed",
        },
      },
      reason: null,
    });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(supplier()).toHaveValue("Kwok Transport"));
    await userEvent.type(supplier(), "x");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(supplier()).toHaveAttribute("aria-invalid", "true");
    expect(calls.adds).toHaveLength(0);
  });

  it("switched off ('disabled'), it says it isn't available and is not asked again this session", async () => {
    // the user, 2026-11-26: it used to say nothing
    const calls = api({ suggestions: null, reason: "disabled" });
    show();
    await attachAndRead(png("one.png"));
    expect(
      await screen.findByText("Minty isn't available for this entity yet."),
    ).toBeInTheDocument();
    expect(tryAgain()).toBeNull();
    await attach(png("two.png"));
    expect(screen.queryByRole("button", { name: "Read receipt" })).toBeNull();
    expect(calls.reads).toHaveLength(1);
    expect(screen.queryByText("Minty is reading your receipt…")).toBeNull();
    expect(amount()).toHaveValue("");
    expect(sessionStorage.getItem("minty.pc.receipt-reader")).toBe("off");
  });

  it("a failed read says why in a polite status, and nothing else changes", async () => {
    const calls = api(() => Promise.reject(new Error("500")));
    show();
    await attachAndRead(png());
    await waitFor(() => expect(calls.reads).toHaveLength(1));
    expect((await screen.findByText(FAILED)).closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByText("Minty is reading your receipt…")).toBeNull();
    expect(document.querySelector("[data-toast-type]")).toBeNull();
    expect(amount()).toHaveValue("");
  });

  it("a failure reason shows the line; another receipt takes it away", async () => {
    const calls = api(
      { suggestions: null, reason: "timeout" },
      { suggestions: SUGGESTIONS, reason: null },
    );
    show();
    await attachAndRead(png("one.png"));
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    await attachAndRead(png("two.png"));
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(calls.reads).toHaveLength(2);
  });

  it("a low-band reading offered as a note is not a failure", async () => {
    api({
      suggestions: { amount: { value: "12.00", confidence: 0.3, band: "low", applied: false } },
      reason: "no_usable_field",
    });
    show();
    await attachAndRead(png());
    expect(await screen.findByText("The receipt might read HKD 12.00.")).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("nothing at all to show is the quiet line", async () => {
    api({
      suggestions: { amount: { value: "", confidence: 0.1, band: "low", applied: false } },
      reason: "no_usable_field",
    });
    show();
    await attachAndRead(png());
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
  });

  it("Add sends the suggested values with the original receipt", async () => {
    const calls = api({ suggestions: SUGGESTIONS, reason: null });
    const props = show();
    const original = png();
    await attachAndRead(original);
    await waitFor(() => expect(account()).toHaveValue("Printing & Stationery"));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    const sent = calls.adds[0];
    expect(sent.get("amount")).toBe("48.8");
    expect(sent.get("description")).toBe("Copy paper");
    expect(sent.get("supplier_id")).toBe("s-well");
    expect(sent.get("account_id")).toBe("a-461");
    expect((sent.get("receipt") as File).name).toBe("taxi.png");
    expect(await (sent.get("receipt") as File).text()).toBe(await original.text());
  });

  it("a refused Add's red border goes once the reader fills the field", async () => {
    let answer: (value: unknown) => void = () => undefined;
    api(() => new Promise((resolve) => (answer = resolve)));
    show();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(amount()).toHaveAttribute("aria-invalid", "true");
    await attachAndRead(png());
    answer({ suggestions: SUGGESTIONS, reason: null });
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(amount()).not.toHaveAttribute("aria-invalid");
    expect(within(supplier().parentElement!).queryByText("*")).toBeNull();
  });
});

// Owner, 2026-11-19: once a read has filled a field, the caution sits under the fields until the
// line is saved. One sentence since 2026-11-23 (owner).
const CAUTION = "AI suggestions may be inaccurate.";

describe("the caution under AI-filled fields", () => {
  it("shows under the fields once a read fills them, read with Add, and stays while the person edits", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    expect(screen.queryByText(CAUTION)).toBeNull(); // nothing read yet
    await attach(png()); // attaching reads it (the user, 2026-11-26)
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    const caution = screen.getByText(CAUTION);
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toHaveAccessibleDescription(CAUTION);
    // under the last field, above the buttons
    expect(
      account().compareDocumentPosition(caution) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(caution.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.clear(description());
    await userEvent.type(description(), "Paper");
    expect(screen.getByText(CAUTION)).toBeInTheDocument();
  });

  it("a read that filled nothing shows no caution", async () => {
    api({ suggestions: null, reason: "timeout" });
    show();
    await attachAndRead(png());
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(CAUTION)).toBeNull();
    expect(screen.getByRole("button", { name: "Add" })).not.toHaveAccessibleDescription(CAUTION);
  });

  it("another receipt takes it away with the old suggestions", async () => {
    api({ suggestions: SUGGESTIONS, reason: null }, { suggestions: null, reason: "timeout" });
    show();
    await attachAndRead(png("one.png"));
    expect(await screen.findByText(CAUTION)).toBeInTheDocument();
    await attach(png("two.png"));
    expect(screen.queryByText(CAUTION)).toBeNull();
  });
});

describe("the supplier picker tells the person they can type to add (owner, 2026-11-12)", () => {
  const NOTE = "Type a contact name to add a new contact";

  it("shows the note as soon as the list opens; typing a new name brings the add row instead", async () => {
    api();
    show();
    await userEvent.click(supplier());
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    await userEvent.type(supplier(), "Kee Wah");
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "+ Add 'Kee Wah' as a new contact" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No contact found")).toBeInTheDocument();
  });

  it("opens with the note even before the company has any supplier", async () => {
    api();
    show({ suppliers: [] });
    await userEvent.click(supplier());
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("someone who may not add a supplier sees no note", async () => {
    api();
    show({ canCreateSupplier: false });
    await userEvent.click(supplier());
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});

describe("Edit Expense (the add card on a saved draft line)", () => {
  const LINE = {
    id: "l1",
    item: "General Expenses",
    amount: 1200.5,
    description: "Milk",
    supplier: SUPPLIERS[0],
    account: ACCOUNTS[0],
    receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
  };
  const form = (fd: FormData) =>
    Object.fromEntries(Array.from(fd.keys()).map((k) => [k, fd.get(k)]));

  it("opens filled in from the line, titled Edit Expense, with the current receipt named", () => {
    api(READER_OFF_ANSWER);
    show({ line: LINE });
    expect(screen.getByRole("heading", { name: "Edit Expense" })).toBeInTheDocument();
    expect(amount()).toHaveValue("1,200.50");
    expect(description()).toHaveValue("Milk");
    expect(supplier()).toHaveValue("Wellcome");
    expect(account()).toHaveValue("General Expenses");
    expect(screen.getByRole("button", { name: "Replace milk.png" })).toBeInTheDocument();
    expect(dropBox()).toBeNull(); // a saved receipt is attached: no box (the owner, 2026-12-02)
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("saves only what changed, with no receipt needed, and hands back the line", async () => {
    const { edits } = api(READER_OFF_ANSWER);
    const props = show({ line: LINE });
    await userEvent.clear(amount());
    await userEvent.type(amount(), "99.90");
    await userEvent.click(supplier());
    await userEvent.click(screen.getByRole("option", { name: "ParknShop" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith({ id: "l1" }, 99.9));
    expect(edits).toHaveLength(1);
    expect(edits[0].path).toBe("/expense-lines/l1");
    expect(edits[0].method).toBe("PATCH");
    expect(form(edits[0].form)).toEqual({ amount: "99.9", supplier_id: "s-park" });
    expect(props.onAdded).not.toHaveBeenCalled();
  });

  it("sends a newly picked receipt to replace the line's", async () => {
    const { edits } = api(READER_OFF_ANSWER);
    const props = show({ line: LINE });
    await attach(png("new.png"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
    const sent = edits[0].form.get("receipt") as File;
    expect(sent.name).toBe("new.png");
    expect(Array.from(edits[0].form.keys())).toEqual(["receipt"]);
  });

  it("closes without sending anything when nothing changed", async () => {
    const { edits } = api(READER_OFF_ANSWER);
    const props = show({ line: LINE });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(props.onCancel).toHaveBeenCalled();
    expect(edits).toHaveLength(0);
  });
});

describe("the duplicate reminder before a line is saved (owner's decisions doc DUP1, 2026-11-19)", () => {
  const SENTENCE =
    "This looks like an expense you already have on this day: the same supplier and amount. Save it anyway?";
  const DUPLICATE = new ApiError(409, SENTENCE, {
    error: SENTENCE,
    duplicates: [{ id: "e2", description: "Copy paper", amount: "1012.50", supplier: "Wellcome" }],
  });
  const LINE = {
    id: "l1",
    item: "General Expenses",
    amount: 1200.5,
    description: "Milk",
    supplier: SUPPLIERS[0],
    account: ACCOUNTS[0],
    receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
  };

  /** Each save (add or edit) answers the next of `answers`; an ApiError is thrown. */
  function saves(...answers: unknown[]) {
    const sent: { path: string; form: FormData }[] = [];
    fetchMock.mockImplementation(async (path, init) => {
      sent.push({ path, form: init?.form as FormData });
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return next;
    });
    return sent;
  }

  async function fillAndAdd() {
    await attach(png());
    await userEvent.type(amount(), "1012.50");
    await userEvent.type(description(), "Paper");
    await userEvent.click(supplier());
    await userEvent.click(screen.getByRole("option", { name: "Wellcome" }));
    await userEvent.click(account());
    await userEvent.click(screen.getByRole("option", { name: /General Expenses/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
  }

  it("asks with the API's sentence and the matching line, and adds nothing yet", async () => {
    saves(DUPLICATE);
    const props = show({ reader: { enabled: false } });
    await fillAndAdd();
    const dialog = await screen.findByRole("dialog", { name: "Save it anyway?" });
    expect(dialog).toHaveTextContent(SENTENCE);
    expect(dialog).toHaveTextContent("Copy paper");
    expect(dialog).toHaveTextContent("Wellcome");
    expect(dialog).toHaveTextContent("HKD 1,012.50");
    expect(props.onAdded).not.toHaveBeenCalled();
  });

  it("Save anyway sends the same line with confirm_duplicate and adds it", async () => {
    const sent = saves(DUPLICATE, { line: { id: "new" }, total: 1012.5 });
    const props = show({ reader: { enabled: false } });
    await fillAndAdd();
    await userEvent.click(await screen.findByRole("button", { name: "Save anyway" }));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalledWith({ id: "new" }, 1012.5));
    expect(sent).toHaveLength(2);
    expect(sent[1].path).toBe("/reports/expenses/lines");
    expect(sent[1].form.get("confirm_duplicate")).toBe("true");
    expect(sent[1].form.get("amount")).toBe("1012.5");
    expect(sent[1].form.get("supplier_id")).toBe("s-well");
    expect((sent[1].form.get("receipt") as File).name).toBe("taxi.png");
    expect(screen.queryByRole("dialog", { name: "Save it anyway?" })).toBeNull();
  });

  it("Go back sends nothing more and keeps everything typed", async () => {
    const sent = saves(DUPLICATE);
    const props = show({ reader: { enabled: false } });
    await fillAndAdd();
    const dialog = await screen.findByRole("dialog", { name: "Save it anyway?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("dialog", { name: "Save it anyway?" })).toBeNull();
    expect(sent).toHaveLength(1);
    expect(amount()).toHaveValue("1,012.50");
    expect(description()).toHaveValue("Paper");
    expect(supplier()).toHaveValue("Wellcome");
    expect(account()).toHaveValue("General Expenses");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    expect(props.onAdded).not.toHaveBeenCalled();
  });

  it("another 409 (no draft for the day) still goes back to Opening, with no question", async () => {
    const NO_DRAFT = "Start the day's report first.";
    saves(new ApiError(409, NO_DRAFT, { error: NO_DRAFT, to: "opening" }));
    const props = show({ reader: { enabled: false } });
    await fillAndAdd();
    await waitFor(() => expect(props.onNoDraft).toHaveBeenCalledWith(NO_DRAFT));
    expect(screen.queryByRole("dialog", { name: "Save it anyway?" })).toBeNull();
  });

  it("Edit Expense's Save asks too, and Save anyway sends the changes with confirm_duplicate", async () => {
    const sent = saves(DUPLICATE, { line: { id: "l1" }, total: 1012.5 });
    const props = show({ line: LINE, reader: { enabled: false } });
    await userEvent.clear(amount());
    await userEvent.type(amount(), "1012.50");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save anyway" }));
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith({ id: "l1" }, 1012.5));
    expect(sent.map((s) => s.path)).toEqual(["/expense-lines/l1", "/expense-lines/l1"]);
    expect(Object.fromEntries(sent[1].form.entries())).toEqual({
      amount: "1012.5",
      confirm_duplicate: "true",
    });
  });
});

// Owner, 2026-11-19: a receipt in another currency comes back converted at Frankfurter's rate.
const EXCHANGE = {
  original_currency: "USD",
  original_amount: "12.34",
  rate: "7.846",
  rate_date: "2026-11-13",
  date_basis: "receipt",
  source: "Frankfurter",
  asked_date: "2026-11-15", // a Sunday's receipt: Friday's rate
};
const CONVERTED = {
  suggestions: {
    ...SUGGESTIONS,
    amount: { value: "96.82", confidence: 0.97, band: "high", applied: true },
    currency: "USD",
    entity_currency: "HKD",
    exchange: EXCHANGE,
  },
  reason: null,
};

describe("a receipt in another currency", () => {
  it("asks with the report's day, fills the converted amount, says how, and Add keeps the six details", async () => {
    const calls = api(CONVERTED);
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("96.82"));
    expect(calls.reads[0].get("transaction_date")).toBe("2026-10-13");
    // owner, 2026-11-23: the original amount and the rate follow the description
    expect(description()).toHaveValue("Copy paper (USD 12.34 @ 1 USD = 7.85 HKD)");
    expect(amount()).toHaveAccessibleDescription(
      "AI suggested. Please check. USD\u00a012.34 converted at 1 USD = 7.85 HKD.",
    );
    // owner, 2026-11-23: the caution stays one sentence, no exchange-rate sentence
    expect(document.getElementById("expense_ai_caution")?.textContent).toBe(CAUTION);

    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(calls.adds).toHaveLength(1));
    const sent = calls.adds[0];
    expect(sent.get("amount")).toBe("96.82");
    expect(
      Object.fromEntries([...sent.entries()].filter(([k]) => /original|exchange/.test(k))),
    ).toEqual({
      original_currency: "USD",
      original_amount: "12.34",
      exchange_rate: "7.846",
      exchange_rate_date: "2026-11-13",
      exchange_rate_basis: "receipt",
      exchange_rate_source: "Frankfurter",
    });
  });

  it("a person's own amount drops the conversion: no rate sentence, nothing sent about it", async () => {
    const calls = api(CONVERTED);
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("96.82"));
    await userEvent.clear(amount());
    await userEvent.type(amount(), "100");
    expect(screen.getByText(CAUTION)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(calls.adds).toHaveLength(1));
    expect(calls.adds[0].get("original_currency")).toBeNull();
  });

  it("no rate: the amount stays empty and one line says to type it in the company's currency", async () => {
    api({
      suggestions: {
        ...SUGGESTIONS,
        amount: { value: "", confidence: 0.97, band: "high", applied: false },
        currency: "TWD",
        entity_currency: "HKD",
        exchange_failed: { currency: "TWD" },
      },
      reason: null,
    });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(description()).toHaveValue("Copy paper"));
    expect(amount()).toHaveValue("");
    expect(
      screen.getByText("I couldn't get an exchange rate for TWD. Enter the amount in HKD."),
    ).toBeInTheDocument();
  });
});

// The only refusal, in the user's words (2026-11-25).
const SEVERAL =
  "This file seems to contain more than one receipt. Please upload one receipt per entry.";
const AMOUNT_EMPTY = "The amount is still empty. Add the amount to continue.";
const SUPPLIER_EMPTY = "The supplier is still empty. Choose a supplier to continue.";
const ACCOUNT_EMPTY = "The account code is still empty. Choose an account code to continue.";

const BLURRY = "This photo looks blurry. Check that it can be read, or take a clearer one.";
const BANK =
  "This looks like a bank payment confirmation, not a receipt. Check that you've attached the receipt or invoice before you save.";

describe("a wrong or poor receipt is warned about, never refused (the user, 2026-11-24)", () => {
  it("a photo that looks blurry says so the moment it is picked (the free check, not the AI)", async () => {
    api();
    vi.mocked(photoQuality).mockResolvedValueOnce("blurry");
    show();
    await attach(png("soft.png"));
    expect(await screen.findByText(BLURRY)).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("another receipt takes the photo's line away", async () => {
    api();
    vi.mocked(photoQuality).mockResolvedValueOnce("blurry").mockResolvedValueOnce(null);
    show();
    await attach(png("soft.png"));
    await screen.findByText(BLURRY);
    await attach(png("sharp.png"));
    await waitFor(() => expect(screen.queryByText(BLURRY)).toBeNull());
  });

  it("a read that finds a bank payment confirmation still fills, and says what it looks like", async () => {
    api({ suggestions: SUGGESTIONS, reason: null, document_warning: "bank_payment_confirmation" });
    show();
    await attachAndRead(png("transfer.png"));
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(screen.getByText(BANK)).toHaveAttribute("role", "status");
  });

  it("a refused read that looks like a bank confirmation says that, not the general line", async () => {
    api({
      suggestions: null,
      reason: "several_documents",
      document_warning: "bank_payment_confirmation",
    });
    show();
    await attachAndRead(png("transfer.png"));
    expect(await screen.findByText(BANK)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("a read with no warning shows none, and another receipt takes a warning away", async () => {
    api(
      { suggestions: SUGGESTIONS, reason: null, document_warning: "other" },
      { suggestions: SUGGESTIONS, reason: null }, // the next receipt, read on attaching
    );
    show();
    await attachAndRead(png("cat.png"));
    expect(
      await screen.findByText(
        "This doesn't look like a receipt or invoice. Check the file before you save.",
      ),
    ).toBeInTheDocument();
    await attach(png("receipt.png"));
    expect(screen.queryByText(/doesn't look like a receipt/)).toBeNull();
  });
});

describe("the outlines after a read (the user, 2026-11-25)", () => {
  const EMPTY_DESCRIPTION = { value: "", confidence: 0, band: "medium", applied: false };

  it("an empty description is outlined red, a warning only: Add saves the line", async () => {
    const calls = api({ suggestions: { ...SUGGESTIONS, description: EMPTY_DESCRIPTION } });
    const props = show();
    await attachAndRead(png("slip.png"));
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(description()).toHaveValue("");
    expect(description()).toHaveClass("ring-action-danger");
    expect(screen.queryByText(FAILED)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalled());
    expect(calls.adds).toHaveLength(1);
  });

  it("typing takes the red away", async () => {
    api({ suggestions: { ...SUGGESTIONS, description: EMPTY_DESCRIPTION } });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(description()).toHaveClass("ring-action-danger"));
    await userEvent.type(description(), "Paper");
    expect(description()).not.toHaveClass("ring-action-danger");
  });

  it("an inferred description and its account are outlined orange, Please check", async () => {
    api({
      suggestions: {
        ...SUGGESTIONS,
        description: { ...SUGGESTIONS.description, band: "medium", inferred: true },
      },
    });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(description()).toHaveValue("Copy paper"));
    expect(description()).toHaveClass("ring-status-warning-ink");
    expect(description()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(account()).toHaveClass("ring-status-warning-ink");
    expect(account()).toHaveAccessibleDescription("AI suggested. Please check.");
    expect(amount()).toHaveClass("ring-border-selected"); // the rest stay teal
  });
});

describe("several receipts in one file", () => {
  it("asks for one at a time in an OK-only question, and fills nothing", async () => {
    api({ suggestions: null, reason: "several_documents" });
    show();
    await attachAndRead(png("two.png"));
    const dialog = await screen.findByRole("dialog", { name: "More than one receipt" });
    expect(dialog).toHaveTextContent(SEVERAL);
    expect(within(dialog).getAllByRole("button")).toHaveLength(1);
    expect(amount()).toHaveValue("");
    expect(screen.queryByText(FAILED)).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("img", { name: "two.png" })).toBeInTheDocument(); // it stays
  });
});

describe("required fields the read left empty", () => {
  it("turn red at once with their sentence, and typing takes it away", async () => {
    api({ suggestions: { amount: SUGGESTIONS.amount, description: SUGGESTIONS.description } });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    expect(screen.getByText(SUPPLIER_EMPTY)).toBeInTheDocument();
    expect(screen.getByText(ACCOUNT_EMPTY)).toBeInTheDocument();
    expect(supplier()).toHaveAttribute("aria-invalid", "true");
    expect(supplier()).toHaveAccessibleDescription(expect.stringContaining(SUPPLIER_EMPTY));
    expect(screen.queryByText(AMOUNT_EMPTY)).toBeNull(); // filled, so not red
    expect(supplier()).not.toHaveFocus(); // focus moves only on a refused Add
    await userEvent.type(supplier(), "Well");
    expect(screen.queryByText(SUPPLIER_EMPTY)).toBeNull();
    expect(screen.getByText(ACCOUNT_EMPTY)).toBeInTheDocument();
  });

  it("a read that fills every required field marks nothing", async () => {
    api({ suggestions: SUGGESTIONS });
    show();
    await attachAndRead(png());
    await waitFor(() => expect(amount()).toHaveValue("48.80"));
    for (const text of [AMOUNT_EMPTY, SUPPLIER_EMPTY, ACCOUNT_EMPTY])
      expect(screen.queryByText(text)).toBeNull();
  });
});

describe("an iPhone HEIC receipt (the user, 2026-11-24)", () => {
  const heic = () => new File(["heic"], "IMG_1.HEIC", { type: "image/heic" });

  it("is offered and taken by the picker, as it is", async () => {
    show();
    expect(screen.getByTestId("expense_files").getAttribute("accept")).toBe(RECEIPT_ACCEPT);

    await attach(heic());

    expect(screen.getByRole("img", { name: "IMG_1.HEIC" })).toBeTruthy();
  });

  it("shows its name and says it can be seen once saved where the browser can't draw it", async () => {
    show();
    await attach(heic());

    fireEvent.error(screen.getByRole("img", { name: "IMG_1.HEIC" }));

    expect(screen.queryByRole("img", { name: "IMG_1.HEIC" })).toBeNull();
    expect(screen.getByRole("button", { name: "Replace IMG_1.HEIC" })).toBeTruthy();
    expect(screen.getByText("This photo can be viewed once it's saved.")).toBeTruthy();
  });
});

describe("the receipt's preview, as Bills previews an attachment (the user, 2026-11-24)", () => {
  const pdf = () => new File(["%PDF"], "slip.pdf", { type: "application/pdf" });
  const MILK_LINE = {
    id: "l1",
    item: "General Expenses",
    amount: 12,
    description: "Milk",
    supplier: SUPPLIERS[0],
    account: ACCOUNTS[0],
    receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
  };

  it("draws nothing above the box until a receipt is picked", () => {
    show();

    expect(screen.queryByText("Document preview")).toBeNull();
    expect(screen.queryByRole("button", { name: /View full/ })).toBeNull();
  });

  it("names a picked photo and its size and draws it in the pane", async () => {
    show();
    await attach(png("taxi.png"));

    expect(screen.getByText(/^Document preview/)).toHaveTextContent("Document preview • 3 B");
    expect(screen.getByRole("img", { name: "taxi.png" }).getAttribute("src")).toMatch(/^blob:/);
    expect(screen.getByRole("button", { name: "Replace taxi.png" })).toBeInTheDocument();
  });

  it("draws a picked PDF's pages, not only its name", async () => {
    show();
    await attach(pdf());

    expect(screen.getByText("pdf: slip.pdf").getAttribute("data-pdf")).toMatch(/^blob:/);
  });

  it("opens it full screen on this page from View full, and Escape closes only the preview", async () => {
    show();
    await attach(pdf());

    await userEvent.click(screen.getByRole("button", { name: "View full — slip.pdf" }));
    const viewer = screen.getByRole("dialog", { name: "slip.pdf" });
    expect(viewer.querySelector('[target="_blank"], [download]')).toBeNull();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "slip.pdf" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Add New Expense" })).toBeInTheDocument();
  });

  it("Edit Expense previews the saved receipt until another is picked", async () => {
    vi.mocked(pettyCashBlob).mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    api(READER_OFF_ANSWER);
    show({
      line: {
        id: "l1",
        item: "General Expenses",
        amount: 12,
        description: "Milk",
        supplier: SUPPLIERS[0],
        account: ACCOUNTS[0],
        receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
      },
    });

    expect(screen.getByText("Loading preview…")).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "milk.png" })).toBeInTheDocument();
    expect(vi.mocked(pettyCashBlob)).toHaveBeenCalledWith("/expense-lines/l1/receipts/r1");

    await attach(png("new.png"));
    expect(screen.getByRole("img", { name: "new.png" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "milk.png" })).toBeNull();
  });

  // the owner, 2026-12-02: Replace (swap arrows) in place of ×, and the box only before the first receipt
  const replace = (name: string) => screen.getByRole("button", { name: `Replace ${name}` });

  it("hides the drop box once a receipt is attached, for good: no way to take it off", async () => {
    show({ reader: { enabled: false } });
    expect(dropBox()).toBeInTheDocument();

    await attach(png("taxi.png"));
    expect(dropBox()).toBeNull();
    expect(screen.queryByText(/Uploaded/)).toBeNull();
    expect(screen.queryByText("Click to change files")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(replace("taxi.png")).toBeInTheDocument();
  });

  it("Replace opens the picker, and the file picked takes the old one's place", async () => {
    const opened = vi.spyOn(HTMLInputElement.prototype, "click");
    show({ reader: { enabled: false } });
    await attach(png("taxi.png"));

    await userEvent.click(replace("taxi.png"));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened.mock.contexts[0]).toBe(screen.getByTestId("expense_files"));
    opened.mockRestore();

    await attach(png("other.png"));
    expect(screen.getByRole("img", { name: "other.png" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "taxi.png" })).toBeNull();
    expect(replace("other.png")).toBeInTheDocument();
    expect(dropBox()).toBeNull();
  });

  it("a refused Replace keeps the receipt in place and says why", async () => {
    show({ reader: { enabled: false } });
    await attach(png("taxi.png"));

    fireEvent.change(screen.getByTestId("expense_files"), {
      target: { files: [new File(["GIF89a"], "cat.gif", { type: "image/gif" })] },
    });

    expect(
      await screen.findByText("I can take PDF, JPEG, PNG, or HEIC files."),
    ).toBeInTheDocument();
    expect(replace("taxi.png")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "taxi.png" })).toBeInTheDocument();
    expect(dropBox()).toBeNull();
  });

  it("a replaced receipt's suggestions go with it, and the new one is read", async () => {
    const calls = api({ suggestions: SUGGESTIONS }, () => new Promise(() => undefined));
    show();
    await attachAndRead(png("taxi.png"));
    await waitFor(() => expect(amount()).toHaveValue("48.80"));

    await attach(png("other.png"));

    expect(amount()).toHaveValue("");
    await waitFor(() => expect(calls.reads).toHaveLength(2));
  });

  it("Edit Expense: the saved receipt has Replace and no box; the new pick is sent on Save", async () => {
    const calls = api(READER_OFF_ANSWER);
    const props = show({ line: MILK_LINE });
    expect(await screen.findByRole("img", { name: "milk.png" })).toBeInTheDocument();
    expect(replace("milk.png")).toBeInTheDocument();
    expect(dropBox()).toBeNull();

    await attach(png("new.png"));
    expect(screen.getByRole("img", { name: "new.png" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "milk.png" })).toBeNull();
    expect(replace("new.png")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
    expect((calls.edits[0].form.get("receipt") as File).name).toBe("new.png");
  });

  it("Edit Expense: an old line saved without a receipt shows the box, and Save is refused until one is attached", async () => {
    const calls = api(READER_OFF_ANSWER);
    const props = show({ line: { ...MILK_LINE, receipts: [] } });
    expect(dropBox()).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      screen.getByText("The receipt is still missing. Attach a receipt to continue."),
    ).toBeInTheDocument();
    expect(calls.edits).toEqual([]);
    expect(props.onCancel).not.toHaveBeenCalled();

    await attach(png("new.png"));
    expect(dropBox()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
    expect((calls.edits[0].form.get("receipt") as File).name).toBe("new.png");
  });

  it("Edit Expense says so when the saved receipt can't be read", async () => {
    vi.mocked(pettyCashBlob).mockRejectedValue(new Error("404"));
    api(READER_OFF_ANSWER);
    show({
      line: {
        id: "l1",
        item: "General Expenses",
        amount: 12,
        description: "Milk",
        supplier: SUPPLIERS[0],
        account: ACCOUNTS[0],
        receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
      },
    });

    expect(await screen.findByText("This receipt can't be shown here.")).toBeInTheDocument();
  });
});

// The user's design, 2026-12-10: the shared upload box says what Minty does only while a receipt
// attached now would be read; "Read with Minty" stays on the title line.
describe("the upload box", () => {
  const MINTY = "Minty reads it and fills in the amount, supplier and account code for you.";
  const box = () => screen.getByRole("button", { name: /Receipt\/Document/ });

  it("with the reader on: Upload a receipt, Minty's sentence, then Browse files and the formats", () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    expect(within(box()).getByText("Upload a receipt")).toBeInTheDocument();
    expect(within(box()).getByText(MINTY)).toBeInTheDocument();
    expect(box()).toHaveAccessibleDescription(
      "Browse files or drag and drop · PDF, JPG, PNG, HEIC up to 10MB",
    );
  });

  it.each([
    ["switched off", { enabled: false }],
    ["used up", { ...OPEN, percent_left: 0, blocked: true }],
  ])("with the reader %s: no Minty sentence", (_, reader) => {
    api(READER_OFF_ANSWER);
    show({ reader });
    expect(within(box()).getByText("Upload a receipt")).toBeInTheDocument();
    expect(screen.queryByText(MINTY)).toBeNull();
  });

  it("a click opens the file picker", async () => {
    api({ suggestions: SUGGESTIONS, reason: null });
    show();
    const opened = vi.spyOn(screen.getByTestId("expense_files") as HTMLInputElement, "click");
    await userEvent.click(box());
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
