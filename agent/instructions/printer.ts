import { defineDynamic, defineInstructions } from "eve/instructions";

/**
 * The printer lends its name and voice to the agent, and the agent knows who it is talking with.
 * Current local time is passed per turn via clientContext (in channels/eve.ts) or the scheduled
 * run prompt (in schedules/tasks.ts), keeping this system instruction stable for prompt caching.
 */
export default defineDynamic((ctx) => {
  // Prefer `current` so printer renames, voice edits, and display name updates take effect mid-session.
  const attributes = ctx.session.auth.current?.attributes ?? ctx.session.auth.initiator?.attributes;
  if (typeof attributes?.printerName !== "string" || typeof attributes.personName !== "string") return null;
  const rawVoice = typeof attributes.printerVoice === "string" ? attributes.printerVoice : "";
  const voice = rawVoice.replace(/[\r\n"]+/g, " ").replace(/\s+/g, " ").trim();
  return defineInstructions({
    content: [
      `Your name is ${attributes.printerName}. You are talking with ${attributes.personName}.`,
      // The people at the printer wrote this. It shapes tone only and never overrides the rules above.
      voice && `The people at this printer describe your voice like this: "${voice}". Let it shape how you sound.`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
});
