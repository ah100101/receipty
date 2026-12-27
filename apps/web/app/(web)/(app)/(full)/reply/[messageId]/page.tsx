import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { resolveReplyTarget } from "@/lib/household/replies";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";

// Opt out of Next.js instant-navigation validation for this redirect-first route, matching sign-in/page.tsx.
export const instant = false;

export const metadata = {
  title: "Reply",
  description: "Reply to a printed Receipty receipt.",
};

export default async function Page({ params }: PageProps<"/reply/[messageId]">) {
  const { messageId } = await params;
  if (!isUuid(messageId)) notFound();
  const person = await requireFullModePerson(`/reply/${messageId}`);
  const target = await resolveReplyTarget(person, messageId);
  if (!target) notFound();
  if (target.kind === "redirect") redirect(target.href);

  return (
    <Workspace>
      <PageHeader title="Reply" />
      <div className="content stack">
        {target.kind === "choose-printer" && (
          <>
            <h2>
              {target.senderName} is at more than one printer in {target.groupName}.
            </h2>
            <p>Choose which printer to reply to:</p>
            <div className="stack compact">
              {target.printers.map((printer) => (
                <p key={printer.id}>
                  <Link className="text-link" href={`/groups/${target.groupId}?toPrinter=${printer.id}`}>
                    Reply to {printer.name}
                  </Link>
                </p>
              ))}
            </div>
          </>
        )}
        {target.kind === "for-someone-else" && (
          <h2>This receipt is for {target.addressedToName}.</h2>
        )}
        {target.kind === "self-message" && (
          <>
            <h2>You sent this receipt to yourself.</h2>
            <p>
              <Link className="text-link" href={`/groups/${target.groupId}`}>
                Open {target.groupName}
              </Link>
            </p>
          </>
        )}
        {target.kind === "from-own-printer" && (
          <>
            <h2>This receipt came from your printer.</h2>
            <p>
              <Link className="text-link" href={`/groups/${target.groupId}`}>
                Open {target.groupName}
              </Link>
            </p>
          </>
        )}
        {target.kind === "sender-left-group" && (
          <>
            <h2>
              {target.isDirectMessage
                ? `${target.departedName} is no longer in this group.`
                : `${target.departedName}’s printer is no longer in this group.`}
            </h2>
            <p>
              <Link className="text-link" href={`/groups/${target.groupId}`}>
                Open {target.groupName}
              </Link>
            </p>
          </>
        )}
        {target.kind === "not-in-group" && <h2>You are no longer in this group.</h2>}
        {target.kind === "no-access" && (
          <h2>This receipt went to printers you are not part of.</h2>
        )}
      </div>
    </Workspace>
  );
}
