import { posix } from "node:path";
import {
  canonicalImageRendering,
  printDocumentLimits,
  type AgentPrintDocument,
  type UploadedPrintDocument,
} from "@receipty/shared/print-document";

export type SandboxBinaryReader = {
  resolvePath(path: string): string;
  readBinaryFile(options: { path: string; signal?: AbortSignal }): PromiseLike<Uint8Array | null>;
};

/**
 * Resolves any `{ type: "image", path }` elements on an agent slip by reading their bytes from
 * `/workspace` and encoding them as `uploads` for `/api/agent/print-jobs` or `print-previews`.
 * Never opens the sandbox when the slip contains no workspace image paths.
 */
export async function prepareAgentSlipForUpload(
  document: AgentPrintDocument,
  getSandbox: () => Promise<SandboxBinaryReader>,
  abortSignal?: AbortSignal,
): Promise<{ document: UploadedPrintDocument; uploads: string[] }> {
  const hasWorkspaceImages = document.elements.some(
    (element) => element.type === "image" && typeof element.path === "string",
  );
  if (!hasWorkspaceImages) {
    return {
      document: document as UploadedPrintDocument,
      uploads: [],
    };
  }

  const sandbox = await getSandbox();
  const workspaceRoot = posix.resolve(sandbox.resolvePath("."));
  const uploadIndexByPath = new Map<string, number>();
  const uploads: string[] = [];
  let totalBytes = 0;

  const elements: UploadedPrintDocument["elements"] = [];
  for (const element of document.elements) {
    if (element.type !== "image" || !element.path) {
      elements.push(element as UploadedPrintDocument["elements"][number]);
      continue;
    }
    if (element.path.includes("\0")) {
      throw new Error(`Invalid image path: ${element.path}`);
    }
    const resolvedPath = posix.resolve(workspaceRoot, element.path);
    if (!resolvedPath.startsWith(workspaceRoot + "/")) {
      throw new Error(`Image path must stay inside /workspace: ${element.path}`);
    }
    let uploadIndex = uploadIndexByPath.get(resolvedPath);
    if (uploadIndex === undefined) {
      const bytes = await sandbox.readBinaryFile({ path: resolvedPath, signal: abortSignal });
      if (bytes === null) {
        throw new Error(`Image file not found in /workspace: ${element.path}`);
      }
      if (!bytes.byteLength) {
        throw new Error(`Image file is empty: ${element.path}`);
      }
      if (bytes.byteLength > printDocumentLimits.maximumAgentImageBytes) {
        throw new Error(
          `Image file ${element.path} is too large (${Math.ceil(bytes.byteLength / 1024)} KB); maximum is ${Math.round(printDocumentLimits.maximumAgentImageBytes / 1_000_000)} MB.`,
        );
      }
      totalBytes += bytes.byteLength;
      if (totalBytes > printDocumentLimits.maximumAgentUploadTotalBytes) {
        throw new Error(
          `The images on this receipt exceed the total upload size limit (${(printDocumentLimits.maximumAgentUploadTotalBytes / 1_000_000).toFixed(1)} MB).`,
        );
      }
      uploadIndex = uploads.length;
      uploadIndexByPath.set(resolvedPath, uploadIndex);
      uploads.push(Buffer.from(bytes).toString("base64"));
    }
    const rendering = canonicalImageRendering(element.rendering);
    elements.push({ type: "image", uploadIndex, alt: element.alt, ...(rendering ? { rendering } : {}) });
  }

  return {
    document: {
      version: document.version,
      theme: document.theme,
      ...(document.frame ? { frame: document.frame } : {}),
      elements,
    },
    uploads,
  };
}
