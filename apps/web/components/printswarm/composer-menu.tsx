"use client";

import { Camera, Images, ImagePlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ReviewLink } from "./review";

export function ComposerMenu({
  base,
  suffix = "",
  onAttach,
}: {
  base: string;
  suffix?: string;
  onAttach?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Add media"
            title="Add media"
          />
        }
      >
        <Plus />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="media-menu">
        {onAttach && (
          <DropdownMenuItem onClick={onAttach}>
            <ImagePlus aria-hidden="true" />
            Attach photo
          </DropdownMenuItem>
        )}
        <DropdownMenuItem render={<ReviewLink href={base + "/booth" + suffix} />}>
          <Images aria-hidden="true" />
          Photo Booth
        </DropdownMenuItem>
        <DropdownMenuItem render={<ReviewLink href={base + "/camera" + suffix} />}>
          <Camera aria-hidden="true" />
          Camera
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
