"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/flask/Toasts";
import { QuestionDialog } from "@/components/ui/QuestionDialog";
import {
  PUBLISH_WORDS,
  partialMessage,
  publishingLabel,
  republishedBefore,
  restoredSentence,
  runPublish,
  type PublishEnd,
} from "@/lib/publish";
import { settingsHref, settingsTabUrl } from "@/lib/settings";

/** Where the publish was started: Flask's two pages word their modal and their toasts differently. */
export type PublishPlace = "submitted" | "history";

/**
 * A publish asked for: straight away, or after the republish confirm (`inXero`: say it was
 * published before - in Xero, or edited since - and `publishedAt` when, owner 2026-12-01).
 */
export type PublishAsk = {
  reportId: string;
  confirm: null | { inXero: boolean; publishedAt: string | null };
};

const SPINNER_PATH =
  "M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z";
const CANCEL =
  "flex-1 rounded-flask-xl border border-flask-gray-300 bg-flask-white px-4 py-3 font-medium text-flask-gray-900 transition-colors hover:bg-flask-hover";
const CONFIRM =
  "flex flex-1 items-center justify-center gap-2 rounded-flask-xl bg-flask-teal px-4 py-3 font-medium text-flask-on-primary transition-colors hover:bg-flask-teal-hover active:bg-flask-teal-pressed";

/** A partly published report re-sent from history: only what failed goes (2026-11-17). */
export const REPUBLISH_MISSING =
  "Some of this report didn't reach Xero. Publishing again sends only what's missing.";

/**
 * "Republish Report" on minty-web's `ConfirmDialog` (owner's rule: every app's modals follow
 * minty-web's design; 2026-11-17, when a partly published report's confirm showed its question
 * alone in a red box). What the publish will do, then each page's own question (Flask's): the
 * Submitted page's report was published before; report history's was published before (in Xero,
 * or edited since) or is partly published (only what's missing is sent). "Published before" names
 * when (`republishedBefore`, owner 2026-12-01). Cancel / Confirm; Escape and the backdrop cancel.
 */
export function RepublishModal({
  place,
  inXero,
  publishedAt,
  onCancel,
  onConfirm,
}: {
  place: PublishPlace;
  inXero: boolean;
  publishedAt: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <QuestionDialog
      title="Republish Report"
      image="dont"
      busy={false}
      confirmLabel="Confirm"
      backLabel="Cancel"
      onConfirm={onConfirm}
      onBack={onCancel}
    >
      <p>{place === "submitted" || inXero ? republishedBefore(publishedAt) : REPUBLISH_MISSING}</p>
      <p>{place === "submitted" ? "Do you wish to continue?" : "Still want to go ahead?"}</p>
    </QuestionDialog>
  );
}

/**
 * Flask's full-screen publishing overlay (#publishingOverlay): the spinner, the label, the bar and
 * its percentage, "Please do not close or navigate away.". After the cap it says the publish is
 * still going and offers to check again.
 */
function PublishingOverlay({
  label,
  percent,
  slow,
  onCheck,
  onClose,
}: {
  label: string;
  percent: number;
  slow: boolean;
  onCheck: () => void;
  onClose: () => void;
}) {
  const check = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (slow) check.current?.focus();
  }, [slow]);
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-flask-scrim p-4">
      <div
        role={slow ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby="publishingOverlayText"
        aria-describedby={slow ? "publishingSlowText" : undefined}
        className="flex w-[320px] max-w-[90vw] flex-col items-center rounded-flask-2xl bg-flask-white p-8 shadow-flask-2xl"
      >
        {slow ? (
          <>
            <span
              id="publishingOverlayText"
              className="mb-3 text-base font-semibold text-flask-gray-800"
            >
              Still publishing to Xero
            </span>
            <p id="publishingSlowText" className="mb-6 text-center text-sm text-flask-gray-500">
              {PUBLISH_WORDS.slow}
            </p>
            <div className="flex w-full gap-3">
              <button type="button" onClick={onClose} className={CANCEL}>
                Close
              </button>
              <button ref={check} type="button" onClick={onCheck} className={CONFIRM}>
                Check again
              </button>
            </div>
          </>
        ) : (
          <>
            <svg
              className="mb-4 h-10 w-10 animate-spin text-flask-teal"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path className="opacity-75" fill="currentColor" d={SPINNER_PATH} />
            </svg>
            <span
              id="publishingOverlayText"
              className="mb-3 text-base font-semibold text-flask-gray-800"
              role="status"
            >
              {label}
            </span>
            <div
              className="mb-2 h-3 w-full overflow-hidden rounded-full bg-flask-gray-200"
              role="progressbar"
              aria-label="Publishing progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <div
                className="h-3 rounded-full bg-flask-teal transition-all duration-500 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="text-sm font-medium text-flask-gray-500">{percent}%</span>
            <p className="mt-3 text-center text-xs text-flask-gray-400">
              Please do not close or navigate away.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A refusal because Xero must be connected again (`reconnect: true`). Connecting happens on
 * minty-web's Integration tab, so the API's sentence comes with a full-page link there,
 * through accounts-api's hand-off. Flask only toasted it.
 */
export function ReconnectModal({
  message,
  entityId,
  entityName,
  onClose,
}: {
  message: string;
  entityId: string;
  entityName: string;
  onClose: () => void;
}) {
  return (
    <QuestionDialog
      title="Reconnect Xero"
      image="dont"
      busy={false}
      confirmLabel="Reconnect Xero in Integration"
      confirmHref={settingsTabUrl(entityId, entityName, "integration")}
      backLabel="Close"
      onConfirm={() => undefined}
      onBack={onClose}
    >
      <p>{message}</p>
    </QuestionDialog>
  );
}

/** A refused start the page answers with a pop-up instead of a toast (the user, 2026-12-11). */
export type PublishNotice =
  | { code: "contact_archived"; message: string }
  | { code: "settings_incomplete"; message: string; missing: string[] };

/**
 * A publish refused before anything was sent, said as a pop-up (the user, 2026-12-11) on
 * minty-web's dialog: a contact archived in Xero - the API's sentence and OK; or Petty Cash
 * Settings missing its contacts - what is missing and a way to the hub's Petty Cash Settings tab,
 * where they are set.
 */
export function PublishNoticeDialog({
  notice,
  entityId,
  entityName,
  onClose,
}: {
  notice: PublishNotice;
  entityId: string;
  entityName: string;
  onClose: () => void;
}) {
  if (notice.code === "contact_archived")
    return (
      <QuestionDialog
        title="Contact archived in Xero"
        image="dont"
        busy={false}
        hideBack
        confirmLabel="OK"
        onConfirm={onClose}
        onBack={onClose}
      >
        <p>{notice.message}</p>
      </QuestionDialog>
    );
  return (
    <QuestionDialog
      title="Finish Petty Cash Settings"
      image="dont"
      busy={false}
      confirmLabel="Open Petty Cash Settings"
      confirmHref={settingsHref(entityId, entityName)}
      backLabel="Close"
      onConfirm={() => undefined}
      onBack={onClose}
    >
      {notice.missing.length ? (
        <>
          <p>Set these in Petty Cash Settings, then publish again:</p>
          <ul className="list-inside list-disc space-y-1">
            {notice.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>{notice.message}</p>
      )}
    </QuestionDialog>
  );
}

/**
 * Publish to Xero, as Flask's two pages did it: `ask` opens the republish confirm when one is due,
 * else starts at once; the overlay runs while `lib/publish.ts` polls; the outcome is said as
 * Flask's toast, then `onChanged` lets the page read itself again. A page that goes away cancels
 * the poll. `ui` goes in the page's overlays.
 */
export function usePublish({
  place,
  entityId,
  entityName,
  onChanged,
}: {
  place: PublishPlace;
  entityId: string;
  entityName: string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<{
    reportId: string;
    inXero: boolean;
    publishedAt: string | null;
  } | null>(null);
  const [running, setRunning] = useState<{
    reportId: string;
    republish: boolean;
    label: string;
    percent: number;
    slow: boolean;
  } | null>(null);
  const [reconnect, setReconnect] = useState<string | null>(null);
  const [notice, setNotice] = useState<PublishNotice | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);
  useEffect(
    () => () => {
      cancel.current?.();
      cancel.current = null;
    },
    [],
  );

  const ended = useCallback(
    (end: PublishEnd, republish: boolean) => {
      cancel.current = null;
      if (end.kind === "slow") {
        setRunning((r) => (r ? { ...r, slow: true } : r));
        return;
      }
      setRunning(null);
      switch (end.kind) {
        case "published":
          toast(
            place === "history"
              ? PUBLISH_WORDS.historyPublished
              : republish
                ? PUBLISH_WORDS.republished
                : PUBLISH_WORDS.published,
            "success",
          );
          break;
        case "partial":
          toast(partialMessage(end.reasons), "warning");
          break;
        case "failed":
          toast(PUBLISH_WORDS.failed, "error");
          break;
        case "lost":
          toast(end.message, "error");
          break;
        case "refused":
          if (end.reconnect) setReconnect(end.message);
          else if (end.code === "contact_archived")
            setNotice({ code: end.code, message: end.message });
          else if (end.code === "settings_incomplete")
            setNotice({ code: end.code, message: end.message, missing: end.missing ?? [] });
          // the Submitted page warned of a publish already under way; history said it as an error
          else
            toast(end.message, end.status === 409 && place === "submitted" ? "warning" : "error");
          return;
        case "signed-out":
          return;
      }
      changed.current();
    },
    [place, toast],
  );

  const go = useCallback(
    (reportId: string, republish: boolean, start: boolean) => {
      if (cancel.current) return;
      setRunning({
        reportId,
        republish,
        label: publishingLabel(republish),
        percent: 0,
        slow: false,
      });
      cancel.current = runPublish(reportId, {
        republish,
        start,
        onProgress: (percent, label) => setRunning((r) => (r ? { ...r, percent, label } : r)),
        onEnd: (end) => ended(end, republish),
        // a contact archived in Minty is brought back, and the page says so (owner, 2026-12-02)
        onRestored: (contacts) => contacts.forEach((c) => toast(restoredSentence(c.name), "info")),
      });
    },
    [ended, toast],
  );

  const ask = useCallback(
    (what: PublishAsk) => {
      if (cancel.current) return;
      if (what.confirm) setConfirm({ reportId: what.reportId, ...what.confirm });
      else go(what.reportId, false, true);
    },
    [go],
  );

  const ui = (
    <>
      {confirm ? (
        <RepublishModal
          place={place}
          inXero={confirm.inXero}
          publishedAt={confirm.publishedAt}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            go(confirm.reportId, true, true);
          }}
        />
      ) : null}
      {reconnect ? (
        <ReconnectModal
          message={reconnect}
          entityId={entityId}
          entityName={entityName}
          onClose={() => setReconnect(null)}
        />
      ) : null}
      {notice ? (
        <PublishNoticeDialog
          notice={notice}
          entityId={entityId}
          entityName={entityName}
          onClose={() => setNotice(null)}
        />
      ) : null}
      {running ? (
        <PublishingOverlay
          label={running.label}
          percent={running.percent}
          slow={running.slow}
          onCheck={() => go(running.reportId, running.republish, false)}
          onClose={() => setRunning(null)}
        />
      ) : null}
    </>
  );

  return { ask, ui, busy: running !== null };
}
