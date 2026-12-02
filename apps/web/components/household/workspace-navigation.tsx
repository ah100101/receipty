import { fullModeEnabled } from "@/lib/environment";
import { readWorkspaceNavigation } from "@/lib/household/navigation";
import { householdSession } from "@/lib/household/session";
import { GuestNavigation, Navigation } from "./navigation";

/** The navigation for whoever is signed in. It reads the session, so the layout streams it in. */
export async function WorkspaceNavigation({ placement }: { placement: "sidebar" | "drawer" }) {
  const session = await householdSession();
  if (!session) return <GuestNavigation placement={placement} />;
  return (
    <Navigation
      placement={placement}
      personName={session.user.name}
      personPhotoMediaId={session.user.image ?? null}
      serviceMode={!fullModeEnabled()}
      navigation={await readWorkspaceNavigation(session.user.id)}
    />
  );
}
