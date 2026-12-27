"use client";
import Link from "next/link";
import { Camera, ImagePlus, Images, Mic, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * The group composer's + menu: attaching a photo, dictating a caption when a photo is attached, or
 * opening Camera / Photo Booth addressed to that group or person.
 */
export function ComposerMenu({
  captureBase,
  captureQuery = "",
  captureDisabled = false,
  onAttachPhoto,
  onDictateCaption,
  photoUploading = false,
  pending = false,
  disabled = false,
}: {
  captureBase: string;
  captureQuery?: string;
  captureDisabled?: boolean;
  onAttachPhoto?: () => void;
  onDictateCaption?: () => void;
  photoUploading?: boolean;
  pending?: boolean;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            type="button"
            pending={pending}
            disabled={disabled}
            aria-label="Add media"
            title="Add media"
          />
        }
      >
        <Plus aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="media-menu">
        {onAttachPhoto && (
          <DropdownMenuItem disabled={photoUploading} onClick={onAttachPhoto}>
            <ImagePlus aria-hidden="true" />
            Attach photo
          </DropdownMenuItem>
        )}
        {onDictateCaption && (
          <DropdownMenuItem onClick={onDictateCaption}>
            <Mic aria-hidden="true" />
            Dictate caption
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={captureDisabled} render={<Link href={captureBase + "/booth" + captureQuery} />}>
          <Images aria-hidden="true" />
          Photo Booth
        </DropdownMenuItem>
        <DropdownMenuItem disabled={captureDisabled} render={<Link href={captureBase + "/camera" + captureQuery} />}>
          <Camera aria-hidden="true" />
          Camera
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
