"use client";

import { useState } from "react";

import {
  dayState,
  isClickable,
  isToday,
  selectedDay,
  type DayState,
  type Home,
} from "@/lib/dashboard";
import {
  formatDay,
  formatMonth,
  monthGrid,
  monthOf,
  shiftMonth,
  WEEKDAY_HEADINGS,
} from "@/lib/dates";

const CELL =
  "calendar-day flex h-10 items-center justify-center rounded-flask-lg py-2 text-center text-sm";

/** A day's look by state (the user, 2026-12-07: soft status colours, readable numbers). */
const LOOK: Record<DayState, string> = {
  submitted:
    "cursor-pointer bg-flask-cal-submitted font-medium text-flask-cal-submitted-ink hover:bg-flask-cal-submitted/80",
  missing:
    "cursor-pointer bg-flask-cal-missing font-medium text-flask-cal-missing-ink hover:bg-flask-cal-missing/80",
  open: "cursor-pointer text-flask-gray-500 hover:bg-flask-hover",
  idle: "text-flask-gray-400",
};
/** The report on screen: a teal outline over the day's own colour, which keeps its status. */
const SELECTED = "ring-2 ring-inset ring-flask-selected-edge";
/** Today: a quiet marker - a bold number with a teal dot under it - never a legend item. */
const TODAY =
  "relative font-bold after:absolute after:bottom-1 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-flask-link after:content-['']";
const SAY: Record<DayState, string> = {
  submitted: "submitted",
  missing: "not submitted",
  open: "",
  idle: "",
};

/**
 * Flask's "Report Calendar": the heading, the month bar (grey, ‹ month year ›), a white grid of 42
 * days with the weekday row, and the legend in a grey bar. Submitted soft green, Not Submitted soft
 * red, the report on screen outlined teal ("Selected"), today a bold number with a dot (2026-12-07).
 */
export function ReportCalendar({
  home,
  selected,
  onPick,
}: {
  home: Home;
  selected: string | null;
  onPick: (day: string) => void;
}) {
  // Opens on the picked day, else the draft Continue Report resumes (owner, 2026-11-18), else today.
  const [shown, setShown] = useState(() =>
    monthOf(selected ?? (home.draft ? home.draft_date : null) ?? home.server_today),
  );
  const grid = monthGrid(shown.year, shown.month);
  // "Selected": the day clicked, else the open draft Daily Report Progress shows
  const onScreen = selectedDay(home, selected);

  return (
    <div className="report_calendar_section">
      <div className="mb-4">
        <h2 id="calendar-title" className="text-lg font-semibold text-flask-gray-900">
          Report Calendar
        </h2>
      </div>

      <div className="rounded-flask-lg bg-flask-gray-50 px-4 py-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setShown(shiftMonth(shown.year, shown.month, -1))}
            className="rounded-flask-lg p-2 transition-colors hover:bg-flask-gray-200"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M10 12L6 8L10 4"
                className="stroke-flask-gray-500"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <div
            className="text-center text-lg font-semibold text-flask-gray-700"
            aria-live="polite"
            onDoubleClick={() => setShown(monthOf(home.server_today))}
          >
            {formatMonth(shown.year, shown.month)}
          </div>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setShown(shiftMonth(shown.year, shown.month, 1))}
            className="rounded-flask-lg p-2 transition-colors hover:bg-flask-gray-200"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M6 4L10 8L6 12"
                className="stroke-flask-gray-500"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>

      <div className="rounded-flask-lg bg-flask-white p-4">
        <div className="mb-2 grid grid-cols-7 gap-1" aria-hidden="true">
          {WEEKDAY_HEADINGS.map((d) => (
            <div key={d} className="py-2 text-center text-xs font-semibold text-flask-gray-600">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {grid.map(({ iso, inMonth }) => {
            const number = Number(iso.slice(8));
            if (!inMonth) {
              return (
                <div key={iso} aria-hidden="true" className={`${CELL} text-flask-disabled`}>
                  {number}
                </div>
              );
            }
            const state = dayState(home, iso);
            const today = isToday(home, iso);
            const look = [
              LOOK[state],
              // an unreported today reads in the page's ink, not the quiet grey
              today ? `${TODAY}${state === "open" ? " text-flask-gray-900" : ""}` : "",
              iso === onScreen ? SELECTED : "",
            ].join(" ");
            const said = [SAY[state], today ? "today" : ""].filter(Boolean).join(", ");
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={iso === onScreen}
                disabled={!isClickable(home, iso)}
                onClick={() => onPick(iso)}
                aria-label={`${formatDay(iso)}${said ? `, ${said}` : ""}`}
                className={`${CELL} ${look} disabled:cursor-default`}
              >
                {number}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4">
        <div className="rounded-flask-lg bg-flask-gray-50 px-4 py-3">
          <div className="flex flex-wrap justify-center gap-2 text-xs sm:gap-4">
            <div className="flex items-center gap-1 sm:gap-2">
              <div className="h-3 w-3 rounded-full bg-flask-cal-submitted ring-1 ring-flask-cal-submitted-ink sm:h-4 sm:w-4" />
              <span className="text-flask-gray-700">Submitted</span>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <div className="h-3 w-3 rounded-full bg-flask-cal-missing ring-1 ring-flask-cal-missing-ink sm:h-4 sm:w-4" />
              <span className="text-flask-gray-700">Not Submitted</span>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <div className="h-3 w-3 rounded-full ring-2 ring-inset ring-flask-selected-edge sm:h-4 sm:w-4" />
              <span className="text-flask-gray-700">Selected</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
