import { generateText, Output } from "ai";
import { z } from "zod";

// The booth's words: a short caption for each of the three photos, in the mood the person chose,
// and a made-up title for each person in them, for the strips at a party printer.

export type BoothTone = "Roast" | "Compliment";

const boothWordsSchema = z.object({
  captions: z.array(z.string().min(1).max(60)).length(3),
  people: z.array(z.string().min(1).max(32)).max(8),
});
export type BoothWords = z.infer<typeof boothWordsSchema>;

const toneGuidance: Record<BoothTone, string> = {
  Roast:
    "Roast mode: gentle, playful teasing about the poses, the props and the scene, like a friend at a party. Never about bodies, faces, age, weight, skin, gender, disability or anything people cannot change.",
  Compliment: "Compliment mode: warm, specific and a little funny, about the poses, the props and the scene.",
};

/**
 * Writes the captions and, when asked, a title for each person, such as "The Table Captain".
 * Returns what the model wrote and what the call cost, which the caller records.
 */
export async function writeBoothWords(
  photos: Buffer[],
  tone: BoothTone,
  namePeople: boolean,
): Promise<{ words: BoothWords; costUsd: number }> {
  const result = await generateText({
    model: process.env.PRINTSWARM_AGENT_MODEL ?? "anthropic/claude-sonnet-5.5",
    output: Output.object({ schema: boothWordsSchema }),
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              "These are three photos from a photo booth, in order. They print on a thermal receipt printer.",
              `Write one caption of at most 60 characters for each photo. ${toneGuidance[tone]}`,
              "Each caption stands alone under its photo, so do not number them or say which photo it is.",
              "Use plain words in the Latin alphabet, with no emoji or hashtags.",
              namePeople
                ? "Then give each person you can see a made-up title of at most 32 characters drawn from what they are doing, such as \"The Table Captain\". List one per person, left to right. Never guess names, and never describe how anyone looks."
                : "Return an empty list of people.",
            ].join(" "),
          },
          ...photos.map((photo) => ({ type: "file" as const, mediaType: "image/jpeg", data: photo })),
        ],
      },
    ],
  });
  const cost = Number(result.providerMetadata?.gateway?.cost);
  if (!Number.isFinite(cost)) throw new Error("AI Gateway did not report what the booth's captions cost.");
  return { words: result.output, costUsd: cost };
}
