import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function Disclosure({
  title,
  children,
  className = "",
  label,
  open,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  label?: string;
  open?: boolean;
}) {
  return (
    <details className={"disclosure " + className} open={open}>
      <summary aria-label={label}>
        <span>{title}</span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
