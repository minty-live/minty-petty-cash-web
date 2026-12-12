"use client";

import { useState } from "react";

import {
  dayState,
  firstDayNote,
  isClickable,
  isToday,
  monthCounts,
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

/**
 * A day's look by state (the user, 2026-12-07: soft status colours, readable numbers). A clickable
 * day with no report reads in the secondary grey (4.78:1), not the muted one (3.1:1) - the owner,
 * 2026-12-08 - so it stands apart from the shut days.
 */
const LOOK: Record<DayState, string> = {
  submitted:
    "cursor-pointer bg-flask-cal-submitted font-medium text-flask-cal-submitted-ink hover:bg-flask-cal-submitted/80",
  missing:
    "cursor-pointer bg-flask-cal-missing font-medium text-flask-cal-missing-ink hover:bg-flask-cal-missing/80",
  open: "cursor-pointer text-flask-gray-700 hover:bg-flask-hover",
  idle: "text-flask-gray-400",
};
/**
 * The report on screen: a teal outline over the day's own colour, which keeps its status. The link
 * teal (3.35:1 on white) rather than the lighter selected edge (2.0:1) - the owner, 2026-12-08.
 */
const SELECTED = "ring-2 ring-inset ring-flask-link";
/** Today: a quiet marker - a bold number with a teal dot under it - never a legend item. */
const TODAY =
  "relative font-bold after:absolute after:bottom-1 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-flask-link after:content-['']";
const SAY: Record<DayState, string> = {
  submitted: "submitted",
  missing: "not submitted",
  open: "",
  idle: "",
};

/** The header's arrows: outlined squares (Layout E, 2026-12-08). */
const ARROW =
  "inline-flex size-10 shrink-0 items-center justify-center rounded-flask-lg border border-border-default bg-surface-card transition-colors hover:bg-flask-hover";
const PILL = "rounded-full px-3 py-1 text-xs sm:text-sm";
/** The legend's marks are the grid's own: the cells' soft colours and the selected outline. */
const MARK = "inline-block size-3.5 shrink-0 rounded-[4px] sm:size-4";

function Chevron({ back }: { back: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d={back ? "M10 12L6 8L10 4" : "M6 4L10 8L6 12"}
        className="stroke-flask-gray-900"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The Report Calendar (the user, 2026-12-08): today's grid of 42 days - submitted soft green, not
 * submitted soft red, the report on screen outlined teal, today a bold number with a dot, other
 * months greyed - with Layout E's header and legend, in one bordered card on the white page. The
 * header: outlined ‹ › around the month, and under it the month's counts as pills ("N submitted",
 * "N missing", each hidden at 0). The legend: one plain line, Submitted · Missing · Selected. The
 * buttons still say "not submitted" to a screen reader.
 */
export function ReportCalendar({
  home,
  selected,
  onPick,
  settingsHref,
}: {
  home: Home;
  selected: string | null;
  onPick: (day: string) => void;
  /** The hub's Petty Cash Settings, where the start date is changed (the first report's note). */
  settingsHref: string;
}) {
  // Opens on the picked day, else the draft Continue Report resumes (owner, 2026-11-18), else today.
  const [shown, setShown] = useState(() =>
    monthOf(selected ?? (home.draft ? home.draft_date : null) ?? home.server_today),
  );
  const grid = monthGrid(shown.year, shown.month);
  // "Selected": the day clicked, else the open draft Daily Report Progress shows
  const onScreen = selectedDay(home, selected);
  const counts = monthCounts(home, shown.year, shown.month);
  // the first report is the start date's (the user, 2026-12-12): said under the grid
  const note = firstDayNote(home);

  return (
    <div className="report_calendar_section">
      <h2 id="calendar-title" className="mb-4 text-lg font-semibold text-flask-gray-900">
        Report Calendar
      </h2>

      <div className="flex flex-col gap-4 rounded-flask-2xl border border-border-subtle bg-surface-card p-3 sm:p-7">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setShown(shiftMonth(shown.year, shown.month, -1))}
            className={ARROW}
          >
            <Chevron back />
          </button>
          <div className="flex min-w-0 flex-col items-center gap-2">
            <div
              className="text-center text-lg font-semibold text-flask-gray-900 sm:text-xl"
              aria-live="polite"
              onDoubleClick={() => setShown(monthOf(home.server_today))}
            >
              {formatMonth(shown.year, shown.month)}
            </div>
            {counts.submitted || counts.missing ? (
              <div className="flex flex-wrap justify-center gap-1.5">
                {counts.submitted ? (
                  <span className={`${PILL} bg-state-selected text-text-primary`}>
                    {counts.submitted} submitted
                  </span>
                ) : null}
                {counts.missing ? (
                  <span className={`${PILL} bg-status-danger-bg text-status-danger-ink`}>
                    {counts.missing} missing
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setShown(shiftMonth(shown.year, shown.month, 1))}
            className={ARROW}
          >
            <Chevron back={false} />
          </button>
        </div>

        <div>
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

        <div
          data-testid="calendar-legend"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-flask-gray-700 sm:gap-x-5 sm:text-sm"
        >
          <span className="flex items-center gap-1.5">
            <span
              className={`${MARK} bg-flask-cal-submitted ring-1 ring-inset ring-flask-cal-submitted-ink`}
            />
            Submitted
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className={`${MARK} bg-flask-cal-missing ring-1 ring-inset ring-flask-cal-missing-ink`}
            />
            Missing
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`${MARK} ring-2 ring-inset ring-flask-link`} />
            Selected
          </span>
        </div>
        {note ? (
          <p
            data-testid="first-day-note"
            className="border-t border-border-subtle pt-3 text-center text-sm text-flask-gray-700"
          >
            {note.opensOn ? (
              <span className="block font-semibold text-flask-gray-900">{note.opensOn}</span>
            ) : null}
            {note.lead} To start from another day, change the start date in{" "}
            <a href={settingsHref} className="font-semibold text-flask-link underline">
              Settings
            </a>
            .
          </p>
        ) : null}
      </div>
    </div>
  );
}
