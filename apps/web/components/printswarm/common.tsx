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
import { PageHeader } from "./shell-parts";
import { ReviewLink } from "./review";
export function Confirm({
  trigger,
  triggerLabel,
  title,
  description,
  confirm,
  onConfirm,
}: {
  trigger: string;
  triggerLabel?: string;
  title: string;
  description: string;
  confirm: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" aria-label={triggerLabel} />}>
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
export function Unavailable({
  message = "Choose one of your printers or groups in navigation.",
  home,
}: {
  message?: string;
  home?: string;
}) {
  return (
    <>
      <PageHeader title="Access unavailable" />
      <div className="content">
        <p>{message}</p>
        <ReviewLink className="text-link" href={home ?? "/account"}>
          Open {home ? "printer console" : "account"}
        </ReviewLink>
      </div>
    </>
  );
}
