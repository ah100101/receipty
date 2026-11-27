"use client";

import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useRender } from "@base-ui/react/use-render";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "./button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

// The desktop grid owns the width of this shadcn/ui icon sidebar. The phone drawer uses Sheet.
export function Sidebar({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  return (
    <aside
      className="desktop-sidebar"
      data-slot="sidebar"
      data-state={collapsed ? "collapsed" : "expanded"}
      data-collapsible={collapsed ? "icon" : undefined}
    >
      <TooltipProvider delay={250}>{children}</TooltipProvider>
    </aside>
  );
}

export function SidebarTrigger({
  expanded,
  ...props
}: ComponentProps<typeof Button> & { expanded: boolean }) {
  const label = expanded ? "Collapse sidebar" : "Expand sidebar";
  return (
    <Button
      {...props}
      data-sidebar="trigger"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
    >
      {expanded ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
    </Button>
  );
}

export function SidebarMenuButton({ render, tooltip }: { render: ReactElement; tooltip?: string }) {
  const trigger = useRender({
    defaultTagName: "button",
    render: tooltip ? <TooltipTrigger render={render} /> : render,
    state: { sidebar: "menu-button" },
  });
  if (!tooltip) return trigger;
  return (
    <Tooltip>
      {trigger}
      <TooltipContent role="tooltip" side="right" sideOffset={8}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}
