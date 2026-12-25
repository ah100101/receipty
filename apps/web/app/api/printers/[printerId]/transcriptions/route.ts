import { revalidateTag } from "next/cache";
import { aiAllowanceTag } from "@/lib/cache-tags";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession } from "@/lib/household/session";
import { noStore } from "@/lib/http";
import { isUuid } from "@/lib/uuid";
import { isSupportedVoiceAudioBytes, maximumVoiceRecordingBytes, transcribeAgentVoice } from "@/lib/agent/transcribe";

/**
 * Transcribes a short voice recording from a signed-in member's private agent chat.
 * Audio is processed ephemerally and never stored. Uses a route handler so recordings
 * over Next's 1 MB Server Action limit work cleanly and support AbortController cancellation.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/printers/[printerId]/transcriptions">) {
  if (!fullModeEnabled()) return new Response(null, { status: 404, headers: noStore });

  const { printerId } = await params;
  if (!isUuid(printerId)) {
    return Response.json({ outcome: "refused", reason: "This printer address is not valid." }, { status: 400, headers: noStore });
  }

  const session = await householdSession();
  if (!session) {
    return Response.json({ outcome: "refused", reason: "Sign in again to use voice." }, { status: 401, headers: noStore });
  }

  const [printer] = await memberPrinters(session.user.id, printerId);
  if (!printer) {
    return Response.json({ outcome: "refused", reason: "You no longer have access to this printer." }, { status: 403, headers: noStore });
  }

  const requestId = request.headers.get("x-transcription-id");
  if (!isUuid(requestId)) {
    return Response.json({ outcome: "refused", reason: "This voice request is missing an identifier." }, { status: 400, headers: noStore });
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null && Number(contentLengthHeader) > maximumVoiceRecordingBytes) {
    return Response.json(
      { outcome: "refused", reason: "That recording is too long. Keep voice messages under 2 minutes." },
      { status: 413, headers: noStore },
    );
  }

  const audio = new Uint8Array(await request.arrayBuffer());
  if (!audio.byteLength) {
    return Response.json({ outcome: "refused", reason: "No audio was recorded. Try again." }, { status: 400, headers: noStore });
  }
  if (audio.byteLength > maximumVoiceRecordingBytes) {
    return Response.json(
      { outcome: "refused", reason: "That recording is too long. Keep voice messages under 2 minutes." },
      { status: 413, headers: noStore },
    );
  }
  if (!isSupportedVoiceAudioBytes(audio)) {
    return Response.json(
      { outcome: "refused", reason: "This browser's audio format is not supported. Try typing instead." },
      { status: 422, headers: noStore },
    );
  }

  try {
    const result = await transcribeAgentVoice({
      audio,
      requestId,
      ownershipPeriodId: printerId,
      abortSignal: request.signal,
    });
    if (result.outcome === "exhausted") {
      return Response.json(
        { outcome: "refused", reason: "This printer's AI allowance is used up for the month." },
        { status: 429, headers: noStore },
      );
    }
    if (result.usageRecorded) {
      revalidateTag(aiAllowanceTag(printerId), { expire: 0 });
    }
    if (result.outcome === "empty") {
      return Response.json({ outcome: "empty" }, { headers: noStore });
    }
    return Response.json({ outcome: "transcribed", text: result.text }, { headers: noStore });
  } catch (error) {
    if (request.signal.aborted) {
      return new Response(null, { status: 499, headers: noStore });
    }
    console.error("Agent voice transcription failed", error);
    return Response.json(
      { outcome: "refused", reason: "Could not transcribe your voice. Try again." },
      { status: 502, headers: noStore },
    );
  }
}
