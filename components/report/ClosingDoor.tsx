"use client";

/**
 * Minty closing the door (the user, 2026-12-11): on the Submitted page, in place of Flask's teal
 * tick, Minty pulls the shutter down and gives a thumbs up - silent, in a loop (the user,
 * 2026-12-11; at first it played once). Under reduce motion, the last frame (the thumbs up) alone.
 *
 * The files (`public/report/`) are from the user's 5.2 s 1344x768 clip ("minty close door.mp4"),
 * cropped to Minty and the shutter (864x768 from x 240) and halved to 432x384 (9:8), sound dropped:
 * VP9 WebM (~130 KB) and baseline H.264 MP4 (~110 KB, for Safari without VP9), plus the first frame
 * (the poster, so nothing jumps when it starts) and the last (the reduce-motion still). The clip's
 * background is a light grey, not white, so it sits in a rounded frame.
 */

import { useEffect, useRef, useState } from "react";

export const CLOSING_DOOR_WEBM = "/report/minty-close-door.webm";
export const CLOSING_DOOR_MP4 = "/report/minty-close-door.mp4";
export const CLOSING_DOOR_START = "/report/minty-close-door-start.webp";
export const CLOSING_DOOR_END = "/report/minty-close-door-end.webp";
/** Every file the picture draws (served from public/). */
export const CLOSING_DOOR_ASSETS = [
  CLOSING_DOOR_WEBM,
  CLOSING_DOOR_MP4,
  CLOSING_DOOR_START,
  CLOSING_DOOR_END,
] as const;

const REDUCE_MOTION = "(prefers-reduced-motion: reduce)";

/** Whether the person asked for less motion - live, so a change takes effect at once. */
function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(REDUCE_MOTION);
    const update = () => setReduce(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduce;
}

const FRAME = "aspect-[9/8] h-auto w-[200px] rounded-flask-xl object-cover";

/** Decoration only: the heading under it says what happened. */
export function ClosingDoor() {
  const reduce = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    // Browsers autoplay only a muted video, and React sets `muted` as a property after the element
    // is in the page - too late for `autoplay`'s check. So: mute it, say so as an attribute too
    // (iOS), and start it ourselves. A refused play() keeps the poster (`@minty/shared`'s reading cat).
    const el = video.current;
    if (!el) return;
    el.muted = true;
    el.setAttribute("muted", "");
    const playing = el.play?.();
    if (playing && typeof playing.catch === "function") playing.catch(() => undefined);
  }, [reduce]);
  if (reduce)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a fixed still from public/, no resizing wanted
      <img
        src={CLOSING_DOOR_END}
        alt=""
        aria-hidden="true"
        width={432}
        height={384}
        className={FRAME}
      />
    );
  return (
    <video
      ref={video}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      poster={CLOSING_DOOR_START}
      aria-hidden="true"
      width={432}
      height={384}
      className={FRAME}
    >
      <source src={CLOSING_DOOR_WEBM} type="video/webm" />
      <source src={CLOSING_DOOR_MP4} type="video/mp4" />
    </video>
  );
}
