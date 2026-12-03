"use client";
import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";

/**
 * Runs one action at a time for a control and shows its failure message. Pass `pending` to the
 * control's Button, which then shows its spinner.
 */
export function useOperation() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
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
    run,
    feedback: error && (
      <p className="error" role="alert">
        {error}
      </p>
    ),
  };
}
