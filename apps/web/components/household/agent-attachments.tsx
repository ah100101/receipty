"use client";
import { useRef, useState } from "react";
import { Check, FileText, ListTodo, Paperclip, Plus, StickyNote, X } from "lucide-react";
import type { MessageContent, MessagePart } from "eve/client";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listAgentAttachmentsAction, type AgentAttachmentPickerData } from "@/lib/agent/actions";
import { formatContextAttachmentsText, parseAttachedContextText } from "@/lib/agent/attachment-blocks";
import { TextPlaceholder } from "./placeholders";

export const maximumAttachmentBytesForVercelPayload = 3_000_000;
export const maximumAttachmentsPerAgentMessage = 4;
const imageResizeThresholdBytes = 1_200_000;
const maximumResizedImageSidePixels = 1600;

const allowedFileMediaTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
]);

const extensionMediaTypes: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
};

const acceptedFileExtensions =
  "image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,.md,.txt,.csv,.pdf";

export type AgentFileAttachment = {
  kind: "file";
  id: string;
  filename: string;
  mediaType: string;
  byteSize: number;
  data: Uint8Array;
  previewUrl: string | null;
};

export type AgentNoteAttachment = {
  kind: "note";
  id: string;
  title: string;
  body: string;
  scopeLabel: string;
};

export type AgentTodoAttachment = {
  kind: "todo";
  id: string;
  name: string;
  scopeLabel: string;
  tasks: { text: string; tag: string; completed: boolean }[];
};

export type AgentAttachment = AgentFileAttachment | AgentNoteAttachment | AgentTodoAttachment;

function resolveMediaType(file: File): string {
  const raw = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (allowedFileMediaTypes.has(raw)) return raw;
  const dotIndex = file.name.lastIndexOf(".");
  if (dotIndex >= 0) {
    const mapped = extensionMediaTypes[file.name.slice(dotIndex).toLowerCase()];
    if (mapped) return mapped;
  }
  return raw;
}

async function shrinkImageForAgent(file: File): Promise<{ bytes: Uint8Array; mediaType: string; blob: Blob }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    throw new Error(`This browser cannot open ${file.name}.`);
  }
  const scale = Math.min(1, maximumResizedImageSidePixels / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("This browser cannot prepare images.");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.72, 0.58]) {
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (jpeg && jpeg.size <= maximumAttachmentBytesForVercelPayload) {
      return { bytes: new Uint8Array(await jpeg.arrayBuffer()), mediaType: "image/jpeg", blob: jpeg };
    }
  }
  throw new Error(`${file.name} is too large to attach. Keep files under 3 MB.`);
}

export async function prepareAgentFileAttachment(file: File): Promise<AgentFileAttachment> {
  const mediaType = resolveMediaType(file);
  if (!allowedFileMediaTypes.has(mediaType)) {
    throw new Error(`Unsupported file type for ${file.name}. Attach a photo, PDF, or text file.`);
  }
  let bytes: Uint8Array;
  let finalMediaType = mediaType;
  let previewBlob: Blob = file;
  const isResizableRasterImage = mediaType === "image/jpeg" || mediaType === "image/png" || mediaType === "image/webp";
  if (isResizableRasterImage && file.size > imageResizeThresholdBytes) {
    const shrunk = await shrinkImageForAgent(file);
    bytes = shrunk.bytes;
    finalMediaType = shrunk.mediaType;
    previewBlob = shrunk.blob;
  } else {
    if (!file.size) throw new Error(`${file.name} is empty.`);
    if (file.size > maximumAttachmentBytesForVercelPayload) {
      throw new Error(`${file.name} is over 3 MB. Choose a smaller file.`);
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  }
  return {
    kind: "file",
    id: crypto.randomUUID(),
    filename: file.name || "attachment",
    mediaType: finalMediaType,
    byteSize: bytes.byteLength,
    data: bytes,
    previewUrl: finalMediaType.startsWith("image/") ? URL.createObjectURL(previewBlob) : null,
  };
}

export function buildAgentMessageContent(prompt: string, attachments: readonly AgentAttachment[]): MessageContent {
  const contextAttachments = attachments.filter(
    (attachment): attachment is AgentNoteAttachment | AgentTodoAttachment => attachment.kind !== "file",
  );
  const combinedText = formatContextAttachmentsText(prompt, contextAttachments);
  const fileParts: MessagePart[] = attachments
    .filter((attachment): attachment is AgentFileAttachment => attachment.kind === "file")
    .map((file) => ({
      type: "file",
      mediaType: file.mediaType,
      filename: file.filename,
      data: file.data,
    }));
  if (!fileParts.length) return combinedText;
  return [...(combinedText ? [{ type: "text" as const, text: combinedText }] : []), ...fileParts];
}

export function revokeAttachmentPreviews(attachments: readonly AgentAttachment[]) {
  for (const attachment of attachments) {
    if (attachment.kind === "file" && attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
  }
}

export function UserMessageText({ text }: { text: string }) {
  const { attachments, promptText } = parseAttachedContextText(text);
  return (
    <>
      {attachments.length > 0 && (
        <div className="agent-user-context-chips" aria-label="Attached items">
          {attachments.map((item) => (
            <span key={`${item.kind}:${item.id}`} className="agent-user-file">
              {item.kind === "note" ? <StickyNote size={14} aria-hidden="true" /> : <ListTodo size={14} aria-hidden="true" />}
              <span>{item.title}</span>
            </span>
          ))}
        </div>
      )}
      {promptText && (
        <Bubble align="end" variant="muted">
          <BubbleContent>{promptText}</BubbleContent>
        </Bubble>
      )}
    </>
  );
}

export function AgentAttachmentStrip({
  attachments,
  disabled,
  onRemove,
}: {
  attachments: readonly AgentAttachment[];
  disabled: boolean;
  onRemove: (attachment: AgentAttachment) => void;
}) {
  if (!attachments.length) return null;
  return (
    <div className="agent-attachment-strip" role="list" aria-label="Attachments">
      {attachments.map((attachment) => {
        const label =
          attachment.kind === "file"
            ? attachment.filename
            : attachment.kind === "note"
              ? attachment.title
              : attachment.name;
        return (
          <div key={`${attachment.kind}:${attachment.id}`} className="agent-attachment-chip" role="listitem">
            {attachment.kind === "file" && attachment.previewUrl ? (
              <img src={attachment.previewUrl} alt="" width={24} height={24} className="agent-attachment-thumb" />
            ) : attachment.kind === "file" ? (
              <FileText size={15} aria-hidden="true" />
            ) : attachment.kind === "note" ? (
              <StickyNote size={15} aria-hidden="true" />
            ) : (
              <ListTodo size={15} aria-hidden="true" />
            )}
            <span className="agent-attachment-name">{label}</span>
            <button
              type="button"
              className="agent-attachment-remove"
              aria-label={`Remove ${label}`}
              disabled={disabled}
              onClick={() => onRemove(attachment)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function AgentAttachmentMenu({
  attachments,
  disabled,
  onAddFiles,
  onToggleContext,
  onError,
}: {
  attachments: readonly AgentAttachment[];
  disabled: boolean;
  onAddFiles: (files: AgentFileAttachment[]) => void;
  onToggleContext: (attachment: AgentNoteAttachment | AgentTodoAttachment) => void;
  onError: (message: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preparingFiles, setPreparingFiles] = useState(false);
  const [pickerMode, setPickerMode] = useState<"note" | "todo" | null>(null);
  const [pickerData, setPickerData] = useState<AgentAttachmentPickerData | null>(null);
  const [pickerError, setPickerError] = useState("");
  const [loadingPicker, setLoadingPicker] = useState(false);

  async function openPicker(mode: "note" | "todo") {
    setPickerMode(mode);
    setPickerError("");
    setLoadingPicker(true);
    try {
      const data = await listAgentAttachmentsAction();
      if (!data) throw new Error("Sign in again to attach items.");
      setPickerData(data);
    } catch (error) {
      setPickerError(error instanceof Error ? error.message : "Could not load items. Try again.");
    } finally {
      setLoadingPicker(false);
    }
  }

  async function handlePickedFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    onError("");
    const existingFiles = attachments.filter((item): item is AgentFileAttachment => item.kind === "file");
    const remainingSlots = maximumAttachmentsPerAgentMessage - existingFiles.length;
    if (remainingSlots <= 0) {
      onError(`Attach at most ${maximumAttachmentsPerAgentMessage} files per message.`);
      return;
    }
    const picked = Array.from(fileList).slice(0, remainingSlots);
    const existingBytes = existingFiles.reduce((total, item) => total + item.byteSize, 0);
    const prepared: AgentFileAttachment[] = [];
    setPreparingFiles(true);
    try {
      let totalBytes = existingBytes;
      for (const file of picked) {
        const attachment = await prepareAgentFileAttachment(file);
        if (totalBytes + attachment.byteSize > maximumAttachmentBytesForVercelPayload) {
          if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
          throw new Error("Keep total attached files under 3 MB per message.");
        }
        totalBytes += attachment.byteSize;
        prepared.push(attachment);
      }
      if (prepared.length) onAddFiles(prepared);
      if (fileList.length > remainingSlots) {
        onError(
          `Only the first ${remainingSlots} ${remainingSlots === 1 ? "file was" : "files were"} attached (max ${maximumAttachmentsPerAgentMessage}).`,
        );
      }
    } catch (error) {
      revokeAttachmentPreviews(prepared);
      onError(error instanceof Error ? error.message : "This file could not be attached.");
    } finally {
      setPreparingFiles(false);
    }
  }

  const isAttached = (kind: "note" | "todo", id: string) =>
    attachments.some((item) => item.kind === kind && item.id === id);

  return (
    <>
      <input
        ref={fileInput}
        className="sr-only"
        tabIndex={-1}
        type="file"
        multiple
        accept={acceptedFileExtensions}
        aria-label="Attach photo or file"
        onChange={(event) => {
          const files = event.target.files;
          void handlePickedFiles(files);
          event.target.value = "";
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              type="button"
              disabled={disabled || preparingFiles}
              aria-label="Attach to message"
              title="Attach to message"
            />
          }
        >
          <Plus aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="media-menu">
          <DropdownMenuItem disabled={disabled || preparingFiles} onClick={() => fileInput.current?.click()}>
            <Paperclip aria-hidden="true" />
            Photo or file
          </DropdownMenuItem>
          <DropdownMenuItem disabled={disabled} onClick={() => void openPicker("note")}>
            <StickyNote aria-hidden="true" />
            Attach note
          </DropdownMenuItem>
          <DropdownMenuItem disabled={disabled} onClick={() => void openPicker("todo")}>
            <ListTodo aria-hidden="true" />
            Attach to-do list
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={pickerMode !== null} onOpenChange={(open) => !open && setPickerMode(null)}>
        <DialogContent className="form-dialog attachment-picker-dialog" showCloseButton>
          <DialogTitle>{pickerMode === "note" ? "Attach a note" : "Attach a to-do list"}</DialogTitle>
          {pickerError ? (
            <p className="error" role="alert">
              {pickerError}
            </p>
          ) : loadingPicker && !pickerData ? (
            <div className="stack compact" aria-busy="true">
              <TextPlaceholder width="12em" />
              <TextPlaceholder width="9em" />
            </div>
          ) : pickerMode === "note" ? (
            pickerData?.notes.length ? (
              <ul className="attachment-picker-list">
                {pickerData.notes.map((entry) => {
                  const selected = isAttached("note", entry.id);
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className="attachment-picker-item"
                        data-selected={selected || undefined}
                        onClick={() => {
                          onToggleContext({ kind: "note", ...entry });
                          setPickerMode(null);
                        }}
                      >
                        <StickyNote size={16} aria-hidden="true" />
                        <span className="attachment-picker-copy">
                          <strong>{entry.title}</strong>
                          <small>{entry.scopeLabel}</small>
                        </span>
                        {selected && <Check size={16} aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-meta">No notes yet. Create one in Notes first.</p>
            )
          ) : pickerData?.todoLists.length ? (
            <ul className="attachment-picker-list">
              {pickerData.todoLists.map((list) => {
                const selected = isAttached("todo", list.id);
                const openCount = list.tasks.filter((task) => !task.completed).length;
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      className="attachment-picker-item"
                      data-selected={selected || undefined}
                      onClick={() => {
                        onToggleContext({ kind: "todo", ...list });
                        setPickerMode(null);
                      }}
                    >
                      <ListTodo size={16} aria-hidden="true" />
                      <span className="attachment-picker-copy">
                        <strong>{list.name}</strong>
                        <small>
                          {list.scopeLabel} · {openCount} open
                        </small>
                      </span>
                      {selected && <Check size={16} aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-meta">No to-do lists yet. Create one in To-do first.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
