import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const tokenUnits = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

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
            {new Date(renewsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}
          </time>
        </p>
      </DialogContent>
    </Dialog>
  );
}
