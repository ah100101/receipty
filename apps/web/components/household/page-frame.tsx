import Link from "next/link";
import { Suspense, use, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { NavigationDrawerTrigger } from "./navigation";

// Every page in the workspace is a Workspace column that starts with a PageHeader. What a page shows
// at once and what it reads streams in behind placeholders: docs/design.md, "Loading".

export function Workspace({ children }: { children: ReactNode }) {
  return <div className="main-column">{children}</div>;
}

export type BackLinkTarget = { href: string; parent: string };

/**
 * `label` shows the parent's name beside the arrow. `mobile-icon` shows only the arrow, and only below
 * 1024 px, where no sidebar shows the way back. `icon` always shows only the arrow.
 */
type BackLinkDisplay = "label" | "mobile-icon" | "icon";

/** `back.to` is a promise when the link needs the page's data, and then the link streams in. */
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
      {display === "label" && <span className="placeholder text-placeholder" />}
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

/** Stands in for a whole page, header included, while it streams in. */
export function PagePlaceholder({ back }: { back?: BackLinkTarget }) {
  return (
    <>
      <PageHeader title={<TitlePlaceholder />} back={back && { display: "label", to: back }} />
      <ContentPlaceholder />
    </>
  );
}

/** Stands in for a title that is a name, such as a group's, while it streams in. */
export function TitlePlaceholder() {
  return <span className="placeholder title-placeholder" aria-hidden="true" />;
}

/** Stands in for a page's content while it streams in. */
export function ContentPlaceholder() {
  return (
    <div className="content placeholder-content" aria-busy="true">
      <span className="placeholder" />
      <span className="placeholder" />
      <span className="placeholder" />
    </div>
  );
}

/** Stands in for the sidebar's or the drawer's navigation while the session is read. */
export function NavigationPlaceholder() {
  return (
    <div className="navigation-placeholder" aria-busy="true">
      <span className="placeholder" />
      <span className="placeholder" />
      <span className="placeholder" />
    </div>
  );
}
