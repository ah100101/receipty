"use client";
import { useEffect, useId, useState, useTransition, type RefObject } from "react";
import { unstable_rethrow } from "next/navigation";

/**
 * Runs one action at a time for a control and shows its failure message. Pass `pending` to the
 * control's Button, which then shows its spinner. Pass `focusOnError` to move focus to a field
 * after React commits `aria-invalid` and the error message.
 */
export function useOperation(focusOnError?: RefObject<HTMLElement | null>) {
  const errorId = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (error) focusOnError?.current?.focus();
  }, [error, focusOnError]);
  function run(action: () => Promise<void>) {
    setError("");
    start(async () => {
      try {
        await action();
      } catch (cause) {
        // An action that redirects throws Next's redirect, which Next handles. It is not a failure to show.
        unstable_rethrow(cause);
        setError(cause instanceof Error ? cause.message : "Please try again.");
      }
    });
  }
  return {
    pending,
    error,
    errorId,
    run,
    feedback: error && (
      <p id={errorId} className="error" role="alert">
        {error}
      </p>
    ),
  };
}
