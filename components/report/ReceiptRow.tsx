"use client";

import { fileIconInfo, requireFilePreviewHost } from "@/lib/filePreview";

/**
 * A receipt as a file row, as Bills' Add Payment lists an uploaded file (the user, 2026-11-25):
 * its icon and name, and × ("Remove <name>") when `onRemove` is given - the user, 2026-12-10,
 * in place of the owner's Replace of 2026-12-02. The × is Payment Request's (the user, 2026-12-11):
 * a 32px square that greys on hover and a 20px glyph, in a 44x44 tap area; the row's `pr-0.5` puts
 * the square 8px from the border, as there. Add New Expense, Edit Expense and Edit Details draw
 * it for the picked file, else the saved one; the upload box shows only while there is no receipt,
 * so after × it comes back, and Add / Save are refused (`RECEIPT_MISSING`) until one is attached.
 */
export function ReceiptRow({ name, onRemove }: { name: string; onRemove?: () => void }) {
  const { icon, iconClass } = fileIconInfo(name);
  const iconFont = requireFilePreviewHost().iconClass;
  return (
    <div className="mb-3 flex min-h-11 min-w-0 items-center gap-2 rounded-flask-lg border border-border-input bg-surface-card py-1 pl-3 pr-0.5">
      <span className={`${iconFont} shrink-0 ${iconClass}`} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug text-text-primary [overflow-wrap:anywhere]">
        {name}
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          title="Remove"
          onClick={onRemove}
          className="group flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center focus-visible:outline-none"
        >
          <span
            className="flex h-8 w-8 items-center justify-center rounded-flask-md text-text-muted transition-colors group-hover:bg-state-hover group-hover:text-text-secondary group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-border-focus"
            aria-hidden
          >
            <span className={`${iconFont} text-[20px] leading-none`}>close</span>
          </span>
        </button>
      ) : null}
    </div>
  );
}
