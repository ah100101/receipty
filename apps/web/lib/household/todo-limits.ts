// Limits shared by the to-do forms in the browser and the checks on the server.

export const maximumListNameCharacters = 60;
export const maximumTaskCharacters = 200;
export const maximumTagCharacters = 30;
/** A tag is one word of letters, digits, "_" or "-", such as a person's name. */
export const tagPattern = /^[\p{L}\p{N}_-]+$/u;

/** "Buy milk #groceries" as a task and its tag. A line without a tag gets `defaultTag`. */
export function parseTaskLine(line: string, defaultTag: string): { text: string; tag: string } {
  const tagged = line.trim().match(/^(.+?)\s+#([\p{L}\p{N}_-]+)$/u);
  return tagged ? { text: tagged[1].trim(), tag: tagged[2] } : { text: line.trim(), tag: defaultTag };
}
