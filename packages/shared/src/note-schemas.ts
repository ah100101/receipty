import { z } from "zod";
import { maximumNoteBodyCharacters, maximumNoteTitleCharacters } from "./note-limits.ts";

export const noteTitleSchema = z.string().trim().min(1).max(maximumNoteTitleCharacters);
export const noteBodySchema = z.string().max(maximumNoteBodyCharacters);
