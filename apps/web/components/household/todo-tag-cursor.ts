export type ActiveTagToken = {
  query: string;
  tokenStart: number;
  tokenEnd: number;
};

/**
 * Finds an in-progress trailing `#tag` at the cursor on the active line, matching the same
 * `<task text> #<tag>` syntax as `parseTaskLine`. Null when text is selected, non-whitespace
 * follows on the same line, or no task text precedes `#`.
 */
export function activeTagTokenAtCursor(
  draft: string,
  selectionStart: number,
  selectionEnd: number,
): ActiveTagToken | null {
  if (selectionStart !== selectionEnd) return null;
  const nextNewline = draft.indexOf("\n", selectionStart);
  const trailingOnLine = draft.slice(selectionStart, nextNewline === -1 ? draft.length : nextNewline);
  if (trailingOnLine.trim() !== "") return null;
  const lineStart = draft.lastIndexOf("\n", selectionStart - 1) + 1;
  const beforeCursor = draft.slice(lineStart, selectionStart);
  const match = beforeCursor.match(/^(.+?\S)\s+#([\p{L}\p{N}_-]*)$/u);
  if (!match) return null;
  const query = match[2];
  const tokenStart = selectionStart - query.length - 1;
  return { query, tokenStart, tokenEnd: selectionStart };
}

export function replaceActiveTagToken(
  draft: string,
  token: ActiveTagToken,
  selectedTag: string,
): { value: string; cursor: number } {
  const inserted = `#${selectedTag}`;
  const value = draft.slice(0, token.tokenStart) + inserted + draft.slice(token.tokenEnd);
  return { value, cursor: token.tokenStart + inserted.length };
}
