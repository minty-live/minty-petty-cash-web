"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { PublishingOverlay } from "@minty/shared/ui";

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

/** A partly published report re-sent from history: only what failed goes (2026-11-17). */
export const REPUBLISH_MISSING =
  "Some of this report didn't reach Xero. Publishing again sends only what's missing.";

/**
 * "Republish Report" on minty-web's `ConfirmDialog` (owner's rule: every app's modals follow
 * minty-web's design; 2026-11-17, when a partly published report's confirm showed its question
 * alone in a red box). What the publish will do, then each page's own question (Flask's): the
 * Submitted page's report was published before; report history's was published before (in Xero,
 * or edited since) or is partly published (only what's missing is sent). "Published before" names
 * when (`republishedBefore`, owner 2026-12-01). Cancel / Confirm; Escape cancels.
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
      {/* @minty/shared's overlay, the one Payment Request shows too (the user, 2026-12-21) - was
          Flask's #publishingOverlay, drawn here in its own colours */}
      {running ? (
        <PublishingOverlay
          open
          label={running.label}
          progress={{ kind: "percent", value: running.percent }}
          slow={
            running.slow
              ? {
                  title: "Still publishing to Xero",
                  message: PUBLISH_WORDS.slow,
                  onCheck: () => go(running.reportId, running.republish, false),
                  onClose: () => setRunning(null),
                }
              : undefined
          }
          zIndex={9999}
        />
      ) : null}
    </>
  );

  return { ask, ui, busy: running !== null };
}
