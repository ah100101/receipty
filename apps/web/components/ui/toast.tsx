"use client";

import * as React from "react";
import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const defaultToastTimeoutMilliseconds = 10_000;

function ToastViewport({ className, ...props }: ToastPrimitive.Viewport.Props) {
  const { toasts } = ToastPrimitive.useToastManager();
  return (
    <ToastPrimitive.Portal>
      <ToastPrimitive.Viewport
        data-slot="toast-viewport"
        className={cn(
          "pointer-events-none fixed top-[max(12px,calc(8px+env(safe-area-inset-top)))] left-1/2 z-40 flex w-full max-w-[min(calc(100%-24px),28rem)] -translate-x-1/2 flex-col gap-2 outline-none",
          className,
        )}
        {...props}
      >
        {toasts.map((toast) => (
          <ToastPrimitive.Root
            key={toast.id}
            toast={toast}
            swipeDirection="up"
            data-slot="toast-root"
            className="pointer-events-auto rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-surface px-4 py-3 text-body text-ink shadow-none outline-none transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-ending-style:opacity-0 data-limited:opacity-0 data-starting-style:opacity-0"
          >
            <ToastPrimitive.Content
              data-slot="toast-content"
              className="flex items-start justify-between gap-3"
            >
              <div className="grid min-w-0 gap-1">
                {toast.title && (
                  <ToastPrimitive.Title data-slot="toast-title" className="text-body text-ink">
                    {toast.title}
                  </ToastPrimitive.Title>
                )}
                {toast.description && (
                  <ToastPrimitive.Description
                    data-slot="toast-description"
                    className="text-meta text-pretty text-ink-muted"
                  >
                    {toast.description}
                  </ToastPrimitive.Description>
                )}
              </div>
              <ToastPrimitive.Close
                data-slot="toast-close"
                render={<Button variant="ghost" size="icon" className="-mt-1.5 -mr-2" />}
              >
                <XIcon aria-hidden="true" />
                <span className="sr-only">Dismiss</span>
              </ToastPrimitive.Close>
            </ToastPrimitive.Content>
          </ToastPrimitive.Root>
        ))}
      </ToastPrimitive.Viewport>
    </ToastPrimitive.Portal>
  );
}

function ToastProvider({
  children,
  timeout = defaultToastTimeoutMilliseconds,
  limit = 2,
  ...props
}: ToastPrimitive.Provider.Props) {
  return (
    <ToastPrimitive.Provider timeout={timeout} limit={limit} {...props}>
      {children}
      <ToastViewport />
    </ToastPrimitive.Provider>
  );
}

const useToastManager = ToastPrimitive.useToastManager;

export { ToastProvider, useToastManager };
