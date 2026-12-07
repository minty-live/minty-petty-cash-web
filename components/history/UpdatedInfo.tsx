"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { hkStamp, type HistoryChanges } from "@/lib/history";

/**
 * Report History's Updated badge (i) (owner, 2026-12-07): a bubble saying what changed since the
 * report was published to Xero - each change the API wrote to the report's history, with who and
 * when, newest first (`changes` on the row) - and that publishing it again makes Xero match.
 *
 * A mouse opens it by hovering and closes it by leaving; a click or a tap keeps it open until a
 * second tap, Escape or a tap elsewhere. A phone's tap fires a mouse-enter before its click, so the
 * click after a hover keeps the bubble open rather than closing it.
 *
 * The bubble is placed against the window, not the badge: under the (i), kept 8px inside both edges
 * (the badge sits mid-row on a phone, where a bubble hung from it ran off the left edge). A scroll or
 * a resize closes it rather than leave it behind.
 */
/** The bubble's width, and its least distance from the window's edges. */
const BUBBLE_WIDTH = 256;
const EDGE = 8;

export function UpdatedInfo({ changes, ink }: { changes: HistoryChanges; ink?: string }) {
  const [open, setOpen] = useState<"hover" | "click" | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const mark = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number } | null>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open || !mark.current) return setPlace(null);
    const at = mark.current.getBoundingClientRect();
    const room = document.documentElement.clientWidth || window.innerWidth;
    const width = Math.min(BUBBLE_WIDTH, room - 2 * EDGE);
    const left = Math.min(Math.max(EDGE, at.right - width), room - width - EDGE);
    setPlace({ left, top: at.bottom + 8, width });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => {
    if (open !== "click") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  return (
    <span
      ref={box}
      className="relative ml-1 inline-flex shrink-0"
      onMouseEnter={() => setOpen((now) => now ?? "hover")}
      onMouseLeave={() => setOpen((now) => (now === "hover" ? null : now))}
    >
      {/* its 12px mark keeps the pill Flask's size; the tap area reaches 44px around it */}
      <button
        ref={mark}
        type="button"
        aria-label="What changed since publishing"
        aria-expanded={open !== null}
        aria-controls={panelId}
        onClick={() => setOpen((now) => (now === "click" ? null : "click"))}
        className={`relative inline-flex rounded-full before:absolute before:-inset-4 before:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-flask-focus ${ink ?? ""}`}
      >
        <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M18 10A8 8 0 11 2 10a8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {open ? (
        <span
          id={panelId}
          style={place ?? undefined}
          className="fixed z-50 block whitespace-normal rounded-flask-xl border border-flask-gray-200 bg-flask-white p-3 text-left text-xs font-normal text-flask-gray-700 shadow-flask-xl"
        >
          <span className="block font-semibold">Changed since it was published to Xero</span>
          {changes.items.length ? (
            <ul className="mt-2 space-y-2">
              {changes.items.map((change, i) => {
                const who = [change.by, hkStamp(change.at)].filter(Boolean).join(", ");
                return (
                  <li key={i} className="break-words">
                    <span className="block">{change.text}</span>
                    {who ? <span className="block text-flask-gray-500">{who}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {changes.more ? (
            <span className="mt-1 block text-flask-gray-500">and {changes.more} more</span>
          ) : null}
          <span className="mt-2 block">Publish it again so Xero matches.</span>
        </span>
      ) : null}
    </span>
  );
}
