// Limits shared by the message forms in the browser, Eve's tools and the checks on the server.
// The browser loads this file, so it holds plain values. The audience schema is in message-audience.ts.

export const maximumMessageCharacters = 1000;
export const maximumReplyCharacters = 280;
/** How long a slip can take replies. The composer offers these, and Off. */
export const replyWindowHours = [1, 4, 12, 24] as const;
export const defaultReplyWindowHours = 1 as const;
