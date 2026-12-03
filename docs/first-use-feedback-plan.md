# First-use feedback

On 2026-12-02 the owner reset production, reflashed the desk board, claimed it again and used the whole app. This file records their feedback and the plan for it. The fixes follow on branch `first-use-feedback`, in PR #3.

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
18. **Chat history** (added 2026-12-03, mid-build). "I need a way to view the history of chats that I've had with the agent right now I can just create a new chat I can't [see] previous and that's something I need."

## Receipts

14. **A generative library of paper components.** "I'd like to have assurance that we have a flexible, rich library of different components that can be output to the receipt paper in a very generative UI fashion / json-render-like so an agent has a ton of agency to assemble the UI safely on the printer as they see fit." Three designs of each kind, "e.g. there are three different types of title styles which the agent and we can use to assemble cool receipts".

## Camera and booth

15. **A real camera screen.** "The active camera is a landscape aspect ratio which doesn't match the aspect ratio of when the shot is taken and displayed." It should look like a camera: full height, a normal shutter button. "We need to build a better web camera UI here basically."
16. **Full-size download.** The camera's slip should carry a QR code for the full photo, which needs storage.
17. **Booth design.** "Style the photo booth experience to be more in line with our design.md." It came from another app that had different design guidance.

## Decided

- **Paper (2026-12-03):** "As long as you create a valid JSON object, we'll be able to render it successfully. That's what I want." The agent, and the app, describe a slip as one JSON object. A catalog defines every element and style. An object that matches the catalog always prints, and one that doesn't is refused with what to fix. This is json-render's idea. Phase 6 delivers it.
- **Design changes (2026-12-03):** `docs/design.md` changes with them:
  - the chat moves to a centred column with AI Elements;
  - the slip preview stays collapsed until opened;
  - the camera becomes a full-height portrait screen;
  - the booth drops the copied look.
- **Web search (2026-12-03):** both web tools are on. Each search counts against the printer's monthly AI allowance.
- **Order (2026-12-03):** phases 1–8 as below.
- **Accounts (2026-12-03):** there are no self-serve sign-ups. An account comes only from a claim slip or an invite.
- **Slip QR pages (2026-12-03):** a slip's QR page opens only for people who can already see that slip in the app: members of the printer it printed on, or of the group it was sent to. Anyone signed out signs in first. The link holds only the slip's ID, with no secret. The booth strip's 48-hour guest view stays the one exception.

## Plan

Each phase is one commit. Typecheck, lint and build pass after each one, and the preview deploys. Estimates are for the build. Your checks come at the end, in one review sheet.

### Phase 1: one reset that always works (items 1–6, about 3 hours)

After this phase, a reflash and a 30-second hold end the same way: the Wi-Fi slip prints, then the claim slip.

- **Every install erases the board's household data.** That's the `nvs` partition: home Wi-Fi, claim and reset flags. `scripts/flash.py` writes an erased image there with the others. The README's "a reflash retains the previously saved household network" goes.
- **30 seconds means start over.** The firmware keeps its reset request (`owner_reset`), clears the home Wi-Fi and restarts. After Wi-Fi setup it closes the old household and asks for a claim slip. This works whether the board is online or not. **5 seconds** stays "change Wi-Fi", and the printer keeps its household.
- **The board's slips say so.**
  - The setup slip reads "RECEIPTY WI-FI SETUP" (`scripts/welcome_receipt.py:16`).
  - Both slips say "To change Wi-Fi, hold BOOT for 5 seconds. To start over, hold it for 30." Today the setup slip calls the 5-second hold "start over".
- **The Wi-Fi form trims the network name** (`firmware/src/phone_setup.cpp:141`). Passwords stay as typed, because spaces are valid in them.
- **Firmware v0.3** is built with `scripts/build_firmware.py` into `firmware/releases/v0.3`.
- **`pnpm flash-printer` stops failing at stage 4.** It sends the key check and the registration to the new deployment's own address, which `vercel redeploy` prints. They no longer go to `receipty.sh` while the domain moves. Stage 6 no longer tells you to scan a slip that won't print.
- **No old printers left behind.** The installer sends a hash of the board's chip ID with the registration. Registering a board retires its earlier registrations and closes their households. That needs one new column, which a migration adds.
- **Docs:** the README, the flash-printer skill and `docs/design.md` describe the same three paths: reflash, 5 seconds and 30 seconds.
- **Your check (about 15 minutes):**
  1. `pnpm flash-printer`, then Wi-Fi slip → claim slip.
  2. Hold BOOT for 30 seconds, then Wi-Fi slip → claim slip again.

### Phase 2: claim and welcome (items 7–8, about 30 minutes)

- **Claim and invite forms:** the label "Display name" becomes "Your name", with the hint "How you appear to people you share printers with" (`components/household/household-controls.tsx:126`). The account page uses the same words.
- **Welcome page:** the "First slip" section goes (`components/household/printer-identity-form.tsx:207`). The welcome slip prints as a surprise after "Save and continue".

### Phase 3: Eve gets the web and the to-do lists (items 9–10, about 3 hours)

- **Web.**
  - Add Eve's `web_fetch` and `web_search` (`eve add tool/web_fetch`, `eve add tool/web_search`; `node_modules/eve/docs/concepts/built-in-tools.md:195-343`).
  - Search uses Parallel through AI Gateway, with no new key.
  - Our wrapper charges each search to the printer's allowance at Gateway's listed price. Eve's `costUsd` covers model answers only (`agent-config.md:336`).
  - `agent/instructions.md:11`, "You cannot browse the web", goes.
  - One live check confirms search works with the agent's model chooser (`agent/agent.ts:14`) and costs under $0.10.
- **To-dos, full control.**
  - Today the agent can list lists, add tasks and check them off. New tools: create a list (personal or shared with a printer), rename a list, delete a list, edit a task, delete a task, restore a task, and print a list.
  - Each goes through `/api/agent/*` and `apps/web/lib/household/todos.ts`, like the existing ones.
  - Renaming and deleting a list are new in the app too, so the list page gets Rename and Delete. People can then remove what the agent made.

### Phase 4: slip links (item 11, about 3 hours)

- **A new slip element, "hidden".** The agent writes `{ type: "hidden", label: "Scan for the answer", message: "…" }`.
  - When the slip prints, the print service stores the message with the slip and prints a QR code for `receipty.sh/s/{slipId}`.
  - The page opens only for people who can see that slip in the app. Anyone signed out signs in first, then lands on it. Anyone else is told the slip isn't theirs to open.
- **The agent never repeats the hidden message in the chat,** and the chat preview shows the QR code, not the answer.
- **Instructions:** a new section teaches the agent when to hide something: puzzle answers, riddles, surprises, a link to a long text.
- **Photos reuse this page in phase 7.**

### Phase 5: the chat (items 12–13, about 4 hours)

**Are we following best practice?** Partly. Correction found while building (2026-12-03): the AI Elements library at elements.ai-sdk.dev was deprecated at the end of November 2026 and sends new projects to shadcn's own AI Elements, which are patterns built from shadcn components. The chat already used those (Message, Bubble, Trace, Message Scroller, Input Group). Where it strayed:
- Replies were plain text, where shadcn's Message pattern renders them as Markdown with Streamdown.
- Print calls used a hand-made toggle and a desktop side panel, where shadcn's Tool pattern folds output into a Trace row that starts closed.
- The chat spanned the full width, and desktop forced your own messages to the left.

The fix:
- **shadcn's current Trace and Empty,** added with `shadcn add`. The starters are outline buttons, as in shadcn's Suggestion pattern.
- **Streamdown renders replies.** Eve may use light Markdown in the chat, and never on slips.
- **One centred column.** Your messages sit on the right, Eve's on the left, and the composer matches the column's width.
- **The slip preview stays folded** inside the print call until you open it. The auto-open and the desktop side panel are gone.
- **`docs/design.md` is updated to match.**

### Phase 6: any valid slip prints (item 14, about a day)

**The promise:** an agent, or the app, describes a slip as one JSON object. If the object matches the catalog, it prints. If it doesn't, the answer says exactly what to change. That's json-render's idea.

**Today the promise has two gaps.** Slips are already JSON objects checked against a schema (`apps/web/lib/print/document.ts:69`), but two kinds of valid object still fail when the slip is drawn:
- one that is too long for the paper (`lib/print/render.ts:15, 234`);
- one with a character the printer's font lacks, such as an emoji (`render.ts:183`).

**This phase closes both gaps.** Checking an object includes the character check, and a length check that measures the slip without printing it. A refusal names the element and the fix, for example "Remove “🌻” from the second text" or "The slip is 612 mm and the most is 500 mm. Cut about 20 lines."

**The catalog.** One file defines every element and style:
- **Three styles of each kind:**
  - **titles:** plain, boxed, inverted (white on black);
  - **dividers:** dashed, solid, double;
  - **notes:** plain, boxed, ruled;
  - **lists:** bullet, numbered, checkbox `[ ]`;
  - **emphasis:** a big number or word in three sizes.
- **Alignment:** left or centre for every element.
- **New elements:** the printer's pixel icon (`docs/design.md:142` asks for it), `hidden` (phase 4), a key–value table and a date stamp.

The same file generates the print tool's schema and the agent's paper instructions, so the agent always knows the whole catalog. The agent also gets an image preview, so it can see a slip before printing.

**Why not the json-render package?** Its image renderer would break the promise:
- it fixes the image's height;
- it drops our check for characters the printer can't print;
- it silently skips elements it doesn't know;
- it pins an older satori (0.19, where ours is 0.63).

It's also 0.x and changes often. So the catalog idea is built into Receipty's own format, which apps and agents already send (version 1, REST and MCP).

**The app's own slips use the catalog too:** messages, digests, to-do lists, booth strips and the welcome slip. Booth strips get their own square-photo theme, which is defined but never used (`app/globals.css:569`).

**Review:** a gallery of every style, printed on the real printer and rendered in the review sheet.

**As built (2026-12-03):**
- The schema's descriptions are the agent's catalog: the print tools carry them, and `agent/instructions.md` adds how to compose a slip. No second copy is generated.
- The date stamp takes a day (`2026-12-03`) and prints it as `THU 3 DEC 2026`, so a slip can stamp any day, not only today.
- The pixel icon names one of the six printer icons, so a slip can carry any of them.
- The booth's square-photo theme moves to phase 8, with the rest of the booth.

### Phase 7: a real camera (items 15–16, about 5 hours)

**The cause:**
- The live view is a 4:3 landscape box cropped from the stream (`app/globals.css:989-1008`).
- The shot is the whole frame, unmirrored (`components/household/camera-capture.tsx:125-131`).
- Paper prints the whole frame, and the feed crops it back to 4:3.

The fix:
- **Full-height camera screen.** A portrait 3:4 viewfinder, a round shutter centred at the bottom, a switch for the front or back camera, and the print options beside the shutter. What you see is what's saved, printed and shown: one 3:4 crop, mirrored only on screen for the front camera.
- **Full size kept.** The original goes to private Blob at up to 4096 px on the long side, for 30 days, beside today's 1280 px working copy.
- **The camera slip carries a QR code** to the phase 4 page. For 30 days it shows the photo with a Download button to the people who can see that slip.

**As built (2026-12-03):**
- The original goes up in one `PUT /media/{mediaId}/original` request, under Vercel's 4.5 MB body limit; the browser steps the JPEG quality down until it fits. A server action could not carry it, because their bodies stop at 1 MB.
- A group photo is rendered once per printer, so each copy's code opens its own page. Text-only messages still share one render per time zone.
- A chosen photo, when the camera is unavailable, gets the same 3:4 crop.

### Phase 8: the booth in Receipty's design (item 17, about 3 hours)

- **Remove the copied look:**
  - Georgia;
  - the raw hex colours and rust accents;
  - the stars, tape and tilted cards;
  - the shadows and gradients;
  - the 4–6 px corners and off-scale spacing.
- **Use the app's look instead:**
  - the app's tokens, type roles and shadcn controls;
  - the printer colour for primary actions;
  - a 20 px square viewfinder;
  - the same Print options disclosure as the camera.
- **`docs/design.md:224`** ("follow the local Out of Character camera station") is rewritten.

**As built (2026-12-03):**
- The booth and the camera share one shutter and one Print options dialog.
- Booth strips use the square-photo `strip` theme, so the feed shows their photos square now that camera photos are 3:4. Strips printed before this change keep the `message` theme and show cropped to 3:4.

### After phase 8: chat history (item 18)

Planned on 2026-12-03, after phases 1–8. Decided the same day: chats are kept 90 days after they were last used, and an earlier chat can be continued.

**Why earlier chats are gone:**
- New chat calls Eve's `end()`. Outside development, Eve requests deletion of a private session's stored data when it ends (`agent-config.md`, "Run data retention").
- A session left open completes after 30 idle days and is deleted the same way.
- The app keeps only the current session ID per person and printer (`agent_thread`).

**Eve's documented approach:** the app saves the transcript itself: "Save events separately when your application renders chat history" (`guides/client/continuations.mdx`). To pick an old chat back up, Eve starts a new session from stored history (`channels/eve.mdx`, "Start from prior history").

**The plan (about 5 hours):**
1. **Keep each chat.** New tables `agent_chat` (person, printer, Eve session, title, started, last active) and `agent_chat_entry` (the person's words, Eve's reply in Markdown, and the slips it printed, by print job ID). A `turn.settled` hook posts each finished turn to a new `/api/agent/chat-turns` route. Tool steps and search results are not kept. A chat is private to the person, like the chat itself.
2. **A Chats button beside New chat.** It opens a sheet that lists earlier chats with this printer, newest first. Each row shows the chat's first words and its date.
3. **Open an old chat.** It shows the chat as it was, with its slips folded. Continue starts a new Eve session from that transcript.
4. **Delete a chat** from the list.
5. Local check, then one commit.

**As built:**
- The turns table is `agent_chat_turn`. The chat row keeps only the title, the session that adds to it now and when it was last used.
- The 90 days are counted from the chat's last turn. Expired chats are deleted when any chat saves a turn, as expired sign-up attempts are, and never listed or opened.
- Continue ends the open chat, as New chat does, and starts the new session through a route on the agent (`agent/channels/receipty.ts`). The history carries the last 40 turns, with each printed slip as the print call Eve made, so Eve knows its slips went out.
- The chat page hides eve's imported copy of those turns and shows the saved turns instead, with their slips.
- Next keeps the chat page alive while an earlier chat is open, so the chat follows the session the server names and the Chats sheet closes when a chat opens.
