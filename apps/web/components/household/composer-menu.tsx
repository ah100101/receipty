"use client";
import Link from "next/link";
import { Camera, Images, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The composer's + menu, the way into capture. `captureBase` is the printer's or group's address. */
export function ComposerMenu({ captureBase }: { captureBase: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" type="button" aria-label="Add media" title="Add media" />}
      >
        <Plus />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="media-menu">
        <DropdownMenuItem render={<Link href={captureBase + "/booth"} />}>
          <Images aria-hidden="true" />
          Photo Booth
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={captureBase + "/camera"} />}>
          <Camera aria-hidden="true" />
          Camera
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
