# First-use feedback

On 2026-12-02 the owner reset production, reflashed the desk board, claimed it again and used the whole app. This file records their feedback. The plan for each item follows once it is written, then the fixes, all on branch `first-use-feedback`.

Facts checked in code or on the board are marked **Found**.

## Setup and reset

1. **A reflash that consistently starts over.** "I want to have a solid reset workflow that I can follow and reflash that consistently works." Should a reflash clear the Wi-Fi?
   - **Found:** the installer rewrites only the `provision` partition (board ID, key, grant). Home Wi-Fi and the board's household flags live in the `nvs` partition at `0x9000`, which no install touches. A reflashed board is a new printer with the old Wi-Fi: it skips Wi-Fi setup, and only Wi-Fi setup or a 30-second hold asks for a claim slip, so no claim slip prints.
   - **Found:** stage 6 of `pnpm flash-printer` says to scan the Wi-Fi slip even when the board kept its Wi-Fi and prints none.
2. **A button that starts over.** "Should we include a way for the user to reset via hardware button press on the board to go straight to a forgotten Wi-Fi, fresh claim state so they can start over?"
   - **Found:** neither hold does that today. 5 seconds forgets the Wi-Fi only, and the printer keeps its household. The Wi-Fi setup slip calls this "start over". 30 seconds while online hands the printer to a new household and keeps the Wi-Fi.
3. **Registration refused right after the key check.** Stage 4 of `pnpm flash-printer` answered 401 seconds after stage 3 confirmed the new key.
   - **Found:** both routes check the key the same way and both refuse a wrong key. The registration reached the previous deployment while `receipty.sh` moved to the new one.
4. **Old printers linger.** **Found:** each reflash registers a new printer. The old one stays listed, offline, in its previous household.
5. **The board's setup slip still says Printswarm.** **Found:** `scripts/welcome_receipt.py` prints "PRINTSWARM WI-FI SETUP".
6. **Trim the Wi-Fi form.** "Make sure you are trimming space in the form because I think putting a space after the Wi-Fi name causes the login to fail." The first join on 2026-12-02 timed out, and the second worked.

## Claim and welcome

7. **Whose name?** Claiming asks for a display name, and "it reads like I'm giving the printer the name … but it's actually MY name". Make that clear.
8. **No spoiler on the welcome page.** "We don't need a first slip image at the bottom, let that be a printed surprise to the user when they save and continue."

## Eve

9. **Web search.** "The Eve agent doesn't have tools for searching the web and performing web search … which are basic built-in tools with Eve, those should be enabled."
10. **Full control of to-do lists.** "The agent was not able to create a to-do list so it told me to do it manually. The agent needs to have full control over the to-dos."
11. **QR codes.** "We should add a skill or instructions to the agent on how to use QR codes." Asked for a math puzzle, the agent kept the answer to itself, so the answer meant typing into the chat. "What would be cooler is if the printed puzzle slip included a QR code I could scan which would send me to a page with a message (answer in this case)." The same kind of page would serve image downloads. "Something for us to ideate and architect well."

## Chat

12. **Hide the print preview.** "I like the print preview in the chat, but perhaps that shows up in an accordion that is collapsed by default so the user doesn't see it / spoil it early."
13. **Wide layout.** "The main agent chat on wide viewport has everything left aligned so the gap is very prominent on the right side." Are we following shadcn/ui and AI Elements best practices on that page?

## Receipts

14. **A generative library of paper components.** "I'd like to have assurance that we have a flexible, rich library of different components that can be output to the receipt paper in a very generative UI fashion / json-render-like so an agent has a ton of agency to assemble the UI safely on the printer as they see fit." Three designs of each kind, "e.g. there are three different types of title styles which the agent and we can use to assemble cool receipts".

## Camera and booth

15. **A real camera screen.** "The active camera is a landscape aspect ratio which doesn't match the aspect ratio of when the shot is taken and displayed." It should look like a camera: full height, a normal shutter button. "We need to build a better web camera UI here basically."
16. **Full-size download.** The camera's slip should carry a QR code for the full photo, which needs storage.
17. **Booth design.** "Style the photo booth experience to be more in line with our design.md." It came from another app that had different design guidance.

## Research so far (2026-12-02)

Items 12–17 (chat, slips, camera, booth) are not yet researched.

- **Item 6:** **Found:** the board's form saves the Wi-Fi name exactly as typed (`firmware/src/phone_setup.cpp:141-149`). Trimming it needs a firmware rebuild (`scripts/build_firmware.py` into a new `firmware/releases/v0.3`).
- **Item 7:** **Found:** the claim form's field is labelled "Display name" (`apps/web/components/household/household-controls.tsx:126`).
- **Item 8:** **Found:** the welcome page's "First slip" section is at `apps/web/components/household/printer-identity-form.tsx:207`.
- **Item 9:** **Found:** `agent/agent.ts:10` sets `defaultTools: false`, and `agent/instructions.md:11` says "You cannot browse the web". Eve 1.6.0 adds `web_fetch` with `eve add tool/web_fetch` (no key) and `web_search` with `eve add tool/web_search` (Parallel through AI Gateway) (`node_modules/eve/docs/concepts/built-in-tools.md:195-343`). Not yet confirmed: that search works with the agent's dynamic model choice, and whether search spend counts against the printer's monthly allowance.
- **Item 10:** **Found:** the agent has tools to list to-do lists, add tasks and check them off (`agent/tools/list_todo_lists.ts`, `add_todo_tasks.ts`, `set_todo_task_completed.ts`). It has none to create a list, edit, delete or restore a task, or print a list, though `apps/web/lib/household/todos.ts` has all of those. Nothing in the app renames a list, deletes a list or changes its sharing.
- **Item 11:** **Found:** slips already support a `qr` element (`apps/web/lib/print/document.ts:27-34`, drawn at `lib/print/render.ts:69-110`), and the instructions use it only for to-do lists (`agent/instructions.md:32`). The booth keepsake page (`/keepsake/{id}#{secret}`, `lib/booth/keepsakes.ts:127-128`) opens by an unguessable link without sign-in. It's the closest existing model for a hidden-answer page and for photo downloads.
