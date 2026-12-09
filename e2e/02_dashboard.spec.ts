// The dashboard (components/dashboard, Flask's look exactly), against a STUBBED Petty Cash API:
// every state Flask's dashboard had - a draft, a deposit to confirm, days not submitted, setup
// required - without a database. Needs only `npm run dev`. Navigations into the report pages are
// caught and answered here (their own specs cover them), so the spec reads where the app went.

import { expect, test, type Page, type Route } from "@playwright/test";

import { companyRef } from "./companyRef";
import {
  expectHubHandoff,
  expectNoHorizontalScroll,
  landingAddress,
  mintModuleToken,
} from "./helpers";

const ENTITY = "3d65f186-5ba1-4bf7-a1b0-cc64a113eb5c";
const NAME = "E2E Petty Cash Shop";
const HOME_PATH = `/entity/${companyRef(ENTITY, NAME)}/petty-cash`;
const TODAY = "2026-10-14";

type Json = Record<string, unknown>;

function homeAnswer(over: Json = {}): Json {
  return {
    server_today: TODAY,
    user_count: 1,
    currency_code: "HKD",
    latest: {
      date: "2026-10-13",
      closing_balance: 1250.5,
      deposit: 300,
      deposit_bank_name: "HSBC Current",
      deposit_bank_number: "***-123",
      deposit_correction_missing_settings: [],
      can_correct_deposit: true,
      submitter_first_name: "Olive",
    },
    draft: null,
    draft_date: null,
    start_date: null,
    published: {
      "2026-10-10": {
        id: "a",
        closing_balance: 900,
        bank_deposit: 0,
        xero_integrated: true,
        submitter_first_name: "Olive",
      },
      "2026-10-13": {
        id: "b",
        closing_balance: 1250.5,
        bank_deposit: 300,
        xero_integrated: true,
        submitter_first_name: "Olive",
      },
    },
    today_has_report: false,
    today_is_latest_report: false,
    xero_settings: { complete: true, missing: [] },
    permissions: { read_only: false, correct_deposit: true },
    ...over,
  };
}

async function enterWith(
  page: Page,
  home: Json,
  onCorrection?: (body: Json, route: Route) => Promise<void>,
) {
  await page.route("**/api/petty-cash/v1/companies/*/home", (route) =>
    route.fulfill({ json: home }),
  );
  await page.route("**/api/me/profile**", (route) =>
    route.fulfill({ json: { user: { name: "Tess Tester", initials: "TT" } } }),
  );
  if (onCorrection) {
    await page.route("**/api/petty-cash/v1/companies/*/deposit-correction", async (route) => {
      await onCorrection(route.request().postDataJSON() as Json, route);
    });
  }
  // the wizard's and a report's pages: caught, so the spec can read where the app went.
  await page.route(/\/entity\/[^/]+\/petty-cash\/reports\//, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Report page</title><p>Report page</p>",
    }),
  );
  const token = mintModuleToken({
    secret: "stub",
    userId: "u",
    entityId: ENTITY,
    entityName: NAME,
  });
  await page.goto(
    await landingAddress(page, token, { entity_id: ENTITY, entity_name: NAME, next: HOME_PATH }),
  );
  await expect(page.getByRole("heading", { name: "Report Calendar" })).toBeVisible();
}

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-toast-type]").filter({ hasText: text });

test("the page loads with no console error - a hydration mismatch included", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await enterWith(page, homeAnswer());
  // Arriving through /landing renders the page in the browser only; a reload is a full server
  // render that the browser then hydrates - where a mismatch shows (the cookie is set by now).
  await page.reload();
  await expect(page.getByRole("heading", { name: "Report Calendar" })).toBeVisible();
  // the main page has no way back (as Payment Request's list, 2026-11-27); the menu is there
  await expect(page.getByRole("link", { name: /Back/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();
  // My Profile is switched off for now (the user, 2026-12-09; MY_PROFILE_ON in
  // components/ui/SidebarShell.tsx): no door opens it, and the initials are just the person.
  await expect(page.getByRole("link", { name: "My Profile" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /My Profile/ })).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("img", { name: "Tess Tester" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Select Entity" })).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});

test("every app's header: the page's name (no Back on the main page), the company, the initials, the menu", async ({
  page,
}) => {
  await enterWith(page, homeAnswer());
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("link", { name: /Back/ })).toHaveCount(0);
  await expect(bar.getByRole("heading", { level: 1, name: "Petty Cash" })).toBeVisible();
  await expect(bar.getByText(NAME)).toBeVisible();
  // the bar spans the window, not the centred column
  const box = await bar.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.width).toBe(page.viewportSize()?.width);
  // the initials are just the person while My Profile is switched off (the user, 2026-12-09)
  await expect(bar.getByRole("img", { name: "Tess Tester" })).toHaveText("TT");
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();
  await expect(page.getByText("1 user", { exact: true })).toBeVisible();
});

test("Quick Actions count the company's people", async ({ page }) => {
  await enterWith(page, homeAnswer({ user_count: 3 }));
  await expect(page.getByText("3 users", { exact: true })).toBeVisible();
});

test("a deposit yesterday is confirmed before today's report, and a change is sent", async ({
  page,
}) => {
  let sent: Json | null = null;
  await enterWith(page, homeAnswer(), async (body, route) => {
    sent = body;
    await route.fulfill({
      json: { status: "success", message: "ok", next_transaction_date: TODAY },
    });
  });

  await expect(page.getByText("HKD 1,250.50")).toBeVisible();
  await expect(page.getByRole("button", { name: "12 Oct 2026, not submitted" })).toBeVisible();

  await page.getByRole("button", { name: "Start New Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Before You Start" });
  await expect(dialog).toContainText("Previous report submitted by Olive");
  await expect(dialog).toContainText("HKD 300.00");
  await expect(dialog).toContainText("HSBC Current (***-123)");
  await expect(dialog).toContainText("13 Oct 2026");

  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(toast(page, "Please select a confirmation option")).toBeVisible();

  await dialog.getByText("No, there was a change in the amount").click();
  await expect(dialog).toContainText("will be reversed.");
  await dialog.getByRole("button", { name: "Proceed" }).click();

  const amount = page.getByRole("dialog", { name: "Deposit to Bank" });
  const field = amount.getByRole("textbox", { name: /Deposit Amount/ });
  // commas as it is typed; the third place is refused, not cut
  await field.pressSequentially("1250.555");
  await expect(field).toHaveValue("1,250.55");
  await field.fill("250.5");
  await field.blur();
  await expect(field).toHaveValue("250.50");
  await amount.getByRole("button", { name: "Proceed" }).click();

  await expect(page).toHaveURL(/\/petty-cash\/reports\/new\/opening\?transaction_date=2026-10-14/);
  expect(sent).toEqual({ kind: "change", date: "2026-10-13", amount: 250.5 });
});

test("an empty deposit amount is refused, never sent as 0", async ({ page }) => {
  let sent: Json | null = null;
  await enterWith(page, homeAnswer(), async (body, route) => {
    sent = body;
    await route.fulfill({
      json: { status: "success", message: "ok", next_transaction_date: TODAY },
    });
  });
  await page.getByRole("button", { name: "Start New Report" }).click();
  const confirm = page.getByRole("dialog", { name: "Before You Start" });
  await confirm.getByText("No, there was a change in the amount").click();
  await confirm.getByRole("button", { name: "Proceed" }).click();

  const dialog = page.getByRole("dialog", { name: "Deposit to Bank" });
  const field = dialog.getByRole("textbox", { name: /Deposit Amount/ });
  // untouched, the field is not painted red
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(
    dialog.getByText("The deposit amount is still empty. Add the amount to continue."),
  ).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toBeFocused();
  expect(sent).toBeNull();

  // typing clears the message at once; a 0 typed on purpose still goes through
  await field.pressSequentially("0");
  await expect(
    dialog.getByText("The deposit amount is still empty. Add the amount to continue."),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect.poll(() => sent).toEqual({ kind: "change", date: "2026-10-13", amount: 0 });
});

test("a deposit higher than the previous one is sent: the API checks the cash on hand (2026-12-07)", async ({
  page,
}) => {
  let sent: Json | null = null;
  await enterWith(page, homeAnswer(), async (body, route) => {
    sent = body;
    await route.fulfill({
      status: 400,
      json: {
        error: "The deposit can't be more than the cash on hand. Enter HKD 1,000.00 or less.",
      },
    });
  });
  await page.getByRole("button", { name: "Start New Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Before You Start" });
  await dialog.getByText("No, there was a change in the amount").click();
  await dialog.getByRole("button", { name: "Proceed" }).click();
  const amount = page.getByRole("dialog", { name: "Deposit to Bank" });
  await amount.getByRole("textbox", { name: /Deposit Amount/ }).fill("4000");
  await amount.getByRole("button", { name: "Proceed" }).click();
  await expect.poll(() => sent).toEqual({ kind: "change", date: "2026-10-13", amount: 4000 });
  await expect(
    toast(page, "The deposit can't be more than the cash on hand. Enter HKD 1,000.00 or less."),
  ).toBeVisible();
  await expect(amount).toBeVisible(); // still there, to fix the amount
});

test("a refused correction is said in a toast", async ({ page }) => {
  await enterWith(page, homeAnswer(), async (_body, route) => {
    await route.fulfill({
      status: 409,
      json: { error: "Configure the Deposit Bank Account first." },
    });
  });
  await page.getByRole("button", { name: "Start New Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Before You Start" });
  await dialog.getByText("No, there was no deposit").click();
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(toast(page, "Configure the Deposit Bank Account first.")).toBeVisible();
});

test("a deposit the company cannot correct offers only 'as stated'", async ({ page }) => {
  await enterWith(
    page,
    homeAnswer({
      latest: {
        ...(homeAnswer().latest as Json),
        deposit_correction_missing_settings: ["Deposit Bank Account"],
        can_correct_deposit: false,
      },
    }),
  );
  await page.getByRole("button", { name: "Start New Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Before You Start" });
  await expect(dialog).toContainText("Deposit cannot be corrected");
  // the hub's Petty Cash Settings tab (in minty-web since 2026-11-10)
  await expectHubHandoff(
    dialog.getByRole("link", { name: "Settings → Petty Cash" }),
    `/entity/${companyRef(ENTITY, NAME)}/settings/petty-cash`,
    ENTITY,
  );
  await expect(dialog.getByRole("radio", { name: "No, there was no deposit" })).toBeDisabled();
  await dialog.getByText("Yes, amount deposited as stated").click();
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(page).toHaveURL(/new\/opening\?transaction_date=2026-10-14/);
});

test("after a skipped day, the page opens on it and Start New Report starts it", async ({
  page,
}) => {
  await enterWith(
    page,
    homeAnswer({
      published: {
        "2026-10-12": {
          id: "x",
          closing_balance: 5,
          bank_deposit: 0,
          xero_integrated: false,
          submitter_first_name: null,
        },
      },
    }),
  );
  // the 13th - the day after the last submitted report - is picked, and the summary names it
  await expect(page.getByRole("button", { name: /^13 Oct 2026/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("Report in Progress").locator("..")).toContainText("13 Oct 2026");
  // today still waits for it
  await page.getByRole("button", { name: /^14 Oct 2026/ }).click();
  await expect(
    toast(page, "The previous report needs finishing before today's. Shall we do that first?"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start New Report" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname + url.search === `${HOME_PATH}/reports/new/opening?transaction_date=2026-10-13`,
  );
});

test("a new company's first report opens on its onboarding start date, and nothing before it", async ({
  page,
}) => {
  await enterWith(
    page,
    homeAnswer({
      latest: {
        ...(homeAnswer().latest as Json),
        date: null,
        closing_balance: 0,
        deposit: 0,
        deposit_bank_name: "No deposit",
        deposit_bank_number: "",
      },
      published: {},
      start_date: "2026-09-28",
    }),
  );
  // the calendar opens on the start date's month, with that day picked and the days before it shut
  await expect(page.getByRole("button", { name: "28 Sep 2026" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "27 Sep 2026" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "29 Sep 2026" })).toBeEnabled();
  await page.getByRole("button", { name: "Start New Report" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname + url.search === `${HOME_PATH}/reports/new/opening?transaction_date=2026-09-28`,
  );
});

test("a draft shows its progress and continues where it was left", async ({ page }) => {
  await enterWith(
    page,
    homeAnswer({
      draft: {
        id: "d",
        current_section: "expenses",
        completed_sections: ["opening", "sales"],
        last_edit_seconds: 300,
      },
      draft_date: TODAY,
    }),
  );
  await expect(page.getByText("Pick up where you left off")).toBeVisible();
  await expect(page.getByText("2/6 Complete")).toBeVisible();
  await expect(page.getByText("14 Oct 2026 Wed")).toBeVisible();
  await expect(page.getByText("Last edit 5 mins ago")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start New Report" })).toHaveCount(0);
  // the draft's own step, in this app - never Flask's resume page
  await page.getByRole("button", { name: "Continue Report" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname + url.search === `${HOME_PATH}/reports/new/expense?transaction_date=2026-10-14`,
  );
});

test("a draft with no step yet continues at Opening, in this app", async ({ page }) => {
  await enterWith(
    page,
    homeAnswer({
      draft: { id: "d", current_section: null, completed_sections: [], last_edit_seconds: 60 },
      draft_date: "2026-10-13",
    }),
  );
  await page.getByRole("button", { name: "Continue Report" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname + url.search === `${HOME_PATH}/reports/new/opening?transaction_date=2026-10-13`,
  );
});

test("a submitted day shows its balance and opens its report, in this app", async ({ page }) => {
  // the report's own view (09_submitted_report covers it): only enough of GET /reports/<id> to draw
  await page.route("**/api/petty-cash/v1/companies/*/reports/a", (route) =>
    route.fulfill({
      json: {
        report_id: "a",
        transaction_date: "2026-10-10",
        currency_code: "HKD",
        status: "submitted",
        publishing_status: "completed",
        xero_integrated: true,
        was_published: true,
        sales: { methods: [], cash: 0, total: 0, yesterday_total: null, history: [] },
        expenses: { lines: [], total: 0 },
        cash: { counted: 900, safe_box: 0, difference: { amount: 0, kind: "none", reason: "" } },
        permissions: { edit: false, delete: false, publish: true, share: true },
      },
    }),
  );
  await enterWith(page, homeAnswer());
  await page.getByRole("button", { name: "10 Oct 2026, submitted" }).click();
  await expect(page.getByText("10 Oct 2026")).toBeVisible();
  await expect(page.getByText("HKD 900.00")).toBeVisible();
  await page.getByRole("button", { name: "View Report" }).click();
  await expect(page).toHaveURL(new RegExp(`${HOME_PATH}/reports/a/summary$`));
  await expect(page.getByRole("heading", { name: "Summary", exact: true })).toBeVisible();
});

// 2026-11-03 walk: "Today's report is submitted" stood above "Report in Progress" - nothing was.
test("once today's report is in, the summary names the last submitted report", async ({ page }) => {
  await enterWith(
    page,
    homeAnswer({
      latest: { ...(homeAnswer().latest as Json), date: TODAY, closing_balance: 1500 },
      published: {
        ...(homeAnswer().published as Json),
        [TODAY]: {
          id: "c",
          closing_balance: 1500,
          bank_deposit: 0,
          xero_integrated: false,
          submitter_first_name: "Olive",
        },
      },
      today_has_report: true,
      today_is_latest_report: true,
    }),
  );
  await expect(page.getByText("Today's report is submitted")).toBeVisible();
  await expect(page.getByText("Last Submitted Report")).toBeVisible();
  await expect(page.getByText("Report in Progress")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("missing Xero settings hold the page with the way to set them up", async ({ page }) => {
  await enterWith(
    page,
    homeAnswer({
      xero_settings: { complete: false, missing: ["Main Bank Account", "Cash Sale Contact"] },
    }),
  );
  const dialog = page.getByRole("dialog", { name: "Setup Required" });
  await expect(dialog).toContainText("Main Bank Account");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  // the hub's Petty Cash Settings tab (in minty-web since 2026-11-10)
  await expectHubHandoff(
    dialog.getByRole("link", { name: "Set Up Settings" }),
    `/entity/${companyRef(ENTITY, NAME)}/settings/petty-cash`,
    ENTITY,
  );
});

test('a company with no currency is asked to choose one before any report, and no amount reads "$"', async ({
  page,
}) => {
  await enterWith(page, homeAnswer({ currency_code: null }));
  const dialog = page.getByRole("dialog", { name: "Setup Required" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  // minty-web's General tab, the one place the currency is set (owner, 2026-11-03; General 2026-11-10)
  await expectHubHandoff(
    dialog.getByRole("link", { name: "Choose your entity's currency" }),
    `/entity/${companyRef(ENTITY, NAME)}/settings/general`,
    ENTITY,
  );
  await expect(page.getByText("(No currency selected)").first()).toBeVisible();
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
});

test("read-only access cannot start a report", async ({ page }) => {
  await enterWith(page, homeAnswer({ permissions: { read_only: true, correct_deposit: false } }));
  const start = page.getByRole("button", { name: "Start New Report" });
  await expect(start).toBeDisabled();
  await expect(start).toHaveAttribute("title", "Read-only access");
});

// The starting cash (the user, 2026-11-26): onboarding may skip it, so a company's FIRST report asks
// for the start date and the cash in the box first, saves them, then opens that day's Opening step.
test("a company whose starting cash is not set is asked for it before its first report", async ({
  page,
}) => {
  let saved: Json | null = null;
  await page.route("**/api/petty-cash/v1/companies/*/opening-balance", async (route) => {
    saved = route.request().postDataJSON() as Json;
    await route.fulfill({ json: { start_date: "2026-10-12", opening_balance: 420 } });
  });
  await enterWith(
    page,
    homeAnswer({
      latest: {
        ...(homeAnswer().latest as Json),
        date: null,
        closing_balance: 0,
        deposit: 0,
        deposit_bank_name: "No deposit",
        deposit_bank_number: "",
      },
      published: {},
      start_date: null,
      opening_set: false,
    }),
  );
  await page.getByRole("button", { name: "Start New Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Set your starting cash" });
  await expect(dialog).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expect(dialog.getByLabel("Start date")).toHaveValue(TODAY);

  // an empty amount is refused, never read as 0
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(
    dialog.getByText("The cash in your petty cash box is still empty. Add the amount to continue."),
  ).toBeVisible();
  expect(saved).toBeNull();

  await dialog.getByLabel("Start date").fill("2026-10-12");
  await dialog.getByLabel(/Cash in your petty cash box on that day/).fill("420");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname + url.search === `${HOME_PATH}/reports/new/opening?transaction_date=2026-10-12`,
  );
  expect(saved).toEqual({ start_date: "2026-10-12", opening_balance: 420 });
});
