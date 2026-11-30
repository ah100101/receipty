import type { PrintJobState } from "./jobs";

/** How a job's state reads to a person. */
export const printJobStateLabels: Record<PrintJobState, string> = {
  pending: "Waiting for the printer",
  sending: "Sending to the printer",
  usb_accepted: "Sent to the printer",
  expired: "Expired before printing",
  canceled: "Canceled",
};
