import { defineDynamic, defineInstructions } from "eve/instructions";

/** The printer lends its name to the agent, and the agent knows who it is talking with. */
export default defineDynamic((ctx) => {
  const attributes = ctx.session.auth.initiator?.attributes;
  if (typeof attributes?.printerName !== "string" || typeof attributes.personName !== "string") return null;
  return defineInstructions({
    content: `Your name is ${attributes.printerName}. You are talking with ${attributes.personName}.`,
  });
});
