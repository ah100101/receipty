import { revalidateTag } from "next/cache";
import { aiAllowanceTag } from "@/lib/cache-tags";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession } from "@/lib/household/session";
import { noStore } from "@/lib/http";
import { isUuid } from "@/lib/uuid";
import { isSupportedVoiceAudioBytes, maximumVoiceRecordingBytes, transcribeVoice } from "@/lib/agent/transcribe";
import { readAiAllowance, serializeAiAllowance, type AiAllowance } from "@/lib/agent/usage";

const refused = (reason: string, status: number) =>
  Response.json({ outcome: "refused", reason }, { status, headers: noStore });

const exhaustedResponse = (allowance: AiAllowance) =>
  Response.json(
    {
      outcome: "exhausted",
      reason: "This printer's AI allowance is used up for the month.",
      allowance: serializeAiAllowance(allowance),
    },
    { status: 429, headers: noStore },
  );

export async function POST(request: Request, { params }: RouteContext<"/api/printers/[printerId]/transcriptions">) {
  if (!fullModeEnabled()) return new Response(null, { status: 404, headers: noStore });

  const { printerId } = await params;
  if (!isUuid(printerId)) return refused("This printer address is not valid.", 400);

  const session = await householdSession();
  if (!session) return refused("Sign in again to use voice.", 401);

  const [printer] = await memberPrinters(session.user.id, printerId);
  if (!printer) return refused("You no longer have access to this printer.", 403);

  const requestId = request.headers.get("x-transcription-id");
  if (!isUuid(requestId)) return refused("This voice request is missing an identifier.", 400);

  const currentAllowance = await readAiAllowance(printerId);
  if (currentAllowance.exhausted) return exhaustedResponse(currentAllowance);

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null && Number(contentLengthHeader) > maximumVoiceRecordingBytes) {
    return refused("That recording is too long. Try a shorter voice message.", 413);
  }

  const audio = new Uint8Array(await request.arrayBuffer());
  if (!audio.byteLength) return refused("No audio was recorded. Try again.", 400);
  if (audio.byteLength > maximumVoiceRecordingBytes) {
    return refused("That recording is too long. Try a shorter voice message.", 413);
  }
  if (!isSupportedVoiceAudioBytes(audio)) {
    return refused("This browser's audio format is not supported. Try typing instead.", 422);
  }

  try {
    const result = await transcribeVoice({
      audio,
      requestId,
      ownershipPeriodId: printerId,
      abortSignal: request.signal,
    });
    if (result.outcome === "exhausted") return exhaustedResponse(result.allowance);
    if (result.usageRecorded) {
      revalidateTag(aiAllowanceTag(printerId), { expire: 0 });
    }
    const allowance = serializeAiAllowance(result.allowance);
    if (result.outcome === "empty") {
      return Response.json({ outcome: "empty", allowance }, { headers: noStore });
    }
    return Response.json({ outcome: "transcribed", text: result.text, allowance }, { headers: noStore });
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499, headers: noStore });
    console.error("Voice transcription failed", error);
    return refused("Could not transcribe your voice. Try again.", 502);
  }
}
