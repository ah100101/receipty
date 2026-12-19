import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * Says what just happened, such as "Profile saved". The line stays in the page, empty until there is
 * something to say, so a screen reader reads each new message.
 */
export function StatusLine({ message }: { message: string }) {
  return (
    <p className="text-meta status-line" role="status">
      {message}
    </p>
  );
}

export function Confirm({
  trigger,
  triggerLabel,
  triggerVariant = "outline",
  title,
  description,
  confirm,
  cancel = "Cancel",
  pending,
  onConfirm,
}: {
  trigger: string;
  triggerLabel?: string;
  triggerVariant?: "outline" | "ghost";
  title: string;
  description: string;
  confirm: string;
  cancel?: string;
  /** The dialog closes on confirm, so the trigger shows the work it started. */
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant={triggerVariant} aria-label={triggerLabel} pending={pending} />}>
        {trigger}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{cancel}</DialogClose>
          <DialogClose render={<Button variant="destructive" onClick={onConfirm} />}>
            {confirm}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function Choice({
  label,
  name,
  value,
  disabled,
  onChange,
  children,
}: {
  label: string;
  name?: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <NativeSelect
        name={name ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </NativeSelect>
    </label>
  );
}
