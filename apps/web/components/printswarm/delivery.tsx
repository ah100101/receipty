import { deliveryStatus } from "@/lib/prototype/data";
import type { Delivery, Printer } from "@/lib/prototype/fixtures";
import { PrinterName, PrinterTile } from "./identity";
export function DeliveryLine({ delivery, printer }: { delivery: Delivery; printer: Printer }) {
  return (
    <div className="delivery">
      <PrinterTile
        size={20}
        printer={printer}
        held={delivery.state === "held" || delivery.state === "offline"}
      />
      <PrinterName printer={printer} />
      <DeliveryStatus delivery={delivery} />
    </div>
  );
}

export function DeliveryStatus({ delivery }: { delivery: Delivery }) {
  return (
    <span className="text-meta">
      {deliveryStatus(delivery)}
      {(delivery.copies ?? 1) > 1 && " · " + delivery.copies + " strips"}
    </span>
  );
}
