// The Expenses step's Save & Next / Save & Exit (2026-12-07, the owner: "when add expense is clicked
// save should be hidden so there won't be many buttons on screen"): while Add New Expense or Edit
// Expense is open, the card's own Cancel and Add (Save) are the only buttons; Save & Next and Save &
// Exit come back once the card closes. This replaces plan item 3's question ("You have an expense
// you haven't added yet.", 2026-11-20), which those buttons asked with a card open.

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/apiClient", async (original) => ({
  ...(await original<typeof import("@/lib/apiClient")>()),
  pettyCashFetch: vi.fn(),
}));

const ENTITY = "360812e1-9f3a-4c21-8e5b-1a2b3c4d5e6f";
const auth = vi.hoisted(() => {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    user_id: "u-ann",
    entity_id: "360812e1-9f3a-4c21-8e5b-1a2b3c4d5e6f",
  })}.sig`;
  return { token };
});
vi.mock("@/lib/useAuth", () => ({
  useAuth: () => ({ entityId: ENTITY, entityName: "DB Test Co" }),
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  getAuth: () => ({ token: auth.token, entityId: ENTITY, entityName: "DB Test Co" }),
}));

import { resetDraftsForTests, setDraftFileStoreForTests } from "@minty/shared/drafts";

import { ToastProvider } from "@/components/flask/Toasts";
import { ExpensesStep } from "@/components/report/ExpensesStep";
import { pettyCashFetch } from "@/lib/apiClient";
import { pettyCashHome } from "@/lib/companyPages";
import type { ExpenseLine, ExpensesPage } from "@/lib/expenses";
import { stepHref } from "@/lib/wizardPages";

const fetchMock = vi.mocked(pettyCashFetch);
const DAY = "2026-11-16";
const SUPPLIER = { id: "s-well", name: "Wellcome" };
const ACCOUNT = { id: "a-429", code: "429", name: "General Expenses" };
const LINE: ExpenseLine = {
  id: "l1",
  item: "General Expenses",
  amount: 12,
  description: "Milk",
  supplier: SUPPLIER,
  account: ACCOUNT,
  receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
};

const expenses = (over: Partial<ExpensesPage> = {}): ExpensesPage => ({
  transaction_date: DAY,
  currency_code: "HKD",
  draft: {
    id: "r-1",
    status: "draft",
    current_section: "expenses",
    completed_sections: ["opening", "sales"],
    xero_integrated: false,
    publishing_status: "unpublished",
  },
  edit_version: 5,
  lines: [],
  total: 0,
  suppliers: [SUPPLIER],
  accounts: [ACCOUNT],
  permissions: { create_supplier: false },
  ...over,
});

type Call = { path: string; method: string; body: unknown };
let calls: Call[];

/** The page answers `page`; each add/edit answers the next of `lineSaves`; the step's PUT goes on. */
function expensesApi(page: ExpensesPage, ...lineSaves: unknown[]) {
  fetchMock.mockImplementation(
    async (p: string, init?: { method?: string; json?: unknown; form?: FormData }) => {
      const method = init?.method ?? "GET";
      calls.push({ path: p, method, body: init?.json ?? init?.form });
      if (p === "/reports/expenses" && method === "PUT") {
        const action = (init?.json as { action: string }).action;
        return {
          next: action === "exit" ? "dashboard" : "deposit",
          transaction_date: DAY,
        } as never;
      }
      if (p === "/reports/expenses") return page as never;
      if (p === "/reports/expenses/lines" || p.startsWith("/expense-lines/")) {
        const next = lineSaves.length > 1 ? lineSaves.shift() : lineSaves[0];
        if (next instanceof Error) throw next;
        return next as never;
      }
      throw new Error(`unexpected ${p}`);
    },
  );
}

const stepSaves = () => calls.filter((c) => c.path === "/reports/expenses" && c.method === "PUT");
const lineSends = () =>
  calls.filter((c) => c.path === "/reports/expenses/lines" || c.path.startsWith("/expense-lines/"));

let user: ReturnType<typeof userEvent.setup>;
const amount = () => screen.getByRole("textbox", { name: /Expense Amount/ });
const png = () => new File(["png"], "taxi.png", { type: "image/png" });
const saveNext = () => screen.queryByRole("button", { name: "Save & Next" });
const saveExit = () => screen.queryByRole("button", { name: "Save & Exit" });

async function openCard() {
  await user.click(await screen.findByRole("button", { name: /Add New Expense/ }));
}

async function fillNewLine() {
  await openCard();
  await user.upload(screen.getByTestId("expense_files"), png());
  await user.type(amount(), "12");
  await user.click(screen.getByRole("combobox", { name: /Suppliers/ }));
  await user.click(screen.getByRole("option", { name: "Wellcome" }));
  await user.click(screen.getByRole("combobox", { name: /Account Code/ }));
  await user.click(screen.getByRole("option", { name: /General Expenses/ }));
}

function renderStep() {
  return render(
    <ToastProvider>
      <ExpensesStep day={DAY} />
    </ToastProvider>,
  );
}

function memoryFiles() {
  const all = new Map<string, File[]>();
  return {
    put: async (k: string, files: readonly File[]) => void all.set(k, [...files]),
    get: async (k: string) => all.get(k) ?? [],
    remove: async (k: string) => void all.delete(k),
    keys: async () => [...all.keys()],
  };
}

const DEPOSIT = stepHref(ENTITY, "DB Test Co", "deposit", DAY);
const HOME = pettyCashHome(ENTITY, "DB Test Co");

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  URL.createObjectURL ??= () => "blob:receipt";
  URL.revokeObjectURL ??= () => undefined;
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  window.localStorage.clear();
  resetDraftsForTests();
  setDraftFileStoreForTests(memoryFiles());
  fetchMock.mockReset();
  router.push.mockReset();
  calls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("no card open", () => {
  it("Save & Next saves the step at once", async () => {
    expensesApi(expenses({ lines: [LINE], total: 12 }));
    renderStep();
    await user.click(await screen.findByRole("button", { name: "Save & Next" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(DEPOSIT));
    expect(stepSaves()).toHaveLength(1);
    expect(stepSaves()[0].body).toEqual({ transaction_date: DAY, action: "next", edit_version: 5 });
  });

  it("Save & Exit saves the step and goes home", async () => {
    expensesApi(expenses());
    renderStep();
    await user.click(await screen.findByRole("button", { name: "Save & Exit" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(HOME));
    expect(stepSaves()).toHaveLength(1);
  });
});

describe("a card open: only its own buttons (owner, 2026-12-07)", () => {
  it("Add New Expense hides Save & Next and Save & Exit; Cancel brings them back", async () => {
    expensesApi(expenses());
    renderStep();
    await openCard();
    expect(saveNext()).toBeNull();
    expect(saveExit()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(saveNext()).toBeInTheDocument();
    expect(saveExit()).toBeInTheDocument();
    expect(stepSaves()).toHaveLength(0);
  });

  it("they come back once the line is added", async () => {
    expensesApi(expenses(), { line: { ...LINE, id: "new" }, total: 12 });
    renderStep();
    await fillNewLine();
    expect(saveNext()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(saveNext()).toBeInTheDocument());
    expect(saveExit()).toBeInTheDocument();
    expect(lineSends()).toHaveLength(1);
    expect(stepSaves()).toHaveLength(0);
  });

  it("Edit Expense hides them too", async () => {
    expensesApi(expenses({ lines: [LINE], total: 12 }));
    renderStep();
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    expect(screen.getByRole("textbox", { name: /Expense Amount/ })).toBeInTheDocument();
    expect(saveNext()).toBeNull();
    expect(saveExit()).toBeNull();
  });
});

// The card's Cancel with input (the user, 2026-12-11): it asks "Leave without saving?" like every
// other way out. Go Back keeps the card as typed; Discard changes closes it and drops its
// auto-saved copy, so the next Add New Expense opens blank. An empty card's Cancel closes at once.
describe("Cancel with input asks first (2026-12-11)", () => {
  const leaveQuestion = () => screen.queryByRole("dialog", { name: "Leave without saving?" });

  it("an empty card's Cancel closes at once", async () => {
    expensesApi(expenses());
    renderStep();
    await openCard();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(leaveQuestion()).toBeNull();
    expect(saveNext()).toBeInTheDocument();
  });

  it("Add New Expense: Go Back keeps the typing; Discard changes closes and drops the copy", async () => {
    expensesApi(expenses());
    renderStep();
    await openCard();
    await user.type(amount(), "12");
    await vi.advanceTimersByTimeAsync(2500);
    expect(Object.keys(window.localStorage).some((k) => k.startsWith("minty:draft:"))).toBe(true);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const question = leaveQuestion();
    expect(question).not.toBeNull();
    await user.click(within(question!).getByRole("button", { name: "Go Back" }));
    expect(leaveQuestion()).toBeNull();
    expect(amount()).toHaveValue("12.00");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(within(leaveQuestion()!).getByRole("button", { name: "Discard changes" }));

    expect(leaveQuestion()).toBeNull();
    expect(saveNext()).toBeInTheDocument();
    await waitFor(() =>
      expect(Object.keys(window.localStorage).some((k) => k.startsWith("minty:draft:"))).toBe(
        false,
      ),
    );
    await openCard();
    expect(amount()).toHaveValue("");
    expect(lineSends()).toHaveLength(0);
  });

  it("Edit Expense: a change asks too; Discard changes puts the line back as saved", async () => {
    expensesApi(expenses({ lines: [LINE], total: 12 }));
    renderStep();
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    await user.clear(amount());
    await user.type(amount(), "99");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(within(leaveQuestion()!).getByRole("button", { name: "Discard changes" }));

    expect(saveNext()).toBeInTheDocument();
    expect(lineSends()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: /Edit/ }));
    expect(amount()).toHaveValue("12.00");
  });
});
