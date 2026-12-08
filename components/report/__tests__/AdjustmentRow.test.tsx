// The Cash Count calculator's row for a deposit corrected after submit (components/report/CashCountStep.tsx),
// worded "Adjusted bank deposit" (user, 2026-12-08); drawn in both calculators, only when the deposit changed.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AdjustmentRow } from "@/components/report/CashCountStep";

describe("the calculator's Adjusted bank deposit row", () => {
  it("is labelled Adjusted bank deposit, with the signed amount", () => {
    render(<AdjustmentRow adjustment={50} code="HKD" />);
    expect(screen.getByLabelText("Adjusted bank deposit")).toHaveTextContent("+50.00");
    expect(screen.queryByText("Adjustment")).not.toBeInTheDocument();
  });

  it("shows nothing when the deposit was never changed", () => {
    const { container } = render(<AdjustmentRow adjustment={null} code="HKD" />);
    expect(container).toBeEmptyDOMElement();
  });
});
