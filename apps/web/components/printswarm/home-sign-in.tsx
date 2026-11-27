"use client";

import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { associatedPrinters } from "@/lib/prototype/data";
import { reviewHref, useReview } from "./review";

export function HomeSignIn() {
  const { data, query, viewer, scenario } = useReview();
  const router = useRouter();

  function signIn() {
    const signedInScenario = scenario === "guest" ? "normal" : scenario;
    const printer = associatedPrinters(data.printers, viewer, signedInScenario)[0];
    router.replace(
      reviewHref(printer ? "/printers/" + printer.id : "/account", query, {
        scenario: signedInScenario,
      }),
    );
  }

  return (
    <Button onClick={signIn}>
      <KeyRound aria-hidden="true" />
      Sign in with a passkey
    </Button>
  );
}
