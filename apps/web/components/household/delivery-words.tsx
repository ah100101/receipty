import type { Delivery, PrinterStatus } from "@/lib/print/delivery";
import { ChangingWords } from "./changing-words";
import { ClockTime } from "./clock-time";

// The words come from docs/design.md, "Delivery line". "Printed" means USB accepted every byte.

/** Where one slip has got to on one printer, for a feed's delivery lines and a console's jobs. */
export function DeliveryWords({ delivery }: { delivery: Delivery }) {
  return <ChangingWords state={delivery.state}>{deliveryWords(delivery)}</ChangingWords>;
}

function deliveryWords(delivery: Delivery) {
  switch (delivery.state) {
    case "printed":
      return (
        <>
          Printed <ClockTime instant={delivery.printedAt} form="feed" />
        </>
      );
    case "napping":
      return (
        <>
          Napping, prints at <ClockTime instant={delivery.quietEndsAt} />
        </>
      );
    case "offline":
      return "Offline, will print when back";
    case "expired":
      return "Expired after 7 days";
    case "canceled":
      return "Canceled";
    case "waiting":
      return "Waiting to print";
  }
}

/** The console's line about the printer itself. */
export function PrinterStatusWords({ status }: { status: PrinterStatus }) {
  switch (status.state) {
    case "offline":
      return status.lastSeenAt ? (
        <>
          Offline since <ClockTime instant={status.lastSeenAt} form="feed" />
        </>
      ) : (
        "Offline"
      );
    case "napping":
      return (
        <>
          Napping, prints at <ClockTime instant={status.quietEndsAt} />
        </>
      );
    case "online":
      return (
        <>
          Online · Last check-in at <ClockTime instant={status.lastSeenAt} />
        </>
      );
  }
}
