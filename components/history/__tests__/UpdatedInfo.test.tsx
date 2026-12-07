// Report History's Updated badge (i) (owner, 2026-12-07): a bubble saying what changed since the
// report was published - hover on a computer, tap on a phone - and to publish it again.

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { UpdatedInfo } from "@/components/history/UpdatedInfo";

const changes = {
  items: [
    {
      text: "Bank Deposit HKD 1,000.00 → HKD 500.00 (Adjustment +500.00)",
      by: "Jayden",
      at: "2026-05-05T10:32:00+08:00",
    },
    { text: "Difference reason changed", by: null, at: null },
  ],
  more: 2,
};

const button = () => screen.getByRole("button", { name: "What changed since publishing" });

describe("the Updated badge's (i)", () => {
  it("is closed until asked", () => {
    render(<UpdatedInfo changes={changes} />);
    expect(button()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Difference reason changed")).not.toBeInTheDocument();
  });

  it("a tap opens it: each change with who and when, how many more, and what to do", () => {
    render(<UpdatedInfo changes={changes} />);
    fireEvent.click(button());

    expect(button()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Changed since it was published to Xero")).toBeInTheDocument();
    // the page draws non-breaking spaces; Testing Library reads them as plain spaces
    expect(
      screen.getByText("Bank Deposit HKD 1,000.00 → HKD 500.00 (Adjustment +500.00)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Jayden, 05 May 2026 10:32")).toBeInTheDocument();
    expect(screen.getByText("Difference reason changed")).toBeInTheDocument();
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
    expect(screen.getByText("Publish it again so Xero matches.")).toBeInTheDocument();
  });

  it("a second tap, Escape or a tap elsewhere closes it", () => {
    render(<UpdatedInfo changes={changes} />);
    fireEvent.click(button());
    fireEvent.click(button());
    expect(button()).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(button());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button()).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(button());
    fireEvent.mouseDown(document.body);
    expect(button()).toHaveAttribute("aria-expanded", "false");
  });

  it("a mouse over it opens it and leaving closes it", () => {
    render(<UpdatedInfo changes={changes} />);
    fireEvent.mouseEnter(button().parentElement!);
    expect(button()).toHaveAttribute("aria-expanded", "true");
    fireEvent.mouseLeave(button().parentElement!);
    expect(button()).toHaveAttribute("aria-expanded", "false");
  });

  it("with no changes recorded it still says to publish again", () => {
    render(<UpdatedInfo changes={{ items: [], more: 0 }} />);
    fireEvent.click(button());
    expect(screen.getByText("Publish it again so Xero matches.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
