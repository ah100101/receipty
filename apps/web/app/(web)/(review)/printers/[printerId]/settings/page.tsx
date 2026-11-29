import { requirePrototype } from "@/lib/prototype/route";
import { PrinterSettings } from "@/components/printswarm/settings";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Printer settings" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <PrinterSettings {...await params} />;
}
