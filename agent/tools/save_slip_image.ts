import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";
import { readWorkspaceImageAsBase64 } from "../lib/slip-images";

export default defineTool({
  description:
    "Saves a PNG, JPEG, or WebP image from /workspace and returns its immutable mediaId. Call this before send_group_message when a group receipt includes an image from /workspace so the person sees the exact image when approving.",
  inputSchema: z.object({
    path: z.string().min(1).max(500).describe("Path to a PNG, JPEG, or WebP image file in /workspace."),
  }),
  label: {
    start: () => "Saving a receipt image",
    complete: () => "Saved a receipt image",
  },
  async execute({ path }, ctx) {
    const imageBase64 = await readWorkspaceImageAsBase64(path, () => ctx.getSandbox(), ctx.abortSignal);
    return printServiceJson<{ mediaId: string; width: number; height: number }>(
      "slip-images",
      { ...actingMember(ctx.session), imageBase64 },
      ctx.abortSignal,
    );
  },
});
