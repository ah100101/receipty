import Link from "next/link";
import { Suspense, use, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { AppMark } from "./identity";
import { NavigationDrawerTrigger } from "./navigation";
import { TextPlaceholder } from "./placeholders";

// Every page in the workspace is a Workspace column that starts with a PageHeader. What a page shows
// at once and what it reads streams in behind its skeleton: docs/design.md, "Loading".

/** A page inside a printer says so, and the navigation's skeleton then shows that printer's own rows. */
export function Workspace({ section, children }: { section?: "printer"; children: ReactNode }) {
  return (
    <div className="main-column" data-section={section}>
      {children}
    </div>
  );
}

export type BackLinkTarget = { href: string; parent: string };

/**
 * `label` shows the parent's name beside the arrow. `mobile-icon` shows only the arrow, and only below
 * 1024 px, where no sidebar shows the way back. `icon` always shows only the arrow.
 */
type BackLinkDisplay = "label" | "mobile-icon" | "icon";

/**
 * Below 1024 px every header starts with the app mark, one tap from home. `back.to` is a promise when
 * the link needs the page's data, and then the link streams in.
 */
export function PageHeader({
  title,
  icon,
  back,
  action,
}: {
  title: ReactNode;
  icon?: ReactNode;
  back?: { display: BackLinkDisplay; to: BackLinkTarget | Promise<BackLinkTarget> };
  action?: ReactNode;
}) {
  return (
    <header className={back?.display === "label" ? "page-header detail-header" : "page-header"}>
      {/* Home is the page a person lands on after signing in. */}
      <Link className="header-home" href="/" aria-label="Receipty home" title="Receipty home">
        <AppMark />
      </Link>
      {back &&
        ("then" in back.to ? (
          <Suspense fallback={<BackLinkPlaceholder display={back.display} />}>
            <StreamedBackLink display={back.display} to={back.to} />
          </Suspense>
        ) : (
          <BackLink display={back.display} to={back.to} />
        ))}
      {!back && icon}
      <h1>{title}</h1>
      <div className="header-actions">
        {action}
        <NavigationDrawerTrigger />
      </div>
    </header>
  );
}

function BackLink({ display, to }: { display: BackLinkDisplay; to: BackLinkTarget }) {
  return (
    <Link
      className="header-back"
      data-display={display === "label" ? undefined : display}
      href={to.href}
      aria-label={"Back to " + to.parent}
      title={"Back to " + to.parent}
    >
      <ArrowLeft aria-hidden="true" />
      {display === "label" && <span>{to.parent}</span>}
    </Link>
  );
}

function StreamedBackLink({ display, to }: { display: BackLinkDisplay; to: Promise<BackLinkTarget> }) {
  return <BackLink display={display} to={use(to)} />;
}

/** The arrow, without a link yet, so the header keeps its shape while the link's address loads. */
function BackLinkPlaceholder({ display }: { display: BackLinkDisplay }) {
  return (
    <span className="header-back" data-display={display === "label" ? undefined : display} aria-hidden="true">
      <ArrowLeft />
      {display === "label" && <TextPlaceholder width="5em" />}
    </span>
  );
}

/** A page whose title depends on what it finds, so its title and content stream in together. */
export function TitledContent({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="content stack">{children}</div>
    </>
  );
}
