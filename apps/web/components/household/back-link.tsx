import { Suspense } from "react";
import { BackLink, BackLinkPlaceholder, type BackLinkDisplay, type BackLinkTarget, type PageHeaderBack } from "./page-frame";

async function ResolvedBackLink({ display, load }: { display: BackLinkDisplay; load: () => Promise<BackLinkTarget> }) {
  return <BackLink display={display} to={await load()} />;
}

/** Defers an async back-link lookup into PageHeader's own Suspense boundary. */
export function deferredBack(display: BackLinkDisplay, load: () => Promise<BackLinkTarget>): PageHeaderBack {
  return {
    display,
    content: (
      <Suspense fallback={<BackLinkPlaceholder display={display} />}>
        <ResolvedBackLink display={display} load={load} />
      </Suspense>
    ),
  };
}
