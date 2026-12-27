"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToastManager } from "@/components/ui/toast";
import { PrinterName } from "./identity";

// Amounts render on the server and again in the browser, so they use one fixed locale and always match.
const tokenUnits = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const acknowledgedAllowanceNoticesInMemory = new Set<string>();

function allowanceNoticeStorageKey(userId: string, printerId: string): string {
  return `receipty:allowance-notice:${userId}:${printerId}`;
}

function hasAcknowledgedAllowanceNotice(userId: string, printerId: string, renewsAt: string): boolean {
  if (acknowledgedAllowanceNoticesInMemory.has(`${userId}:${printerId}:${renewsAt}`)) return true;
  try {
    return window.localStorage.getItem(allowanceNoticeStorageKey(userId, printerId)) === renewsAt;
  } catch {
    return false;
  }
}

function markAllowanceNoticeAcknowledged(userId: string, printerId: string, renewsAt: string): void {
  acknowledgedAllowanceNoticesInMemory.add(`${userId}:${printerId}:${renewsAt}`);
  try {
    window.localStorage.setItem(allowanceNoticeStorageKey(userId, printerId), renewsAt);
  } catch {
    // Storage can be blocked in private browsing; the in-memory set still prevents repeats this session.
  }
}

function formatAllowanceRenewalDate(renewsAt: string): string {
  return new Date(renewsAt).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * Shows a one-time notice per printer and monthly reset cycle when the printer's AI allowance is
 * exhausted, whether the person arrived already exhausted or crossed the cap mid-session.
 */
export function useNotifyAllowanceExhausted({
  userId,
  printerId,
  printerName,
  exhausted,
  renewsAt,
}: {
  userId: string;
  printerId: string;
  printerName: string;
  exhausted: boolean;
  renewsAt: string;
}) {
  const toastManager = useToastManager();

  useEffect(() => {
    if (!exhausted || !renewsAt) return;
    if (hasAcknowledgedAllowanceNotice(userId, printerId, renewsAt)) return;
    markAllowanceNoticeAcknowledged(userId, printerId, renewsAt);
    const renewalDate = formatAllowanceRenewalDate(renewsAt);
    toastManager.add({
      id: `allowance-exhausted:${printerId}:${renewsAt}`,
      priority: "low",
      title: "Monthly token limit reached",
      description: (
        <>
          <PrinterName name={printerName} />’s agent and voice input are paused until {renewalDate}. You can still
          print text and photos.
        </>
      ),
    });
  }, [exhausted, printerId, printerName, renewsAt, toastManager, userId]);
}

function TokenAmount({ amount }: { amount: string }) {
  return (
    <span className="token-amount">
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
        shapeRendering="crispEdges"
      >
        <path
          fillRule="evenodd"
          d="M5 1h6v2h2v2h2v6h-2v2h-2v2H5v-2H3v-2H1V5h2V3h2zm0 3v1H4v6h1v1h6v-1h1V5h-1V4zM6 6h4v1H9v3H7V7H6z"
        />
      </svg>
      {amount}
    </span>
  );
}

/** A printer's AI allowance for the month. One token is one US dollar of model use. */
export function MonthlyAllowance({
  allowanceUsd,
  spentUsd,
  renewsAt,
}: {
  allowanceUsd: number;
  spentUsd: number;
  /** ISO time of the first moment of next month, UTC. */
  renewsAt: string;
}) {
  const monthlyLimit = tokenUnits.format(allowanceUsd);
  const remaining = tokenUnits.format(Math.max(allowanceUsd - spentUsd, 0));
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            className="allowance-trigger"
            aria-label={"Monthly token allowance, " + remaining + " of " + monthlyLimit + " tokens remaining"}
            title="Monthly token allowance"
          />
        }
      >
        <TokenAmount amount={remaining} />
      </DialogTrigger>
      <DialogContent className="form-dialog allowance-dialog">
        <DialogTitle>Monthly token allowance</DialogTitle>
        <div className="allowance-usage">
          <p className="allowance-balance">
            <strong>
              <TokenAmount amount={remaining} />
            </strong>{" "}
            remaining
          </p>
          <progress max={allowanceUsd} value={Math.min(spentUsd, allowanceUsd)} aria-hidden="true" />
          <DialogDescription>
            <TokenAmount amount={tokenUnits.format(spentUsd)} /> of <TokenAmount amount={monthlyLimit} /> used
          </DialogDescription>
        </div>
        <p className="text-meta">
          Renews{" "}
          <time dateTime={renewsAt}>
            {/* The dialog only opens in the browser, so the date takes the viewer's own locale. The allowance renews at midnight UTC. */}
            {formatAllowanceRenewalDate(renewsAt)}
          </time>
        </p>
      </DialogContent>
    </Dialog>
  );
}
