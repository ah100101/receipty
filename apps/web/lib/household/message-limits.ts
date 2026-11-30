// Limits shared by the message forms in the browser and the checks on the server.

export const maximumMessageCharacters = 1000;
export const maximumReplyCharacters = 280;
/** How long a slip can take replies. The composer offers these, and Off. */
export const replyWindowHours = [1, 4, 12, 24] as const;
