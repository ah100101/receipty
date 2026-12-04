"use client";
import Link from "next/link";
import { Camera, ImagePlus, Images, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * The composer's + menu, the way into capture. `captureBase` is the printer's or group's address, and
 * `captureQuery` keeps who a group slip is for. Composers that take a photo file pass `onAttachPhoto`.
 */
export function ComposerMenu({
  captureBase,
  captureQuery = "",
  onAttachPhoto,
  photoUploading = false,
}: {
  captureBase: string;
  captureQuery?: string;
  onAttachPhoto?: () => void;
  photoUploading?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" type="button" aria-label="Add media" title="Add media" />}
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
        <DropdownMenuItem render={<Link href={captureBase + "/booth" + captureQuery} />}>
          <Images aria-hidden="true" />
          Photo Booth
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={captureBase + "/camera" + captureQuery} />}>
          <Camera aria-hidden="true" />
          Camera
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
