import { revalidateTag } from "next/cache";
import { printerTag } from "@/lib/cache-tags";
import { enroll } from "@/lib/device-auth";

export async function POST(request: Request) {
  return enroll(request, {
    onPeriodsClosed(closedPeriodIds) {
      for (const periodId of closedPeriodIds) revalidateTag(printerTag(periodId), { expire: 0 });
    },
  });
}
