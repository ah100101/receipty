import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const buttonVariantStyles = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-transparent bg-clip-padding text-body font-normal whitespace-normal text-center leading-snug transition-[background-color,color,filter] duration-150 outline-none select-none shadow-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary font-semibold text-primary-foreground hover:brightness-[0.93] disabled:bg-paper-deep disabled:text-ink-muted disabled:opacity-100 aria-disabled:bg-paper-deep aria-disabled:text-ink-muted aria-disabled:opacity-100",
        outline:
          "border-[var(--line-strong)] bg-transparent text-ink hover:bg-paper-deep aria-expanded:bg-paper-deep",
        secondary:
          "bg-paper-deep text-ink hover:brightness-95 aria-expanded:bg-paper-deep",
        ghost:
          "bg-transparent text-ink hover:bg-paper-deep aria-expanded:bg-paper-deep",
        destructive:
          "bg-[var(--destructive-fill)] font-semibold text-white hover:brightness-[0.93]",
        link: "text-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-11 px-3.5",
        xs: "min-h-8 gap-1 px-2.5 text-[0.8125rem]/4.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "min-h-9 gap-1.5 px-3 text-[0.8125rem]/4.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "min-h-11 px-4",
        icon: "size-11 p-0",
        "icon-xs": "size-8 p-0 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-9 p-0",
        "icon-lg": "size-11 p-0",
      },
    },
    compoundVariants: [
      { variant: "link", class: "px-0" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function buttonVariants({
  variant,
  size,
  className,
}: VariantProps<typeof buttonVariantStyles> & { className?: string } = {}) {
  return cn(buttonVariantStyles({ variant, size }), className);
}

/**
 * `pending` is for the work a press started. The button is disabled but keeps focus, its label stays
 * the same, and a spinner shows on its left, in place of a leading icon: docs/design.md, "Motion".
 */
function Button({
  className,
  variant = "default",
  size = "default",
  pending = false,
  disabled,
  children,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariantStyles> & { pending?: boolean }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-size={size}
      data-variant={variant}
      data-pending={pending || undefined}
      aria-busy={pending || undefined}
      className={
        typeof className === "function"
          ? (state) => buttonVariants({ variant, size, className: className(state) })
          : buttonVariants({ variant, size, className })
      }
      {...props}
      disabled={pending || disabled}
      focusableWhenDisabled={pending}
    >
      {pending && <LoaderCircle className="pending-spinner" aria-hidden="true" />}
      {children}
    </ButtonPrimitive>
  );
}

export { Button, buttonVariants };
