// The report wizard's Expenses step (components/report/ExpensesStep.tsx and AddExpenseCard.tsx,
// Flask's look exactly), against a STUBBED Petty Cash API. Needs only `npm run dev`. Flask's pages
// (Submitted onwards) are caught, so nothing leaves the app.

import { readFileSync } from "node:fs";

import { expect, test, type Page, type Request, type Route } from "@playwright/test";

import { companyRef } from "./companyRef";
import { expectNoHorizontalScroll, landingAddress, mintModuleToken } from "./helpers";

const ENTITY = "3d65f186-5ba1-4bf7-a1b0-cc64a113eb5c";
const NAME = "E2E Petty Cash Shop";
const BASE = `/entity/${companyRef(ENTITY, NAME)}/petty-cash`;
const DAY = "2026-10-13";
const API = "**/api/petty-cash/v1/companies/*";

type Json = Record<string, unknown>;

const DRAFT = {
  id: "d",
  status: "draft",
  current_section: "expenses",
  completed_sections: ["opening", "sales"],
  xero_integrated: false,
  publishing_status: "unpublished",
};

// a 1x1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const SUPPLIERS = [
  { id: "s-well", name: "Wellcome" },
  { id: "s-park", name: "ParknShop" },
  { id: "s-plf", name: "Park Lane Florist" },
];
const ACCOUNTS = [
  { id: "a-429", code: "429", name: "General Expenses" },
  { id: "a-461", code: "461", name: "Printing & Stationery" },
];

const LINE = {
  id: "l1",
  item: "General Expenses",
  amount: 1200.5,
  description: "Milk and <b>tea</b>",
  supplier: { id: "s-well", name: "Wellcome" },
  account: { id: "a-429", code: "429", name: "General Expenses" },
  receipts: [{ id: "r1", name: "milk.png", mime_type: "image/png" }],
};
const BARE_LINE = {
  id: "l2",
  item: "",
  amount: 34,
  description: "",
  supplier: null,
  account: null,
  receipts: [],
};

function expensesAnswer(over: Json = {}): Json {
  return {
    transaction_date: DAY,
    currency_code: "HKD",
    draft: DRAFT,
    lines: [LINE, BARE_LINE],
    total: 1234.5,
    suppliers: SUPPLIERS,
    accounts: ACCOUNTS,
    permissions: { create_supplier: true },
    reader: { enabled: true },
    ...over,
  };
}

const HOME = {
  server_today: "2026-10-14",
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
  published: {},
  today_has_report: false,
  today_is_latest_report: false,
  xero_settings: { complete: true, missing: [] },
  permissions: { read_only: false, correct_deposit: true },
};

const OPENING = {
  transaction_date: DAY,
  currency_code: "HKD",
  draft: null,
  starting_cash_balance: 0,
  yesterday_closing_balance: 0,
  safebox_balance: 0,
  cash_addition: null,
  withdrawal: "personal",
};

type Handlers = {
  /** POST /reports/expenses/lines */
  onAdd?: (req: Request, route: Route) => Promise<void>;
  /** PUT /reports/expenses */
  onSave?: (body: Json, route: Route) => Promise<void>;
  onDelete?: (route: Route) => Promise<void>;
  /** PATCH /expense-lines/{id} (Edit Expense) */
  onEdit?: (req: Request, route: Route) => Promise<void>;
  onSupplier?: (body: Json, route: Route) => Promise<void>;
  /** GET /reports/expenses, when not the answer */
  onRead?: (route: Route) => Promise<void>;
  /** POST /reports/expenses/extract (the receipt reader); switched off when not given */
  onExtract?: (req: Request, route: Route) => Promise<void>;
};

/** The receipt reader switched off - the API's answer with `EXPENSE_AI_ENABLED` unset. */
const READER_OFF = { suggestions: null, reason: "disabled" };

async function stub(page: Page, answer: Json, h: Handlers = {}) {
  await page.route(`${API}/reports/expenses**`, async (route) => {
    const req = route.request();
    if (req.url().includes("/reports/expenses/extract")) {
      if (h.onExtract) await h.onExtract(req, route);
      else await route.fulfill({ json: READER_OFF });
      return;
    }
    if (req.url().includes("/reports/expenses/lines")) {
      if (h.onAdd) await h.onAdd(req, route);
      else
        await route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 2435 } });
      return;
    }
    if (req.method() === "PUT") {
      if (h.onSave) await h.onSave(req.postDataJSON() as Json, route);
      else
        await route.fulfill({
          json: {
            draft_id: "d",
            transaction_date: DAY,
            current_section: "deposit",
            completed_sections: ["opening", "sales", "expenses"],
            next: "deposit",
          },
        });
      return;
    }
    if (h.onRead) await h.onRead(route);
    else await route.fulfill({ json: answer });
  });
  await page.route(`${API}/expense-lines/**`, async (route) => {
    if (route.request().method() === "DELETE") {
      if (h.onDelete) await h.onDelete(route);
      else await route.fulfill({ json: { total: 34 } });
      return;
    }
    if (route.request().method() === "PATCH") {
      if (h.onEdit) await h.onEdit(route.request(), route);
      else await route.fulfill({ json: { line: LINE, total: 1234.5 } });
      return;
    }
    await route.fulfill({ body: PNG, contentType: "image/png" });
  });
  await page.route(`${API}/suppliers`, async (route) => {
    if (h.onSupplier) await h.onSupplier(route.request().postDataJSON() as Json, route);
    else
      await route.fulfill({
        status: 201,
        json: { id: "s-new", name: (route.request().postDataJSON() as Json).name },
      });
  });
  await page.route(`${API}/reports/opening**`, (route) => route.fulfill({ json: OPENING }));
  // This app's own Bank Deposit step (e2e/06_deposit.spec.ts covers it): a quiet stub.
  await page.route(`${API}/reports/deposit**`, (route) =>
    route.fulfill({
      json: {
        transaction_date: DAY,
        currency_code: "HKD",
        draft: DRAFT,
        opening_balance: 0,
        cash_addition: 0,
        cash_sales: 0,
        expenses: 0,
        bank_deposit: 0,
        cash_on_hand: 0,
        expected_cash: 0,
      },
    }),
  );
  await page.route(`${API}/home`, (route) => route.fulfill({ json: HOME }));
  await page.route("**/api/me/profile**", (route) =>
    route.fulfill({ json: { user: { name: "Tess Tester", initials: "TT" } } }),
  );
  // a Flask page address: nothing here opens one (Flask is a backend only), so a regression lands on this stub, never Flask
  await page.route(/\/entity\/[0-9a-f-]{36}\/petty-cash\/reports\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Flask page</title><p>Flask page</p>" }),
  );
}

async function enter(page: Page, next = `${BASE}/reports/new/expense?transaction_date=${DAY}`) {
  const token = mintModuleToken({
    secret: "stub",
    userId: "u",
    entityId: ENTITY,
    entityName: NAME,
  });
  await page.goto(
    await landingAddress(page, token, { entity_id: ENTITY, entity_name: NAME, next }),
  );
}

async function openWith(page: Page, answer: Json, h: Handlers = {}) {
  await stub(page, answer, h);
  await enter(page);
  await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toBeVisible();
}

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-toast-type]").filter({ hasText: text });

/** Fill the add card completely: amount, a supplier and an account from their lists, a PNG receipt. */
async function fillAdd(page: Page) {
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await page.getByRole("textbox", { name: /Expense Amount/ }).fill("1200.5");
  await page.getByRole("textbox", { name: "Description" }).fill("Toner");
  await page.getByRole("combobox", { name: /Suppliers/ }).click();
  await page.getByRole("option", { name: "Wellcome" }).click();
  await page.getByRole("combobox", { name: /Account Code/ }).click();
  await page.getByRole("option", { name: /Printing & Stationery/ }).click();
  await page
    .getByTestId("expense_files")
    .setInputFiles({ name: "toner.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "toner.png" })).toBeVisible();
}

test("Flask's list: each line, its supplier and description, the red amount, and the total", async ({
  page,
}) => {
  await openWith(page, expensesAnswer());
  await expect(page.getByText("13 OCT")).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: "General Expenses, HKD 1,200.50" });
  await expect(row).toContainText("Wellcome");
  // a description is text, never markup
  await expect(row).toContainText("Milk and <b>tea</b>");
  await expect(page.getByRole("button", { name: "N/A, HKD 34.00" })).toBeVisible();
  await expect(page.getByText("Total Expense")).toBeVisible();
  await expect(page.getByText("HKD 1,234.50")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete expense" })).toHaveCount(2);
  await expect(page.getByText("No expenses added yet")).toHaveCount(0);
});

test("no lines yet: Flask's empty line and a zero total", async ({ page }) => {
  await openWith(page, expensesAnswer({ lines: [], total: 0 }));
  await expect(page.getByText("No expenses added yet")).toBeVisible();
  await expect(page.getByText("HKD 0.00")).toBeVisible();
});

test("Add checks the required fields, then sends the line with its receipt", async ({ page }) => {
  let sent: string | null = null;
  await openWith(page, expensesAnswer(), {
    onAdd: async (req, route) => {
      sent = req.postData();
      await route.fulfill({
        status: 201,
        json: {
          line: {
            ...LINE,
            id: "new",
            item: "Printing & Stationery",
            amount: 1200.5,
            description: "Toner",
          },
          total: 2435,
        },
      });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add New Expense" })).toHaveCount(0);
  await expect(page.getByText("Upload a receipt")).toBeVisible();
  await expect(page.getByText(/PDF, JPG, PNG, HEIC up to 10MB/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description" })).toHaveAttribute(
    "placeholder",
    "Description (Optional)",
  );

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(toast(page, "Please fill out the Required Fields")).toBeVisible();
  for (const name of [/Expense Amount/])
    await expect(page.getByRole("textbox", { name })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByRole("combobox", { name: /Account Code/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );

  // a typed name that was never picked from the list does not count
  await page.getByRole("combobox", { name: /Suppliers/ }).fill("Wellcome");
  await page.getByRole("combobox", { name: /Suppliers/ }).press("Escape");
  await page.getByRole("textbox", { name: /Expense Amount/ }).fill("5");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );

  await page.getByRole("button", { name: "Cancel" }).click();
  await fillAdd(page);
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("1,200.50");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(toast(page, "Expense added successfully!")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Printing & Stationery, HKD 1,200.50" }),
  ).toBeVisible();
  await expect(page.getByText("HKD 2,435.00")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Add New Expense" })).toHaveCount(0);
  const body = sent ?? "";
  for (const [field, value] of [
    ["transaction_date", DAY],
    ["amount", "1200.5"],
    ["description", "Toner"],
    ["supplier_id", "s-well"],
    ["account_id", "a-461"],
  ]) {
    expect(body).toContain(`name="${field}"\r\n\r\n${value}\r\n`);
  }
  expect(body).toContain('name="receipt"; filename="toner.png"');
});

test("a receipt that is not a PDF, JPEG or PNG is refused in Flask's words", async ({ page }) => {
  await openWith(page, expensesAnswer());
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await page
    .getByTestId("expense_files")
    .setInputFiles({ name: "cat.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(toast(page, "I can take PDF, JPEG, PNG, or HEIC files.")).toBeVisible();
  await expect(page.getByText("Upload a receipt")).toBeVisible();

  await page.getByTestId("expense_files").setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(page.getByRole("button", { name: "Remove scan.pdf" })).toBeVisible();
  // the box is gone while a receipt is attached (the owner, 2026-12-02)
  await expect(page.getByText("Upload a receipt")).toHaveCount(0);
});

// the smallest PDF that opens: one empty page
const RECEIPT_PDF = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
  "binary",
);

for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a picked receipt is previewed as Bills previews an attachment, its PDF pages drawn (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer());
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await page
      .getByTestId("expense_files")
      .setInputFiles({ name: "slip.pdf", mimeType: "application/pdf", buffer: RECEIPT_PDF });

    await expect(page.getByText(/^Document preview/)).toBeVisible();
    // pdf.js drew the page from the app's own /pdfjs (no CDN)
    await expect(page.getByRole("img", { name: "slip.pdf — page 1 of 1" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove slip.pdf" })).toBeVisible();
    await expect(page.getByText("Upload a receipt")).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-receipt-pane-${size.width}.png` });

    await page.getByRole("button", { name: "View full — slip.pdf" }).click();
    const viewer = page.getByRole("dialog", { name: "slip.pdf" });
    await expect(viewer.getByRole("img", { name: "slip.pdf — page 1 of 1" })).toBeVisible();
    await expect(viewer.locator('[target="_blank"], [download]')).toHaveCount(0);
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-receipt-full-${size.width}.png` });
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Add New Expense" })).toBeVisible();

    // the row under the pane: × takes the receipt off and the box comes back (the user,
    // 2026-12-10 - in place of the owner's Replace of 2026-12-02); the next pick takes its place
    await page.getByRole("button", { name: "Remove slip.pdf" }).click();
    await expect(page.getByText(/^Document preview/)).toHaveCount(0);
    await expect(page.getByText("Upload a receipt")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page
      .getByTestId("expense_files")
      .setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("button", { name: "Remove new.png" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove slip.pdf" })).toHaveCount(0);
    await expect(page.getByText(/^Document preview/)).toBeVisible();
    await expect(page.getByText("Upload a receipt")).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
}

test("the server's refusal is shown as it says it, and the card stays open", async ({ page }) => {
  const why = "Keep the description to 300 characters or fewer.";
  await openWith(page, expensesAnswer(), {
    onAdd: (_req, route) => route.fulfill({ status: 422, json: { error: why } }),
  });
  await fillAdd(page);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(toast(page, why)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Add New Expense" })).toBeVisible();
});

test("a description past 300 characters is said as it is typed, and Add waits for it", async ({
  page,
}) => {
  let adds = 0;
  await openWith(page, expensesAnswer(), {
    onAdd: async (_req, route) => {
      adds += 1;
      await route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 2435 } });
    },
  });
  await fillAdd(page);
  const description = page.getByRole("textbox", { name: "Description" });
  const why = "Keep the description to 300 characters or fewer.";
  await description.fill("x".repeat(300));
  await expect(page.getByText(why)).toHaveCount(0);
  await expect(description).not.toHaveAttribute("aria-invalid", "true");
  await description.fill("x".repeat(301));
  await expect(page.getByText(why)).toBeVisible();
  await expect(description).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(description).toBeFocused();
  expect(adds).toBe(0);
  await description.press("Backspace");
  await expect(page.getByText(why)).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(toast(page, "Expense added successfully!")).toBeVisible();
  expect(adds).toBe(1);
});

test("a new contact's name past 150 characters is said as it is typed, and Create waits for it", async ({
  page,
}) => {
  const created: Json[] = [];
  await openWith(page, expensesAnswer(), {
    onSupplier: async (body, route) => {
      created.push(body);
      await route.fulfill({ status: 201, json: { id: "s-new", name: body.name } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await page.getByRole("combobox", { name: /Suppliers/ }).fill("Kee Wah");
  await page.getByRole("option", { name: "+ Add 'Kee Wah' as a new contact" }).click();
  const newContact = page.getByRole("textbox", { name: /New Contact/ });
  const why = "Keep the supplier's name to 150 characters or fewer.";
  await expect(page.getByText(why)).toHaveCount(0);
  await expect(newContact).not.toHaveAttribute("aria-invalid", "true");
  await newContact.fill("k".repeat(151));
  await expect(page.getByText(why)).toBeVisible();
  await expect(newContact).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Create" }).click();
  await newContact.press("Enter");
  expect(created).toEqual([]);
  await newContact.fill("k".repeat(150));
  await expect(page.getByText(why)).toHaveCount(0);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(toast(page, "That contact's added!")).toBeVisible();
  expect(created).toEqual([{ name: "k".repeat(150) }]);
});

test("suppliers are searched A to Z, and a new one is created and chosen", async ({ page }) => {
  let created: Json | null = null;
  await openWith(page, expensesAnswer(), {
    onSupplier: async (body, route) => {
      created = body;
      await route.fulfill({ status: 201, json: { id: "s-kee", name: "Kee Wah" } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const supplier = page.getByRole("combobox", { name: /Suppliers/ });
  await expect(supplier).toHaveAttribute("placeholder", "Select a contact");
  await supplier.click();
  await expect(page.getByRole("option")).toHaveText(["Park Lane Florist", "ParknShop", "Wellcome"]);

  await supplier.fill("PARK");
  await expect(page.getByRole("option")).toHaveText([
    "Park Lane Florist",
    "ParknShop",
    "+ Add 'PARK' as a new contact",
  ]);
  await supplier.press("ArrowDown");
  await supplier.press("ArrowDown");
  await supplier.press("Enter");
  await expect(supplier).toHaveValue("ParknShop");
  await expect(page.getByRole("listbox")).toHaveCount(0);

  await supplier.fill("Kee Wah");
  await expect(page.getByText("No contact found")).toBeVisible();
  await page.getByRole("option", { name: "+ Add 'Kee Wah' as a new contact" }).click();
  const newContact = page.getByRole("textbox", { name: /New Contact/ });
  await expect(newContact).toHaveValue("Kee Wah");
  await expect(newContact).toHaveAttribute("placeholder", "Enter a New Contact");

  await newContact.fill("  ");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(toast(page, "Who should I put down as the contact?")).toBeVisible();

  await newContact.fill("Kee Wah");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(toast(page, "That contact's added!")).toBeVisible();
  await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveValue("Kee Wah");
  expect(created).toEqual({ name: "Kee Wah" });
  // it is in the list from now on
  await page.getByRole("combobox", { name: /Suppliers/ }).click();
  await expect(page.getByRole("option", { name: "Kee Wah" })).toBeVisible();
});

test("accounts list their code under the name and filter by name", async ({ page }) => {
  await openWith(page, expensesAnswer());
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const account = page.getByRole("combobox", { name: /Account Code/ });
  await expect(account).toHaveAttribute("placeholder", "Select an account code");
  await account.click();
  await expect(page.getByRole("option")).toHaveText([
    "General Expenses429",
    "Printing & Stationery461",
  ]);
  await account.fill("print");
  await expect(page.getByRole("option")).toHaveText(["Printing & Stationery461"]);
  await account.press("Enter");
  await expect(account).toHaveValue("Printing & Stationery");
});

test("a line is deleted through Flask's modal, and a refusal says the server's sentence", async ({
  page,
}) => {
  let deletes = 0;
  await openWith(page, expensesAnswer(), {
    onDelete: async (route) => {
      deletes += 1;
      if (deletes === 1)
        await route.fulfill({
          status: 403,
          json: { error: "It looks like you don't have permission to delete this expense." },
        });
      else await route.fulfill({ json: { total: 34 } });
    },
  });
  await page.getByRole("button", { name: "Delete expense" }).first().click();
  // minty-web's question dialog (owner, 2026-11-17): the sentence, no "Warning:" label
  const dialog = page.getByRole("dialog", { name: "Delete Expense" });
  await expect(dialog).toContainText(
    "Are you sure you want to delete this expense? This action cannot be undone.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Delete expense" }).first().click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    toast(page, "It looks like you don't have permission to delete this expense."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "General Expenses, HKD 1,200.50" })).toBeVisible();

  await page.getByRole("button", { name: "Delete expense" }).first().click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(toast(page, "Expense deleted successfully!")).toBeVisible();
  await expect(page.getByRole("button", { name: "General Expenses, HKD 1,200.50" })).toHaveCount(0);
  await expect(page.getByText("HKD 34.00").last()).toBeVisible();
});

test("a line opens Expense Details with its receipt, which opens full screen", async ({ page }) => {
  await openWith(page, expensesAnswer());
  await page.getByRole("button", { name: "General Expenses, HKD 1,200.50" }).click();
  const dialog = page.getByRole("dialog", { name: "Expense Details" });
  await expect(dialog.getByText("Amount Paid")).toBeVisible();
  await expect(dialog.getByText("HKD 1,200.50")).toBeVisible();
  // an amount is plain text, never coloured (CLAUDE.md): the text ink, #16202e
  await expect(dialog.getByText("HKD 1,200.50")).toHaveCSS("color", "rgb(22, 32, 46)");
  // and so are the details beside it: no blue (the user, 2026-11-23)
  for (const value of ["Wellcome", "Milk and <b>tea</b>", "429 General Expenses"])
    await expect(dialog.getByText(value, { exact: true })).toHaveCSS("color", "rgb(22, 32, 46)");
  await expect(dialog).toContainText("Contact NameWellcome");
  await expect(dialog).toContainText("DescriptionMilk and <b>tea</b>");
  await expect(dialog).toContainText("Account429 General Expenses");
  const thumb = dialog.getByRole("img", { name: "milk.png" });
  await expect(thumb).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

  await dialog.getByRole("button", { name: "View full — milk.png" }).click();
  const viewer = page.getByRole("dialog", { name: "milk.png" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("img", { name: "milk.png" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "N/A, HKD 34.00" }).click();
  await expect(page.getByRole("dialog", { name: "Expense Details" })).toContainText(
    "Contact NameN/A",
  );
  await expect(page.getByRole("dialog", { name: "Expense Details" })).toContainText("Description-");
});

/** The multipart body's field names, in order (a file part shows as its name). */
function partNames(body: string | null): string[] {
  return [...(body ?? "").matchAll(/; name="([^"]+)"/g)].map((m) => m[1]);
}

test("the pencil opens Edit Expense filled in; Save sends only the changes and the row follows", async ({
  page,
}) => {
  let sent: string | null = null;
  let path = "";
  await openWith(page, expensesAnswer(), {
    onEdit: async (req, route) => {
      sent = req.postData();
      path = new URL(req.url()).pathname;
      await route.fulfill({
        json: {
          line: { ...LINE, amount: 99.9, supplier: { id: "s-park", name: "ParknShop" } },
          total: 133.9,
        },
      });
    },
  });
  await page.getByRole("button", { name: "Edit expense" }).first().click();
  await expect(page.getByRole("heading", { name: "Edit Expense" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add New Expense" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("1,200.50");
  await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue(
    "Milk and <b>tea</b>",
  );
  await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveValue("Wellcome");
  await expect(page.getByRole("combobox", { name: /Account Code/ })).toHaveValue(
    "General Expenses",
  );
  // the saved receipt in its row, and no box while it is attached (the owner, 2026-12-02)
  await expect(page.getByRole("button", { name: "Remove milk.png" })).toBeVisible();
  await expect(page.getByText("Upload a receipt")).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  await page.getByRole("textbox", { name: /Expense Amount/ }).fill("99.90");
  await page.getByRole("combobox", { name: /Suppliers/ }).click();
  await page.getByRole("option", { name: "ParknShop" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(toast(page, "Expense updated successfully!")).toBeVisible();
  expect(path).toMatch(/\/expense-lines\/l1$/);
  expect(partNames(sent)).toEqual(["amount", "supplier_id"]);
  expect(sent).toContain("99.9");
  expect(sent).toContain("s-park");
  await expect(page.getByRole("heading", { name: "Edit Expense" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "General Expenses, HKD 99.90" })).toBeVisible();
  await expect(page.getByText("HKD 133.90")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add New Expense" })).toBeVisible();
});

test("Edit in Expense Details opens the card; a new receipt replaces the line's", async ({
  page,
}) => {
  let sent: string | null = null;
  await openWith(page, expensesAnswer(), {
    onEdit: async (req, route) => {
      sent = req.postData();
      await route.fulfill({
        json: {
          line: { ...LINE, receipts: [{ id: "r2", name: "new.png", mime_type: "image/png" }] },
          total: 1234.5,
        },
      });
    },
  });
  await page.getByRole("button", { name: "General Expenses, HKD 1,200.50" }).click();
  const dialog = page.getByRole("dialog", { name: "Expense Details" });
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Edit Expense" })).toBeVisible();
  await page
    .getByTestId("expense_files")
    .setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "new.png" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(toast(page, "Expense updated successfully!")).toBeVisible();
  expect(partNames(sent)).toEqual(["receipt"]);
  expect(sent).toContain('filename="new.png"');
});

test("Edit Expense: a refusal says the server's sentence and keeps the card; Cancel changes nothing", async ({
  page,
}) => {
  let edits = 0;
  await openWith(page, expensesAnswer(), {
    onEdit: async (_req, route) => {
      edits += 1;
      await route.fulfill({
        status: 409,
        json: { error: "This report has been submitted, so its lines can't change here." },
      });
    },
  });
  await page.getByRole("button", { name: "Edit expense" }).first().click();
  await page.getByRole("textbox", { name: "Description" }).fill("Milk");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    toast(page, "This report has been submitted, so its lines can't change here."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Edit Expense" })).toBeVisible();

  // an edit card holding a change asks before the stepper leaves (owner, 2026-11-17)
  await page.getByRole("link", { name: /^Sales/ }).click();
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Go Back" }).click();

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Edit Expense" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "General Expenses, HKD 1,200.50" })).toBeVisible();
  await expect(page.getByText("Milk and <b>tea</b>")).toBeVisible();
  expect(edits).toBe(1);
});

test("an add card holding typing asks before leaving; an empty one doesn't (owner, 2026-11-17)", async ({
  page,
}) => {
  await openWith(page, expensesAnswer());
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await page.getByRole("textbox", { name: "Description" }).fill("Taxi");
  await page.getByRole("link", { name: /^Sales/ }).click();
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(leave).toBeVisible();
  await expect(
    toast(page, "You have an unsaved expense. Please save before navigating."),
  ).toHaveCount(0);
  await leave.getByRole("button", { name: "Go Back" }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue("Taxi");

  // nothing typed: the card holds nothing to lose, so the stepper goes at once
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await page.getByRole("link", { name: /^Sales/ }).click();
  await expect(leave).toHaveCount(0);
  await expect(page).toHaveURL(/\/reports\/new\/sale\?/);
});

test("Save & Next goes on to Bank Deposit in this app", async ({ page }) => {
  let sent: Json | null = null;
  await openWith(page, expensesAnswer(), {
    onSave: async (body, route) => {
      sent = body;
      await route.fulfill({
        json: {
          draft_id: "d",
          transaction_date: DAY,
          current_section: "deposit",
          completed_sections: ["opening", "sales", "expenses"],
          next: "deposit",
        },
      });
    },
  });
  await page.getByRole("button", { name: "Save & Next" }).click();
  await expect(page).toHaveURL(
    new RegExp(`${BASE}/reports/new/deposit\\?transaction_date=${DAY}$`),
  );
  await expect(page.getByRole("heading", { name: "Deposit to Bank" })).toBeVisible();
  expect(sent).toEqual({ transaction_date: DAY, action: "next" });
});

test("Save & Exit goes home", async ({ page }) => {
  let sent: Json | null = null;
  await openWith(page, expensesAnswer(), {
    onSave: async (body, route) => {
      sent = body;
      await route.fulfill({
        json: {
          draft_id: "d",
          transaction_date: DAY,
          current_section: "expenses",
          completed_sections: ["opening", "sales"],
          next: "dashboard",
        },
      });
    },
  });
  await page.getByRole("button", { name: "Save & Exit" }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  expect(sent).toEqual({ transaction_date: DAY, action: "exit" });
});

test("an open card hides Save & Next and Save & Exit; they come back once it is added (owner, 2026-12-07)", async ({
  page,
}) => {
  const order: string[] = [];
  await openWith(page, expensesAnswer(), {
    onAdd: async (_req, route) => {
      order.push("add");
      await route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 2435 } });
    },
    onSave: async (body, route) => {
      order.push(`save:${String(body.action)}`);
      await route.fulfill({ json: { draft_id: "d", transaction_date: DAY, next: "deposit" } });
    },
  });
  const next = page.getByRole("button", { name: "Save & Next" });
  const exit = page.getByRole("button", { name: "Save & Exit" });
  await expect(next).toBeVisible();

  await page.getByRole("button", { name: "Add New Expense" }).click();
  await expect(next).toHaveCount(0);
  await expect(exit).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(next).toBeVisible();

  await fillAdd(page);
  await expect(next).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(next).toBeVisible();
  await expect(exit).toBeVisible();
  await expectNoHorizontalScroll(page);
  await next.click();
  await expect(page).toHaveURL(
    new RegExp(`${BASE}/reports/new/deposit\\?transaction_date=${DAY}$`),
  );
  expect(order).toEqual(["add", "save:next"]);
});

test("a day with no draft goes back to Opening and says why", async ({ page }) => {
  const why = "I don't see a draft yet - let's start with the opening entry.";
  await stub(page, expensesAnswer(), {
    onRead: (route) => route.fulfill({ status: 409, json: { error: why, to: "opening" } }),
  });
  await enter(page);
  await expect(page).toHaveURL(
    new RegExp(`${BASE}/reports/new/opening\\?transaction_date=${DAY}$`),
  );
  await expect(page.getByRole("heading", { name: "Opening" })).toBeVisible();
  await expect(toast(page, why)).toBeVisible();
});

test("Sales' Save & Next lands here without leaving the app", async ({ page }) => {
  await stub(page, expensesAnswer());
  await page.route(`${API}/reports/sales**`, async (route) => {
    if (route.request().method() === "PUT") {
      await route.fulfill({
        json: {
          draft_id: "d",
          transaction_date: DAY,
          current_section: "expenses",
          completed_sections: ["opening", "sales"],
          next: "expenses",
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        transaction_date: DAY,
        currency_code: "HKD",
        draft: DRAFT,
        methods: [],
        cash_sales: null,
      },
    });
  });
  await enter(page, `${BASE}/reports/new/sale?transaction_date=${DAY}`);
  await page.getByRole("button", { name: "Save & Next" }).click();
  await expect(page).toHaveURL(
    new RegExp(`${BASE}/reports/new/expense\\?transaction_date=${DAY}$`),
  );
  await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// The receipt reader (POST /reports/expenses/extract; components/report/ReceiptReader.tsx)

const SUGGESTIONS = {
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
  amount: { value: "48.80", confidence: 0.97, band: "high", applied: true },
  description: { value: "Copy paper", confidence: 0.4, band: "low", applied: false },
  document_date: { value: DAY, confidence: 0.9, band: "high", applied: true },
  currency: "HKD",
  entity_currency: "HKD",
};

const attachReceipt = (page: Page, name = "taxi.png") =>
  page.getByTestId("expense_files").setInputFiles({ name, mimeType: "image/png", buffer: PNG });
/** The old "Read receipt" press - gone since 2026-11-26 (the user): attaching reads. */
const readButton = (page: Page) => page.getByRole("button", { name: "Read receipt" });

// The owner, 2026-12-02: a small Confirm on each amber suggestion line; Add is refused while any is
// left (the user, 2026-12-07: no "Add anyway"; Go back / Confirm all since 2026-12-09).
test("Confirm keeps an amber suggestion and takes its line; Add is refused for the rest, then adds once", async ({
  page,
}) => {
  let added = 0;
  // an inferred description: it and its account are amber (unsure), amount and supplier teal
  const unsure = {
    ...SUGGESTIONS,
    description: {
      value: "Copy paper",
      confidence: 0.7,
      band: "medium",
      applied: true,
      inferred: true,
    },
  };
  await openWith(page, expensesAnswer(), {
    onExtract: (_req, route) => route.fulfill({ json: { suggestions: unsure, reason: null } }),
    onAdd: async (_req, route) => {
      added += 1;
      await route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 2435 } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await attachReceipt(page);
  const description = page.getByRole("textbox", { name: "Description" });
  await expect(description).toHaveValue("Copy paper");
  // the owner, 2026-12-02: Confirm only where the read is unsure
  await expect(page.getByRole("button", { name: "Confirm the amount" })).toHaveCount(0);

  await page.getByRole("button", { name: "Confirm the description" }).click();
  await expect(page.getByRole("button", { name: "Confirm the description" })).toHaveCount(0);
  await expect(description).toHaveValue("Copy paper");
  await expect(description).toBeFocused();

  await page.getByRole("button", { name: "Add", exact: true }).click();
  const ask = page.getByRole("dialog", { name: /Confirm the suggestions/ });
  await expect(ask).toContainText("Minty filled the account from the receipt");
  await expect(ask.getByRole("button", { name: /anyway/ })).toHaveCount(0);
  await ask.getByRole("button", { name: "Go back" }).click();
  await expect(ask).toHaveCount(0);
  expect(added).toBe(0);
  await expectNoHorizontalScroll(page);

  // Go back put the keyboard on the account, whose list opens on focus; Confirm, pressed with
  // that list open, shuts it (the user, 2026-12-11: it stayed open)
  const account = page.getByRole("combobox", { name: /Account Code/ });
  await expect(account).toBeFocused();
  await page.getByRole("button", { name: "Confirm the account" }).click();
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => added).toBe(1);
});

// Confirm in the Account Code box, pressed straight after the read (the box not focused yet), never
// opens its list.
test("Confirm in the Account Code box leaves its list shut", async ({ page }) => {
  const unsure = {
    ...SUGGESTIONS,
    description: {
      value: "Copy paper",
      confidence: 0.7,
      band: "medium",
      applied: true,
      inferred: true,
    },
  };
  await openWith(page, expensesAnswer(), {
    onExtract: (_req, route) => route.fulfill({ json: { suggestions: unsure, reason: null } }),
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await attachReceipt(page);
  const account = page.getByRole("combobox", { name: /Account Code/ });
  await expect(account).not.toHaveValue("");
  await expect(account).not.toBeFocused();

  await page.getByRole("button", { name: "Confirm the account" }).click();

  await expect(page.getByRole("button", { name: "Confirm the account" })).toHaveCount(0);
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("the receipt reader: the reading cat, then suggestions in the empty fields, marked - nothing saved until Add", async ({
  page,
}) => {
  let answer: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const reads: string[] = [];
  let sent: string | null = null;
  await openWith(page, expensesAnswer(), {
    onExtract: async (req, route) => {
      reads.push(req.postData() ?? "");
      await answered;
      await route.fulfill({ json: { suggestions: SUGGESTIONS, reason: null } });
    },
    onAdd: async (req, route) => {
      sent = req.postData();
      await route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 1283.3 } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  // the user, 2026-11-26: attaching reads it at once - no "Read receipt" button
  await attachReceipt(page);
  await expect(readButton(page)).toHaveCount(0);
  // the reading cat in the drop zone's place, "Minty is reading…" in a person's first day, in a loop
  const notice = page.getByRole("status").filter({ hasText: "Minty is reading your receipt…" });
  await expect(notice).toBeVisible();
  const cat = notice.locator("video");
  await expect(cat).toHaveAttribute("loop", "");
  // a real browser plays it: the WebM or the MP4 was loaded and it is running
  await expect
    .poll(() => cat.evaluate((v: HTMLVideoElement) => v.readyState >= 2 && !v.paused))
    .toBe(true);
  // the card stays usable meanwhile
  await page.getByRole("textbox", { name: "Description" }).fill("Taxi");
  answer();
  await expect(notice).toHaveCount(0);
  expect(reads).toHaveLength(1);
  await expect(readButton(page)).toHaveCount(0);
  expect(reads[0]).toContain('name="receipt"; filename="taxi.png"');

  const amount = page.getByRole("textbox", { name: /Expense Amount/ });
  await expect(amount).toHaveValue("48.80");
  await expect(amount).toHaveAccessibleDescription("AI suggested. Please check.");
  await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveValue("Wellcome");
  const account = page.getByRole("combobox", { name: /Account Code/ });
  await expect(account).toHaveValue("Printing & Stationery");
  await expect(account).toHaveAccessibleDescription("AI suggested. Please check.");
  // the low band and the typed description: never overwritten
  await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue("Taxi");
  // no Clear on a suggestion line (the user, 2026-12-11)
  await expect(page.getByRole("button", { name: /^Clear/ })).toHaveCount(0);
  expect(sent).toBeNull();
  await expectNoHorizontalScroll(page);

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(toast(page, "Expense added successfully!")).toBeVisible();
  const body = sent ?? "";
  for (const [field, value] of [
    ["amount", "48.8"],
    ["description", "Taxi"],
    ["supplier_id", "s-well"],
    ["account_id", "a-461"],
  ])
    expect(body).toContain(`name="${field}"\r\n\r\n${value}\r\n`);
  expect(body).toContain('name="receipt"; filename="taxi.png"');
});

// Owner, 2026-11-19: the caution under the fields once a read filled them, until the line is saved.
const AI_CAUTION = "AI suggestions may be inaccurate."; // one sentence since 2026-11-23 (owner)

for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a read that fills the card shows the caution above Add, gone once added (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) =>
        route.fulfill({ json: { suggestions: SUGGESTIONS, reason: null } }),
      onAdd: (_req, route) =>
        route.fulfill({ status: 201, json: { line: { ...LINE, id: "new" }, total: 1283.3 } }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page);
    await expect(page.getByText(AI_CAUTION)).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("48.80");
    const caution = page.getByText(AI_CAUTION);
    await expect(caution).toBeVisible();
    const add = page.getByRole("button", { name: "Add", exact: true });
    await expect(add).toHaveAccessibleDescription(AI_CAUTION);
    // both measured at the same moment: the page may still be scrolling after the read
    const addHandle = await add.elementHandle();
    expect(
      await caution.evaluate(
        (note, button) =>
          note.getBoundingClientRect().bottom <= button!.getBoundingClientRect().top,
        addHandle,
      ),
    ).toBe(true);
    await expectNoHorizontalScroll(page);
    await caution.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-caution-${size.width}.png` });
    await page.getByRole("textbox", { name: "Description" }).fill("Taxi");
    await add.click();
    await expect(toast(page, "Expense added successfully!")).toBeVisible();
    await expect(page.getByText(AI_CAUTION)).toHaveCount(0);
  });

  // The user, 2026-12-10: the line is "AI suggested. Please check." alone, even beside a "similar"
  // pick whose name the receipt prints differently.
  test(`a supplier picked as similar says the phrase alone (${size.width}px)`, async ({ page }) => {
    await page.setViewportSize(size);
    const read = {
      ...SUGGESTIONS,
      supplier: { ...SUGGESTIONS.supplier, read_name: "惠康 超級市場 Central" },
    };
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) => route.fulfill({ json: { suggestions: read, reason: null } }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page);
    const supplier = page.getByRole("combobox", { name: /Suppliers/ });
    await expect(supplier).toHaveValue("Wellcome");
    await expect(supplier).toHaveAccessibleDescription("AI suggested. Please check.");
    await expect(page.getByText(/The receipt reads "/)).toHaveCount(0);
    const line = page.locator("#expense_contact_suggested");
    await expect(line).toHaveText("AI suggested. Please check.");
    await expectNoHorizontalScroll(page);
    await line.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-read-name-${size.width}.png` });
  });
}

// The user, 2026-11-24: a wrong or poor receipt is warned about, never refused.
for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a tiny photo is called very small the moment it is picked - the browser's own check (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer(), {
      // attaching also reads it (the user, 2026-11-26); the size check is not the AI's
      onExtract: (_req, route) => route.fulfill({ json: { suggestions: null, reason: "timeout" } }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page); // the 1×1 PNG: the real browser check, nothing stood in for
    const line = page.getByText(
      "This photo is very small. Check that it can be read, or attach a larger one.",
    );
    await expect(line).toBeVisible();
    await expectNoHorizontalScroll(page);
    await line.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-photo-small-${size.width}.png` });
  });

  test(`a read that finds a bank payment confirmation fills and warns (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) =>
        route.fulfill({
          json: {
            suggestions: SUGGESTIONS,
            reason: null,
            document_warning: "bank_payment_confirmation",
          },
        }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page, "transfer.png");
    await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("48.80");
    const line = page.getByText(
      "This looks like a bank payment confirmation, not a receipt. Check that you've attached the receipt or invoice before you save.",
    );
    await expect(line).toBeVisible();
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeEnabled();
    await expectNoHorizontalScroll(page);
    await line.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-bank-warning-${size.width}.png` });
  });
}

// The owner's launch decisions, 2026-11-23 (IRD "A Guide to Keeping Business Records").
for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a read outlines an empty description red and the filled amount teal (${size.width}px)`, async ({
    page,
  }) => {
    // the user, 2026-11-25: the description is not mandatory - red is a warning only
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) =>
        route.fulfill({
          json: {
            suggestions: {
              amount: { value: "48.80", confidence: 0, band: "medium", applied: true },
              description: { value: "", confidence: 0, band: "medium", applied: false },
            },
            reason: null,
          },
        }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page, "slip.png");
    const amount = page.getByRole("textbox", { name: /Expense Amount/ });
    await expect(amount).toHaveValue("48.80");
    const description = page.getByRole("textbox", { name: "Description" });
    await expect(description).toHaveClass(/ring-action-danger/);
    await expect(amount).toHaveClass(/ring-border-selected/);
    await expectNoHorizontalScroll(page);
    await description.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-outlines-${size.width}.png` });
  });

  test(`several receipts in one file ask for one at a time (${size.width}px)`, async ({ page }) => {
    await page.setViewportSize(size);
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) =>
        route.fulfill({ json: { suggestions: null, reason: "several_documents" } }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page, "two.png");
    const dialog = page.getByRole("dialog", { name: "More than one receipt" });
    await expect(dialog).toContainText(
      "This file seems to contain more than one receipt. Please upload one receipt per entry.",
    );
    await expectNoHorizontalScroll(page);
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-several-${size.width}.png` });
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("img", { name: "two.png" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("");
  });

  test(`required fields a read left empty are red with their sentence (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const read = { amount: SUGGESTIONS.amount, description: SUGGESTIONS.description };
    await openWith(page, expensesAnswer(), {
      onExtract: (_req, route) => route.fulfill({ json: { suggestions: read, reason: null } }),
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page);
    await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("48.80");
    const supplierLine = page.getByText(
      "The supplier is still empty. Choose a supplier to continue.",
    );
    await expect(supplierLine).toBeVisible();
    await expect(
      page.getByText("The account code is still empty. Choose an account code to continue."),
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Suppliers/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expectNoHorizontalScroll(page);
    await supplierLine.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-red-${size.width}.png` });
  });
}

// Owner, 2026-11-19: a receipt in another currency comes back converted at Frankfurter's rate.

for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a USD receipt fills the converted amount, says how, and Add keeps the rate (${size.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    let read = "";
    let sent = "";
    await openWith(page, expensesAnswer(), {
      onExtract: (req, route) => {
        read = req.postData() ?? "";
        return route.fulfill({
          json: {
            suggestions: {
              ...SUGGESTIONS,
              amount: { value: "96.82", confidence: 0.97, band: "high", applied: true },
              description: { value: "Taxi", confidence: 0.9, band: "high", applied: true },
              currency: "USD",
              entity_currency: "HKD",
              exchange: {
                original_currency: "USD",
                original_amount: "12.34",
                rate: "7.846",
                rate_date: "2026-11-13",
                date_basis: "receipt",
                source: "Frankfurter",
              },
            },
            reason: null,
          },
        });
      },
      onAdd: (req, route) => {
        sent = req.postData() ?? "";
        return route.fulfill({
          status: 201,
          json: { line: { ...LINE, id: "new" }, total: 1283.3 },
        });
      },
    });
    await page.getByRole("button", { name: "Add New Expense" }).click();
    await attachReceipt(page);
    const amount = page.getByRole("textbox", { name: /Expense Amount/ });
    await expect(amount).toHaveValue("96.82");
    expect(read).toContain('name="transaction_date"');
    await expect(amount).toHaveAccessibleDescription(
      "AI suggested. Please check. USD\u00a012.34 converted at 1 USD = 7.85 HKD.",
    );
    const caution = page.getByText(AI_CAUTION, { exact: true });
    await expect(caution).toBeVisible();
    await expectNoHorizontalScroll(page);
    await amount.scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS)
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/pc-fx-${size.width}.png` });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(toast(page, "Expense added successfully!")).toBeVisible();
    for (const [field, value] of [
      ["amount", "96.82"],
      ["original_currency", "USD"],
      ["exchange_rate", "7.846"],
      ["exchange_rate_source", "Frankfurter"],
    ])
      expect(sent).toContain(`name="${field}"\r\n\r\n${value}\r\n`);
  });
}

test("the reader offers a different reading and an unknown supplier, and changes nothing by itself", async ({
  page,
}) => {
  let created = 0;
  await openWith(page, expensesAnswer(), {
    onExtract: (_req, route) =>
      route.fulfill({
        json: {
          suggestions: {
            ...SUGGESTIONS,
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
        },
      }),
    onSupplier: async (_body, route) => {
      created += 1;
      await route.fulfill({ status: 201, json: { id: "s-kwok", name: "Kwok Transport" } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const amount = page.getByRole("textbox", { name: /Expense Amount/ });
  await amount.fill("45");
  await attachReceipt(page);
  await expect(page.getByText(/^The receipt reads HKD.48\.80, not HKD.45\.00\.$/)).toBeVisible();
  await page.getByRole("button", { name: "Use the value from the receipt" }).click();
  await expect(amount).toHaveValue("48.80");

  // owner, 2026-11-23: the name goes straight into the Suppliers box - no Add button; the box's own
  // "+ Add" makes it a supplier, and nothing is created until the person does
  const supplierBox = page.getByRole("combobox", { name: /Suppliers/ });
  await expect(supplierBox).toHaveValue("Kwok Transport");
  await expect(page.getByRole("button", { name: /as a new supplier/ })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await supplierBox.click();
  await page.getByText("+ Add 'Kwok Transport' as a new contact").click();
  await expect(page.getByRole("textbox", { name: /New Contact/ })).toHaveValue("Kwok Transport");
  expect(created).toBe(0);
});

test("the reader switched off on the API offers no button and reads nothing", async ({ page }) => {
  let reads = 0;
  await openWith(page, expensesAnswer({ reader: { enabled: false } }), {
    onExtract: async (_req, route) => {
      reads += 1;
      await route.fulfill({ json: READER_OFF });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await attachReceipt(page);
  await expect(page.getByRole("img", { name: "taxi.png" })).toBeVisible();
  await expect(readButton(page)).toHaveCount(0);
  expect(reads).toBe(0);
});

test("a reader switched off since the page loaded says nothing and is not offered again", async ({
  page,
}) => {
  let reads = 0;
  await openWith(page, expensesAnswer(), {
    onExtract: async (_req, route) => {
      reads += 1;
      await route.fulfill({ json: READER_OFF });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  await attachReceipt(page, "one.png");
  await expect.poll(() => reads).toBe(1);
  await expect(page.getByText("Minty is reading your receipt…")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("");
  await attachReceipt(page, "two.png");
  await expect(page.getByRole("button", { name: "Remove two.png" })).toBeVisible();
  await expect(readButton(page)).toHaveCount(0);
  expect(reads).toBe(1);
});

// A started read that fails says why, with Try again twice and Fill in manually (the user,
// 2026-11-26; before, one quiet line for every case).
test("a reader that fails says why, offers Try again in its message, and Add still works", async ({
  page,
}) => {
  await openWith(page, expensesAnswer(), {
    onExtract: (_req, route) =>
      route.fulfill({ status: 500, json: { error: "Something went wrong on our side." } }),
  });
  await fillAdd(page);
  await expect(page.getByText("Minty is reading your receipt…")).toHaveCount(0);
  await expect(
    page.getByText("Minty couldn't read this receipt. Please try again or fill in the details."),
  ).toBeVisible();
  // the message carries the tries; the Read receipt press does not come back
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(readButton(page)).toHaveCount(0);
  await expect(page.locator("[data-toast-type]")).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(toast(page, "Expense added successfully!")).toBeVisible();
});

test("the page reloads with no console error", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await openWith(page, expensesAnswer());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "General Expenses, HKD 1,200.50" }).click();
  await expect(
    page.getByRole("dialog", { name: "Expense Details" }).getByRole("img", { name: "milk.png" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("the company's AI allowance: nothing shown while there is room; used up, a receipt is taken but not read, with the reason", async ({
  page,
}) => {
  const reads: string[] = [];
  const open = {
    enabled: true,
    reads_used: null,
    reads_limit: null,
    reads_left: null,
    percent_left: 80,
    blocked: false,
    resumes_at: null,
  };
  await openWith(page, expensesAnswer({ reader: open }), {
    onExtract: async (req, route) => {
      reads.push(req.postData() ?? "");
      await route.fulfill({
        json: {
          suggestions: SUGGESTIONS,
          reason: null,
          reader: { ...open, percent_left: 0, blocked: true },
        },
      });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  // attaching reads it (the user, 2026-11-26), and nothing says how much is left
  await attachReceipt(page);
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("48.80");
  await expect(page.getByText(/AI allowance left/)).toHaveCount(0);
  await page.screenshot({
    path: `test-results/ai-reads-left-${page.viewportSize()?.width}.png`,
    fullPage: true,
  });
  // the read used the last one: the reason shows
  const usedUp = "Your entity has used its AI allowance. Fill in the details yourself.";
  await expect(page.getByText(usedUp)).toBeVisible();
  // a new receipt is taken, not read, the reason still beside it
  await attachReceipt(page, "second.png");
  await expect(page.getByRole("button", { name: "Remove second.png" })).toBeVisible();
  await expect(page.getByText(usedUp)).toBeVisible();
  expect(reads).toHaveLength(1);
  await page.screenshot({
    path: `test-results/ai-reads-used-up-${page.viewportSize()?.width}.png`,
    fullPage: true,
  });
});

// An iPhone HEIC (the user, 2026-11-24): stored as it is. Chromium can't draw HEIC, so a picked
// one shows its name, and a saved one is fetched again as a JPEG the API makes on the fly.
const HEIC = readFileSync("e2e/fixtures/tiny.heic");
const JPEG = readFileSync("e2e/fixtures/tiny.jpg");

test("an iPhone HEIC receipt is taken as it is and shown as a JPEG where the browser can't draw it", async ({
  page,
}) => {
  const asked: string[] = [];
  const heicLine = {
    ...LINE,
    receipts: [{ id: "r1", name: "IMG_1.HEIC", mime_type: "image/heic" }],
  };
  await stub(page, expensesAnswer({ lines: [heicLine, BARE_LINE] }));
  await page.route(`${API}/expense-lines/*/receipts/**`, (route) => {
    const url = route.request().url();
    asked.push(url);
    return url.includes("as=jpeg")
      ? route.fulfill({ body: JPEG, contentType: "image/jpeg" })
      : route.fulfill({ body: HEIC, contentType: "image/heic" });
  });
  await enter(page);

  // saved: the HEIC first, then - Chromium can't draw it - the JPEG made on the fly
  await page.getByRole("button", { name: "General Expenses, HKD 1,200.50" }).click();
  const dialog = page.getByRole("dialog", { name: "Expense Details" });
  const thumb = dialog.getByRole("img", { name: "IMG_1.HEIC" });
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  // (React's development mode runs the effect twice, so each may be asked twice)
  expect([...new Set(asked.map((url) => new URL(url).search))]).toEqual(["", "?as=jpeg"]);
  await expectNoHorizontalScroll(page);
  await dialog.getByRole("button", { name: "Close" }).click();

  // picked: the phone's chooser is offered images and PDF (its camera too), JPEG first
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const picker = page.getByTestId("expense_files");
  await expect(picker).toHaveAttribute(
    "accept",
    /^image\/jpeg,image\/png,application\/pdf,image\/heic/,
  );
  await expect(picker).not.toHaveAttribute("capture");
  await expect(page.getByText(/PDF, JPG, PNG, HEIC up to 10MB/)).toBeVisible();
  await picker.setInputFiles({ name: "IMG_2.HEIC", mimeType: "image/heic", buffer: HEIC });
  await expect(page.getByRole("button", { name: "Remove IMG_2.HEIC" })).toBeVisible();
  await expect(page.getByText("This photo can be viewed once it's saved.")).toBeVisible();
  await expect(toast(page, /I can take/)).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

// The user, 2026-12-10: no "Read with Minty" button (2026-12-07's); the box says Beta, and the
// receipt picked through it is read at once.
test("the upload box says Beta, has no Read with Minty button, and reads what is picked", async ({
  page,
}) => {
  const reads: string[] = [];
  await openWith(page, expensesAnswer(), {
    onExtract: (req, route) => {
      reads.push(req.postData() ?? "");
      return route.fulfill({ json: { suggestions: SUGGESTIONS, reason: null } });
    },
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const box = page.getByRole("button", { name: /Receipt\/Document/ });
  await expect(box.getByText("Beta")).toBeVisible();
  await expect(page.getByRole("button", { name: "Read with Minty" })).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await box.click();
  await (await chooser).setFiles({ name: "taxi.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("textbox", { name: /Expense Amount/ })).toHaveValue("48.80");
  expect(reads).toHaveLength(1);
  await expectNoHorizontalScroll(page);
});

// The user, 2026-12-07: Minty scans in the preview's place for at least 3 s, the attachment field
// hidden meanwhile; an answer that comes back at once fills the fields only as the scan ends.
test("Minty scans in the preview's place for at least 3 seconds, then the fields fill", async ({
  page,
}) => {
  await openWith(page, expensesAnswer(), {
    onExtract: (_req, route) => route.fulfill({ json: { suggestions: SUGGESTIONS, reason: null } }),
  });
  await page.getByRole("button", { name: "Add New Expense" }).click();
  const started = Date.now();
  await attachReceipt(page);
  const scan = page.getByRole("status").filter({ hasText: "Minty is reading your receipt…" });
  await expect(scan).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove taxi.png" })).toHaveCount(0);
  await expect(page.getByTestId("file-preview-scroll")).toHaveCount(0);
  const amount = page.getByRole("textbox", { name: /Expense Amount/ });
  await expect(amount).toHaveValue("48.80", { timeout: 8000 });
  expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
  await expect(scan).toHaveCount(0);
  await expect(page.getByTestId("file-preview-scroll")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove taxi.png" })).toBeVisible();
});
