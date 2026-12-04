// Part 13 V-01: screens bind to named theme tokens (on this branch Flask's, app/styles/flask-theme.css), never a hex and
// never a Tailwind palette colour. This guard fails on any that creeps back into the source, the
// way the date-format guard (rule 11) keeps dates in one place. It reads the files as text - so it
// catches a class string wherever it is built - and skips comments.
//
// Exceptions are listed by file and reason; add one only with the reason beside it.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const DIRS = ["app", "components", "lib"];

/** file (posix, from the repo root) -> what is allowed there, and why. None yet. */
const ALLOWED: Record<string, { pattern: RegExp; why: string }> = {};

const PALETTE =
  "gray|red|amber|rose|sky|orange|stone|emerald|green|blue|yellow|slate|zinc|neutral|teal|cyan|indigo|purple|pink|lime|violet|fuchsia|black|white";
const UTIL =
  "bg|text|border|ring|from|to|via|outline|fill|stroke|decoration|divide|placeholder|accent|caret|shadow";
const RAW = new RegExp(
  [
    String.raw`#[0-9a-fA-F]{3,8}\b`,
    String.raw`(?<![\w-])(?:[a-z-]+:)*(?:${UTIL})-(?:${PALETTE})(?:-\d{2,3})?(?:\/\d+)?\b`,
    // Dark follows the device from launch (owner, 2026-12-04): `flask-white` is the CARD
    // (surface-card), dark in Dark - as ink, a fill or a stroke on a teal or red button it turns
    // near-black. White ink on a fill is `flask-on-primary` (or `flask-on-danger`).
    String.raw`(?<![\w-])(?:[a-z-]+:)*(?:text|fill|stroke)-flask-white\b`,
    // ... and white or black as a CSS keyword in an inline style or an SVG attribute
    String.raw`(?:\(|,\s*)(?:white|black)\b|\b(?:white|black)\s+\d+%|(?:fill|stroke)="(?:white|black)"`,
    // the pre-Part 13 aliases (`--primary` grey, `--secondary` brand teal used as a fill)
    String.raw`(?<![\w-])(?:[a-z-]+:)*(?:${UTIL})-(?:primary|secondary|teal-strong|accent)(?:\/\d+)?(?![\w-])`,
  ].join("|"),
  "g",
);

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "__fixtures__" || name === "node_modules") continue;
      out.push(...sources(p));
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

describe("the guard itself", () => {
  it.each([
    'className="bg-[#54D3DA]"',
    'className="text-gray-700"',
    'className="hover:bg-red-50"',
    'className="bg-secondary/10"',
    'className="text-primary"',
    "const TEAL = '#54d3da';",
    'className="bg-flask-teal text-flask-white"',
    'className="fill-flask-white"',
    'className="hover:stroke-flask-white"',
    '<path fill="white" />',
  ])("catches %s", (sample) => {
    expect(sample.match(RAW)).not.toBeNull();
  });

  it.each([
    'className="bg-action-primary text-action-on-primary"',
    'className="text-text-primary"',
    'className="bg-status-info-bg"',
    'className="bg-flask-white border-flask-white/40"',
    'className="bg-flask-teal text-flask-on-primary"',
    'className="whitespace-nowrap"',
  ])("lets the token %s through", (sample) => {
    expect(sample.match(RAW)).toBeNull();
  });
});

describe("Part 13 V-01: no raw colours in the source", () => {
  it("binds every colour to a semantic token", () => {
    const offences: string[] = [];
    for (const dir of DIRS) {
      for (const file of sources(join(ROOT, dir))) {
        const rel = relative(ROOT, file).split(sep).join("/");
        const text = stripComments(readFileSync(file, "utf8"));
        for (const match of text.matchAll(RAW)) {
          if (ALLOWED[rel]?.pattern.test(match[0])) continue;
          const line = text.slice(0, match.index).split("\n").length;
          offences.push(`${rel}:${line}  ${match[0]}`);
        }
      }
    }
    expect(
      offences,
      `raw colours (use a named theme token - app/styles/flask-theme.css):\n${offences.join("\n")}`,
    ).toEqual([]);
  });
});
