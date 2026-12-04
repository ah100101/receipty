import { fullModeEnabled } from "@/lib/environment";
import { messageAudienceSchema } from "@receipty/shared/message-audience";
import { describeMessageAudience } from "@/lib/household/messages";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { noStore } from "@/lib/print/http";

/** Describes where an Eve group-message draft would go, for the approval card in private chat. */
export async function POST(request: Request, { params }: RouteContext<"/api/groups/[groupId]/describe-audience">) {
  if (!fullModeEnabled()) return new Response(null, { status: 404, headers: noStore });
  const { groupId } = await params;
  if (!isUuid(groupId)) return Response.json({ destination: null }, { status: 400, headers: noStore });
  const session = await householdSession();
  if (!session) return Response.json({ destination: null }, { status: 401, headers: noStore });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ destination: null }, { status: 400, headers: noStore });
  }
  const parsed = messageAudienceSchema.safeParse(body);
  if (!parsed.success) return Response.json({ destination: null }, { status: 422, headers: noStore });
  const destination = await describeMessageAudience({ userId: session.user.id }, groupId, parsed.data);
  return Response.json({ destination }, { headers: noStore });
}
