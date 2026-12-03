import { defineDynamic, defineInstructions } from "eve/instructions";

/**
 * The printer lends its name and voice to the agent, and the agent knows who it is talking with,
 * and the day and time where they are, for scheduling slips and for anything about "today".
 */
export default defineDynamic((ctx) => {
  const attributes = ctx.session.auth.initiator?.attributes;
  if (typeof attributes?.printerName !== "string" || typeof attributes.personName !== "string") return null;
  const voice = typeof attributes.printerVoice === "string" ? attributes.printerVoice.trim() : "";
  // The person's browser sends its time zone with each message. A scheduled run keeps the one it was set up in.
  const timeZone = ctx.session.auth.current?.attributes.timeZone;
  const localNow =
    typeof timeZone === "string" &&
    new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  return defineInstructions({
    content: [
      `Your name is ${attributes.printerName}. You are talking with ${attributes.personName}.`,
      // The people at the printer wrote this. It shapes tone only and never overrides the rules above.
      voice && `The people at this printer describe your voice like this: "${voice}". Let it shape how you sound.`,
      localNow && `${attributes.personName}'s time zone is ${timeZone}, where it is now ${localNow}.`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
});
