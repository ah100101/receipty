import { gateway, NoTranscriptGeneratedError, transcribe, type TranscriptionResult } from "ai";
import { readAiAllowance, recordAiUsage } from "./usage";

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
  if (typeof result.durationInSeconds === "number" && Number.isFinite(result.durationInSeconds) && result.durationInSeconds >= 0) {
    return (result.durationInSeconds / 3600) * openaiTranscribeHourlyCostUsd;
  }
  throw new Error("AI Gateway did not report transcription cost or audio duration.");
}

export type VoiceTranscriptionResult =
  | { outcome: "transcribed"; text: string; usageRecorded: boolean }
  | { outcome: "empty"; usageRecorded: boolean }
  | { outcome: "exhausted" };

export type TranscribeAgentVoiceDependencies = {
  readAllowance?: typeof readAiAllowance;
  recordUsage?: typeof recordAiUsage;
  runTranscribe?: (input: {
    audio: Uint8Array;
    abortSignal?: AbortSignal;
  }) => Promise<Pick<TranscriptionResult, "text" | "providerMetadata" | "durationInSeconds">>;
};

async function runGatewayTranscribe({ audio, abortSignal }: { audio: Uint8Array; abortSignal?: AbortSignal }) {
  return transcribe({
    model: gateway.transcriptionModel(transcriptionModelId),
    audio,
    providerOptions: { openai: { language: "en" } },
    abortSignal,
  });
}

/**
 * Transcribes an ephemeral spoken prompt for a printer's private agent chat via Vercel AI Gateway
 * and meters the cost against the printer's monthly AI allowance.
 */
export async function transcribeAgentVoice(
  {
    audio,
    requestId,
    ownershipPeriodId,
    abortSignal,
  }: {
    audio: Uint8Array;
    requestId: string;
    ownershipPeriodId: string;
    abortSignal?: AbortSignal;
  },
  dependencies: TranscribeAgentVoiceDependencies = {},
): Promise<VoiceTranscriptionResult> {
  const readAllowance = dependencies.readAllowance ?? readAiAllowance;
  const recordUsage = dependencies.recordUsage ?? recordAiUsage;
  const runTranscribe = dependencies.runTranscribe ?? runGatewayTranscribe;

  const allowance = await readAllowance(ownershipPeriodId);
  if (allowance.exhausted) return { outcome: "exhausted" };

  let result: Pick<TranscriptionResult, "text" | "providerMetadata" | "durationInSeconds">;
  try {
    result = await runTranscribe({ audio, abortSignal });
  } catch (error) {
    if (NoTranscriptGeneratedError.isInstance(error)) return { outcome: "empty", usageRecorded: false };
    throw error;
  }

  const costUsd = resolveTranscriptionCostUsd(result);
  await recordUsage({
    eventIdempotencyKey: `voice:${requestId}`,
    ownershipPeriodId,
    costUsd,
  });

  const text = result.text.trim();
  if (!text) return { outcome: "empty", usageRecorded: true };
  return { outcome: "transcribed", text, usageRecorded: true };
}
