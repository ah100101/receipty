import { z } from "zod";
import { maximumListNameCharacters, maximumTagCharacters, maximumTaskCharacters, tagPattern } from "./todo-limits.ts";

export const todoListNameSchema = z.string().trim().min(1).max(maximumListNameCharacters);
export const todoTaskTextSchema = z.string().trim().min(1).max(maximumTaskCharacters);
export const todoTaskTagSchema = z.union([z.literal(""), z.string().max(maximumTagCharacters).regex(tagPattern)]);
export const todoTaskInputSchema = z.object({
  text: todoTaskTextSchema,
  tag: todoTaskTagSchema,
});
