"use client";
import type { ReactNode } from "react";
import { Plus } from "lucide-react";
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
  todoHref,
  children,
}: {
  base: string;
  suffix?: string;
  todoHref: string;
  children?: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" type="button" aria-label="More print actions" />
        }
      >
        <Plus />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        {children}
        <DropdownMenuItem render={<ReviewLink href={base + "/booth" + suffix} />}>
          Photo Booth
        </DropdownMenuItem>
        <DropdownMenuItem render={<ReviewLink href={base + "/camera" + suffix} />}>
          Camera
        </DropdownMenuItem>
        <DropdownMenuItem render={<ReviewLink href={todoHref} />}>To-do</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
