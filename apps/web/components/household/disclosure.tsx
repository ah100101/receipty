import type { MouseEventHandler, ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function Disclosure({
  title,
  children,
  className = "",
  label,
  open,
  onSummaryClick,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  label?: string;
  open?: boolean;
  onSummaryClick?: MouseEventHandler<HTMLElement>;
}) {
  return (
    <details className={"disclosure " + className} open={open}>
      <summary
        aria-label={label}
        title={onSummaryClick ? label : undefined}
        onClick={onSummaryClick}
      >
        <span>{title}</span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
