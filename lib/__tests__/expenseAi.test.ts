import { outlineOf } from "@minty/shared/reader";
import { afterEach, describe, expect, it } from "vitest";

import {
  dateNote,
  edited,
  entryState,
  noteAnswer,
  readerOff,
  readingCopy,
  readSupplier,
  resetReaderLatch,
  SEVERAL_RECEIPTS,
  suggestionsOf,
  usedNote,
  withoutDetectedName,
  withoutSuggestions,
  withSuggestions,
  type Band,
  type ReadField,
  type Suggestions,
} from "@/lib/expenseAi";

const SUPPLIERS = [
  { id: "c1", name: "ParknShop" },
  { id: "c3", name: "Wellcome" },
];
const ACCOUNTS = [
  { id: "a1", code: "429", name: "General Expenses" },
  { id: "a2", code: "461", name: "Printing & Stationery" },
];
const CTX = {
  suppliers: SUPPLIERS,
  accounts: ACCOUNTS,
  code: "HKD",
  day: "2026-10-13",
  canCreateSupplier: true,
};

const read = (value: string, band: Band, applied = band !== "low"): ReadField => ({
  value,
  confidence: band === "high" ? 0.95 : band === "medium" ? 0.7 : 0.3,
  band,
  applied,
});

function answer(band: Band = "high"): Suggestions {
  return {
    amount: read("448.80", band),
    description: read("Courier delivery", band),
    supplier: { ...read("Wellcome", band), contact_id: "c3" },
    account: {
      ...read("461 Printing & Stationery", band),
      account_id: "a2",
      code: "461",
      name: "Printing & Stationery",
    },
    document_date: read("2026-10-12", "high"),
    currency: "HKD",
    entity_currency: "HKD",
  };
}

describe("an answer on an empty card", () => {
  it("fills every applied field, marks each with its band, and says so once", () => {
    const next = withSuggestions(entryState(), answer("high"), CTX);
    expect(next.values).toEqual({
      amount: "448.80",
      description: "Courier delivery",
      supplierText: "Wellcome",
      supplier: { id: "c3", name: "Wellcome" },
      accountText: "Printing & Stationery",
      account: ACCOUNTS[1],
      newSupplier: null,
    });
    expect(next.marks).toEqual({
      amount: "high",
      description: "high",
      supplier: "high",
      account: "high",
    });
    expect(next.notes).toEqual({});
    expect(next.announcement).toBe(
      "Suggestions from the receipt filled 4 fields: amount, description, supplier, account. Please check them before adding.",
    );
  });

  it("marks the medium band for checking - it is filled all the same", () => {
    const next = withSuggestions(entryState(), answer("medium"), CTX);
    expect(next.values.amount).toBe("448.80");
    expect(next.marks.amount).toBe("medium");
  });

  it("never fills the low band: the amount, supplier and account become notes, the description nothing", () => {
    const next = withSuggestions(entryState(), answer("low"), CTX);
    expect(next.values).toEqual(entryState().values);
    expect(next.marks).toEqual({});
    expect(next.notes.amount).toEqual({
      text: "The receipt might read HKD 448.80.",
      fill: { amount: "448.80" },
      band: "low",
    });
    expect(next.notes.supplier?.text).toBe('The receipt might read like "Wellcome".');
    expect(next.notes.account?.text).toBe('The receipt might read like "Printing & Stationery".');
    expect(next.notes.description).toBeUndefined();
    expect(next.announcement).toBe(
      "The receipt reads differently for: amount, supplier, account. Nothing has been changed.",
    );
  });

  it("groups a large amount as the Amount input shows it", () => {
    const next = withSuggestions(entryState(), { amount: read("12345.5", "high") }, CTX);
    expect(next.values.amount).toBe("12,345.50");
  });

  it("reads an amount sent with currency letters, a symbol or spaces as its digits alone", () => {
    const filled = (value: string) =>
      withSuggestions(entryState(), { amount: read(value, "high") }, CTX).values.amount;
    expect(filled("448.80 HKD")).toBe("448.80");
    expect(filled("HKD 448.80")).toBe("448.80");
    expect(filled("HK$1,234.5")).toBe("1,234.50");
    expect(filled(" $ 12345 ")).toBe("12,345.00");
    // nothing to read, or below zero: no suggestion at all
    for (const none of ["HKD", "-12.00", "0.00", "1.2.3"]) expect(filled(none)).toBe("");
  });

  it("chooses a supplier and an account only by an id the company has", () => {
    const next = withSuggestions(
      entryState(),
      {
        supplier: { ...read("Ghost Ltd", "high"), contact_id: "nope" },
        account: { ...read("999 Gone", "high"), account_id: "gone", code: "999", name: "Gone" },
      },
      CTX,
    );
    expect(next.values.supplier).toBeNull();
    expect(next.values.account).toBeNull();
    expect(next.marks).toEqual({});
  });

  it("puts a supplier name that is not on the list straight into the Suppliers box - only for someone who may add one", () => {
    const unknown: Suggestions = {
      supplier: {
        value: "",
        confidence: 0,
        band: "low",
        applied: false,
        contact_id: "",
        detected_name: " Kwok Transport ",
      },
    };
    const next = withSuggestions(entryState(), unknown, CTX);
    // owner, 2026-11-23: filled in the box, no Add button - the box's own "+ Add" makes it
    expect(next.values.supplierText).toBe("Kwok Transport");
    expect(next.values.supplier).toBeNull();
    expect(next.marks.supplier).toBe("medium");
    expect(next.detectedName).toBe("Kwok Transport");
    expect(next.announcement).toBe(
      "Suggestions from the receipt filled 1 field: supplier. Please check them before adding. " +
        "The receipt names a supplier that is not in your list: Kwok Transport. It is in the Suppliers box for you to add or change.",
    );
    expect(withoutDetectedName(next).detectedName).toBeNull();
    const cannot = withSuggestions(entryState(), unknown, { ...CTX, canCreateSupplier: false });
    expect(cannot.detectedName).toBeNull();
    expect(cannot.values.supplierText).toBe("");
  });

  it("with the API's token, the name is a new contact the save adds - for anyone (2026-11-23)", () => {
    const unknown: Suggestions = {
      supplier: {
        value: "",
        confidence: 0,
        band: "medium",
        applied: false,
        contact_id: "",
        detected_name: "Kwok Transport",
        new_supplier_token: "signed",
      },
    };
    for (const canCreateSupplier of [true, false]) {
      const next = withSuggestions(entryState(), unknown, { ...CTX, canCreateSupplier });
      expect(next.values.supplierText).toBe("Kwok Transport");
      expect(next.values.newSupplier).toEqual({ name: "Kwok Transport", token: "signed" });
      expect(readSupplier(next.values)).toEqual({ name: "Kwok Transport", token: "signed" });
      expect(next.marks.supplier).toBe("medium");
      expect(next.announcement).toContain(
        "The receipt names a supplier that is not in your list: Kwok Transport. It is added as a new contact when you save this expense.",
      );
    }
  });

  it("the new contact goes once the box no longer holds its name, or another is picked, or another receipt comes", () => {
    const next = withSuggestions(
      entryState(),
      {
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
      CTX,
    );
    expect(readSupplier({ ...next.values, supplierText: "Kwok" })).toBeNull();
    expect(readSupplier({ ...next.values, supplier: SUPPLIERS[0] })).toBeNull();
    expect(withoutSuggestions(next).values.newSupplier).toBeNull();
  });

  it("adds a far-off receipt date to the announcement, and never blocks anything", () => {
    const s = { ...answer("high"), document_date: read("2026-09-01", "high") };
    expect(withSuggestions(entryState(), s, CTX).announcement).toContain(
      "Note: this receipt is dated 2026-09-01, which is more than a week from the report date.",
    );
    expect(dateNote(read("2026-10-07", "high"), "2026-10-13")).toBe("");
    expect(dateNote(read("2026-10-01", "low"), "2026-10-13")).toBe("");
  });

  it("ignores the currency, as Flask does", () => {
    const s = { ...answer("high"), currency: "USD", entity_currency: "HKD" };
    expect(withSuggestions(entryState(), s, CTX).values.amount).toBe("448.80");
  });
});

describe("the outlines after a read (the user, 2026-11-25)", () => {
  it("a field the read left empty is red - the description too, which is never mandatory", () => {
    const empty = { ...answer("medium"), description: read("", "medium") };
    const next = withSuggestions(entryState(), empty, CTX);
    expect(outlineOf(next, "description")).toBe("empty");
    expect(outlineOf(next, "amount")).toBe("suggested");
    const typed = edited(next, "description", { description: "Courier" });
    expect(outlineOf(typed, "description")).toBeNull();
  });

  it("an inferred description is filled, and it and its account are outlined to check", () => {
    const s = answer("medium");
    const next = withSuggestions(
      entryState(),
      { ...s, description: { ...s.description!, inferred: true } },
      CTX,
    );
    expect(next.values.description).toBe("Courier delivery");
    expect(outlineOf(next, "description")).toBe("check");
    expect(outlineOf(next, "account")).toBe("check");
    expect(outlineOf(next, "supplier")).toBe("suggested");
    expect(outlineOf(next, "amount")).toBe("suggested");
  });

  it("a supplier not on the list is outlined like any suggestion, not to check (the user, 2026-12-10)", () => {
    const next = withSuggestions(
      entryState(),
      {
        ...answer("medium"),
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
      CTX,
    );
    expect(outlineOf(next, "supplier")).toBe("suggested");
    expect(outlineOf(next, "description")).toBe("suggested");
  });

  it("a field the person had filled is theirs: never outlined", () => {
    const mine = { ...entryState().values, description: "Mine" };
    const s = answer("medium");
    const next = withSuggestions(
      entryState(mine),
      { ...s, description: { ...s.description!, inferred: true } },
      CTX,
    );
    expect(outlineOf(next, "description")).toBeNull();
    expect(outlineOf(next, "account")).toBe("check");
  });

  it("several receipts in one file: the user's words", () => {
    expect(SEVERAL_RECEIPTS.text).toBe(
      "This file seems to contain more than one receipt. Please upload one receipt per entry.",
    );
  });
});

describe("never overwriting the person", () => {
  const typed = entryState({
    amount: "44.80",
    description: "Taxi",
    supplierText: "ParknShop",
    supplier: SUPPLIERS[0],
    accountText: "General Expenses",
    account: ACCOUNTS[0],
  });

  it("leaves every filled field alone and offers the receipt's different reading instead", () => {
    const next = withSuggestions(typed, answer("high"), CTX);
    expect(next.values).toEqual(typed.values);
    expect(next.marks).toEqual({});
    expect(next.notes.amount?.text).toBe("The receipt reads HKD 448.80, not HKD 44.80.");
    expect(next.notes.supplier?.text).toBe('The receipt reads like "Wellcome", not "ParknShop".');
    expect(next.notes.account?.text).toBe(
      'The receipt reads more like "Printing & Stationery" than "General Expenses".',
    );
    expect(next.notes.description).toBeUndefined();
  });

  it("counts typed text that was never picked from a list as the person's too", () => {
    const half = entryState({ ...entryState().values, supplierText: "Well", accountText: "Print" });
    const next = withSuggestions(half, answer("high"), CTX);
    expect(next.values.supplierText).toBe("Well");
    expect(next.values.accountText).toBe("Print");
    expect(next.notes.supplier?.text).toBe('The receipt reads like "Wellcome", not "Well".');
    expect(next.notes.account?.text).toBe(
      'The receipt reads more like "Printing & Stationery" than "Print".',
    );
  });

  it("says nothing where the receipt agrees", () => {
    const same = entryState({
      amount: "448.80",
      description: "",
      supplierText: "wellcome",
      supplier: SUPPLIERS[1],
      accountText: "Printing & Stationery",
      account: ACCOUNTS[1],
    });
    expect(withSuggestions(same, answer("high"), CTX).notes).toEqual({});
  });

  it("hedges a low-band disagreement", () => {
    expect(withSuggestions(typed, answer("low"), CTX).notes.amount?.text).toBe(
      "The receipt might read HKD 448.80, not HKD 44.80.",
    );
  });

  it("uses the receipt's reading only on its button, marked as suggested", () => {
    const next = usedNote(withSuggestions(typed, answer("high"), CTX), "supplier");
    expect(next.values.supplier).toEqual(SUPPLIERS[1]);
    expect(next.values.supplierText).toBe("Wellcome");
    expect(next.marks.supplier).toBe("high");
    expect(next.notes.supplier).toBeUndefined();
  });
});

describe("after the answer", () => {
  const filled = () => withSuggestions(entryState(), answer("medium"), CTX);

  it("a field the person changes is theirs: its marking goes, the others stay", () => {
    const next = edited(filled(), "amount", { amount: "450" });
    expect(next.values.amount).toBe("450");
    expect(next.marks).toEqual({ description: "medium", supplier: "medium", account: "medium" });
  });

  it("the same value again (the amount grouped on blur) is no change", () => {
    const state = filled();
    expect(edited(state, "amount", { amount: "448.80" })).toBe(state);
  });

  it("the amount grouped on blur keeps its note - leaving the field to press 'Use' must not withdraw the offer", () => {
    const typed = withSuggestions(
      entryState({ ...entryState().values, amount: "45" }),
      { amount: read("48.80", "high") },
      CTX,
    );
    const blurred = edited(typed, "amount", { amount: "45.00" });
    expect(blurred.values.amount).toBe("45.00");
    expect(blurred.notes.amount?.text).toBe("The receipt reads HKD 48.80, not HKD 45.00.");
    expect(edited(typed, "amount", { amount: "46" }).notes.amount).toBeUndefined();
  });

  it("another receipt takes the old suggestions' values with them - and leaves what the person typed", () => {
    const state = edited(filled(), "description", { description: "Mine" });
    const next = withoutSuggestions(state);
    expect(next.values).toEqual({ ...entryState().values, description: "Mine" });
    expect(next).toMatchObject({ marks: {}, notes: {}, detectedName: null, announcement: "" });
  });

  it("typing a supplier yourself withdraws the offered name", () => {
    const offered = { ...entryState(), detectedName: "Kwok Transport" };
    expect(edited(offered, "supplier", { supplierText: "Kw" }).detectedName).toBeNull();
    expect(edited(offered, "amount", { amount: "5" }).detectedName).toBe("Kwok Transport");
  });
});

describe("the answer and the session latch", () => {
  afterEach(() => {
    resetReaderLatch();
    sessionStorage.clear();
  });

  it("takes suggestions only from an answer that has them", () => {
    expect(suggestionsOf({ suggestions: null, reason: "rate_limited" })).toBeNull();
    expect(suggestionsOf(null)).toBeNull();
    expect(suggestionsOf({ lines: [] })).toBeNull();
    expect(suggestionsOf({ suggestions: { amount: read("1.00", "high") }, reason: null })).toEqual({
      amount: read("1.00", "high"),
    });
  });

  it("switches off for the session on 'disabled' (and 'not_configured'), never on a passing failure", () => {
    expect(readerOff()).toBe(false);
    noteAnswer({ reason: "rate_limited" });
    noteAnswer({ reason: "timeout" });
    noteAnswer(null);
    expect(readerOff()).toBe(false);
    noteAnswer({ reason: "disabled" });
    expect(readerOff()).toBe(true);
    expect(sessionStorage.getItem("minty.pc.receipt-reader")).toBe("off");
  });

  it("holds for the tab's session: a reload still finds it off", () => {
    sessionStorage.setItem("minty.pc.receipt-reader", "off");
    expect(readerOff()).toBe(true);
    sessionStorage.clear();
    noteAnswer({ reason: "not_configured" });
    sessionStorage.clear();
    // the in-memory latch holds even when storage is wiped or blocked
    expect(readerOff()).toBe(true);
  });
});

describe("the copy sent for reading", () => {
  it("is the file itself for a PDF, or where the canvas APIs are missing", async () => {
    const pdf = new File(["%PDF-1.4"], "scan.pdf", { type: "application/pdf" });
    expect(await readingCopy(pdf)).toBe(pdf);
    const png = new File(["x"], "taxi.png", { type: "image/png" });
    expect(await readingCopy(png)).toBe(png);
  });
});

// Owner, 2026-11-23: a converted amount writes its currency and rate after the description.
describe("a receipt in another currency", () => {
  const converted = (over: Partial<Suggestions> = {}): Suggestions => ({
    ...answer("high"),
    amount: read("1345.60", "high"),
    currency: "PHP",
    exchange: {
      original_currency: "PHP",
      original_amount: "10000.00",
      rate: "0.13456",
      rate_date: "2026-11-21",
      date_basis: "receipt",
      source: "Frankfurter",
    },
    ...over,
  });

  it("adds the original amount and the rate after the description (owner, 2026-11-23)", () => {
    const next = withSuggestions(entryState(), converted(), CTX);
    expect(next.values.amount).toBe("1,345.60");
    expect(next.values.description).toBe("Courier delivery (PHP 10,000.00 @ 1 HKD = 7.43 PHP)");
    expect(next.marks.description).toBe("high");
  });

  it("with no description read, the description is the conversion alone", () => {
    const next = withSuggestions(
      entryState(),
      converted({ description: read("", "low", false) }),
      CTX,
    );
    expect(next.values.description).toBe("(PHP 10,000.00 @ 1 HKD = 7.43 PHP)");
    expect(next.marks.description).toBe("medium");
  });

  it("never touches a typed description, and adds nothing when the amount wasn't filled", () => {
    const typed = edited(entryState(), "description", { description: "Mine" });
    expect(withSuggestions(typed, converted(), CTX).values.description).toBe("Mine");
    const amountTyped = edited(entryState(), "amount", { amount: "5" });
    expect(withSuggestions(amountTyped, converted(), CTX).values.description).toBe(
      "Courier delivery",
    );
  });
});

describe("the read a line was filled from (the user, 2026-12-23)", () => {
  it("is found by the suggestions the reader handed over, and only for an answer that had them", async () => {
    const { rememberReadId, readIdOf } = await import("@/lib/expenseAi");
    const suggestions = {} as Parameters<typeof readIdOf>[0];
    const answer = { suggestions, reason: null, read_id: "4f1c0b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f" };
    expect(rememberReadId(answer)).toBe(answer);
    expect(readIdOf(suggestions)).toBe("4f1c0b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f");
    // another answer's suggestions, or one without a read id, name no read
    expect(readIdOf({} as Parameters<typeof readIdOf>[0])).toBeNull();
    const bare = {} as Parameters<typeof readIdOf>[0];
    rememberReadId({ suggestions: bare, reason: null });
    expect(readIdOf(bare)).toBeNull();
    expect(rememberReadId({ suggestions: null, reason: "provider_error" }).suggestions).toBeNull();
  });
});
