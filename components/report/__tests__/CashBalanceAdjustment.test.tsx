// The summary's Cash Balance (components/report/ReportSummary.tsx) with the Cash Count's Adjustment
// (owner, 2026-12-07): a deposit corrected after submit. The till the API sends (`counted`) already
// includes it; Show more splits it into the counted notes, the Adjustment and the safebox, and the
// Adjustment shows only when the deposit was changed.

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReportSummary } from "@/components/report/ReportSummary";

const show = (cash: { counted: number; deposit_correction?: number | null }) =>
  render(
    <ReportSummary
      code="HKD"
      sales={{ methods: [], cash: 0, total: 0, groups: "electronic_delivery" }}
      yesterday={null}
      history={null}
      lines={[]}
      cash={{ ...cash, safe_box: 0, difference: { amount: 0, kind: "none", reason: "" } }}
    />,
  );

const breakdown = () => {
  fireEvent.click(document.querySelector('button[aria-controls="cash_breakdown"]')!);
  return within(document.getElementById("cash_breakdown")!);
};

describe("the Cash Balance's Adjustment", () => {
  it("+: the 500 kept back from the bank is in the till", () => {
    show({ counted: 1500, deposit_correction: 500 });
    expect(screen.getByText("1,500.00")).toBeInTheDocument();
    const rows = breakdown();
    expect(rows.getByText("Cash Till Balance").nextSibling).toHaveTextContent("1,000.00");
    expect(rows.getByText("Adjustment").nextSibling).toHaveTextContent("+500.00");
  });

  it("-: the 500 more taken to the bank left the till", () => {
    show({ counted: 500, deposit_correction: -500 });
    const rows = breakdown();
    expect(rows.getByText("Cash Till Balance").nextSibling).toHaveTextContent("1,000.00");
    expect(rows.getByText("Adjustment").nextSibling).toHaveTextContent("-500.00");
  });

  it("shows only when the deposit was changed", () => {
    show({ counted: 1000, deposit_correction: null });
    expect(breakdown().queryByText("Adjustment")).not.toBeInTheDocument();
  });
});
