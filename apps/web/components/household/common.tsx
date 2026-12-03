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
  title,
  description,
  confirm,
  pending,
  onConfirm,
}: {
  trigger: string;
  triggerLabel?: string;
  title: string;
  description: string;
  confirm: string;
  /** The dialog closes on confirm, so the trigger shows the work it started. */
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" aria-label={triggerLabel} pending={pending} />}>
        {trigger}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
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
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </NativeSelect>
    </label>
  );
}
