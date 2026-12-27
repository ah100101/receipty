import { gateway, NoTranscriptGeneratedError, transcribe, type TranscriptionResult } from "ai";
import { readAiAllowance, recordAiUsage, type AiAllowance } from "./usage";

export const transcriptionModelId = "openai/gpt-transcribe";
export const maximumVoiceRecordingBytes = 3_000_000;
const openaiTranscribeHourlyCostUsd = 0.27;

export function isSupportedVoiceAudioBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16 || bytes.byteLength > maximumVoiceRecordingBytes) return false;
  const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  const isWav =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45;
  return isWebm || isMp4 || isOgg || isWav;
}

export function resolveTranscriptionCostUsd(
  result: Pick<TranscriptionResult, "providerMetadata" | "durationInSeconds">,
): number {
  const gatewayMeta = result.providerMetadata?.gateway;
  const reportedCost =
    gatewayMeta && typeof gatewayMeta === "object" && "cost" in gatewayMeta ? Number(gatewayMeta.cost) : Number.NaN;
  if (Number.isFinite(reportedCost) && reportedCost >= 0) return reportedCost;
  if (
    typeof result.durationInSeconds === "number" &&
    Number.isFinite(result.durationInSeconds) &&
    result.durationInSeconds >= 0
  ) {
    return (result.durationInSeconds / 3600) * openaiTranscribeHourlyCostUsd;
  }
  throw new Error("AI Gateway did not report transcription cost or audio duration.");
}

export type VoiceTranscriptionResult =
  | { outcome: "transcribed"; text: string; usageRecorded: boolean; allowance: AiAllowance }
  | { outcome: "empty"; usageRecorded: boolean; allowance: AiAllowance }
  | { outcome: "exhausted"; allowance: AiAllowance };

export async function transcribeVoice({
  audio,
  requestId,
  ownershipPeriodId,
  abortSignal,
}: {
  audio: Uint8Array;
  requestId: string;
  ownershipPeriodId: string;
  abortSignal?: AbortSignal;
}): Promise<VoiceTranscriptionResult> {
  const initialAllowance = await readAiAllowance(ownershipPeriodId);
  if (initialAllowance.exhausted) return { outcome: "exhausted", allowance: initialAllowance };

  let result: TranscriptionResult;
  try {
    result = await transcribe({
      model: gateway.transcriptionModel(transcriptionModelId),
      audio,
      providerOptions: { openai: { language: "en" } },
      abortSignal,
    });
  } catch (error) {
    if (NoTranscriptGeneratedError.isInstance(error)) {
      return { outcome: "empty", usageRecorded: false, allowance: initialAllowance };
    }
    throw error;
  }

  const costUsd = resolveTranscriptionCostUsd(result);
  await recordAiUsage({
    eventIdempotencyKey: `voice:${requestId}`,
    ownershipPeriodId,
    costUsd,
  });
  const updatedAllowance = await readAiAllowance(ownershipPeriodId);

  const text = result.text.trim();
  if (!text) return { outcome: "empty", usageRecorded: true, allowance: updatedAllowance };
  return { outcome: "transcribed", text, usageRecorded: true, allowance: updatedAllowance };
}
