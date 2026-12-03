# Receipty build plan

This is the one plan for the web app, the print service and Eve. It replaces the earlier plan documents. [Product scope](product-scope.md) describes what the product does, [architecture](architecture.md) shows how the parts fit, and [screen data flows](screen-data-flows.md) lists every route.

**Progress.** Steps 0 to 6 are built, and so are step 7's code parts: ownership transfer, the license, ESLint with a CI job, and rate limits. What remains needs a person: see [Operator actions](#operator-actions).

**Goal.** A person can print to their receipt printer three ways: a script over REST, their own agent over MCP, and the built-in agent, Eve. All three use one print service.

## Rules for building

1. Build one step at a time. Each step ends with something you can use.
2. No test program. Do not add verify scripts, test suites or harnesses. Typecheck, lint and build must pass. If a step breaks an existing script, repair it when that takes minutes and delete it otherwise.
3. Keep the database as small as the features need. One database. Each table is defined once. Add a table or column only when a shipped feature reads or writes it. Enforce rules with constraints. Work a value out when reading if that avoids storing it.
4. Check permission inside every data function. Each function takes the caller as an argument and never reads cookies itself, so Route Handlers, Server Actions and Eve's tools can all call it.
5. Delete what a step replaces in the same change.

## Decisions

### Print service

| Question | Decision |
| --- | --- |
| Where a slip waits for its printer | A `print_job` row in Postgres. Vercel Queues is removed. |
| When a submission is accepted | When its row commits, inside the request. No background workflow on the print path. |
| Rendered bytes | Stored on the job row until USB accepts them. |
| Document format | One Zod 4 schema in `lib/print/document.ts`. It gives the REST validator, the MCP tool input, the published JSON Schema and the TypeScript type. |
| Callers | REST with a script token, MCP with Better Auth's `mcp()` plugin, and Eve. All three reach the same functions in `lib/print/`. Eve's service calls them through internal routes. |
| How an MCP client identifies itself | With a Client ID Metadata Document. Claude, Claude Code and ChatGPT all prefer it. Dynamic Client Registration stays off, because MCP deprecated it in revision 2026-07-28. |
| Which printer an MCP client prints on | The one the person picks on the consent page. Better Auth would remember an approval and skip that page, so the approval is deleted once it has been used. Every connection asks again. |
| What a verified MCP token proves | Who the person is and which client they approved. The route then looks up that pair's working grant on every request, so disconnecting takes effect at once. |
| MCP protocol versions | Revision 2026-07-28, and stateless answers for clients that still speak a 2025 revision. No session store. |

### Eve

| Question | Decision |
| --- | --- |
| Hosting | eve runs as its own service: `agent/` at the repo root, a root `vercel.ts`, Vercel Services. The Vercel project's root directory is the repository root. |
| Model | Claude Sonnet 5.5 through AI Gateway. `RECEIPTY_AGENT_MODEL` names another one. |
| How Eve reaches the print service | Through internal routes under `/api/agent`, with a service secret both sides derive from the auth secret. Slips are rendered with a native image library that the agent's bundle cannot carry, so rendering stays in the app. The agent has no database connection. |
| Who may use a chat | eve checks that a caller is signed in but keeps no list of who owns which session. So only the app starts sessions, and it signs a 10-minute token that names the person, the printer and the session. The agent accepts only that token, for that session. |
| Service mode | The agent service still deploys. The app signs no tokens in service mode, so nothing can reach it. |
| Memory | eve's built-in file memory, one document per person (`byPrincipal`). |
| Chats | eve keeps the open chat. It ends a chat after 30 idle days and deletes a private chat's transcript when the chat ends. **New chat** ends one on request. The app saves each finished turn (the person's words, Eve's reply and the slips it printed) so the person can read an earlier chat or continue it. A saved chat is private to its person and deleted 90 days after it was last used. Memory outlives chats. |
| Spend | One `ai_usage_event` row per model answer, summed per printer per UTC month. The agent asks for the sum once per turn and refuses the turn's model calls when it has passed the allowance. A turn that starts inside the allowance may finish. The chat then prints the person's own words with no model call. One project budget on AI Gateway limits the total. |
| Approval | A print to your own printer starts after a 5-second countdown you can stop. The print tool asks for approval, and the page answers when the countdown ends. A print that was already waiting when the page opened is not counted down. A send to other people waits for the requester's own approval, which is eve's default. |
| Eve's group slips | `send_group_message` drafts a slip for a group, some of its printers or one person. The chat shows a card with the exact words and where they go, read again from the app, and nothing sends until the person presses **Print to N printers**. The tool call's ID makes the message's ID, so a call that runs twice sends one message. Eve's slips take no replies. |
| Eve's to-do tools | `list_todo_lists` reads every list the person can open with its tasks, `add_todo_tasks` adds tasks and `set_todo_task_completed` checks one off or reopens it. Eve prints a list with the ordinary print tool: a checklist and a code to the live list. |
| Who Eve acts for | Every internal route checks again that the person still belongs to the printer whose chat the call came from, then calls the same data functions as the web app. |

### Photos

| Question | Decision |
| --- | --- |
| Where photos live | Private Vercel Blob stores connected with OIDC, as Vercel's Blob docs prefer: `receipty-media` for production, and `receipty-media-preview` shared by previews and development, each environment in its own folder. Vercel writes `BLOB_STORE_ID`; there is no long-lived read-write token. Eve's memory keeps its own store from `eve integration setup file-memory`. |
| What is kept | The browser shrinks a photo to a JPEG at most 1,280 pixels on its long side. The server re-encodes it without metadata, so no location is kept. |
| How long | 30 days. Every read checks the expiry, and Blob deletes the file a day later. A profile or group photo is kept until it is replaced: saving it clears the expiry in the same transaction that deletes the photo it replaces, so an upload that is never saved deletes itself. |
| Who sees a photo | The person who took it, and whoever may read the message it is on. A profile photo also opens for anyone who shares an open printer or a group with its owner, or may read a message they sent. A group's photo opens for the group's members. Anyone else, signed out or not, gets 404 from `/media/{mediaId}`. |
| On paper | Floyd–Steinberg dithering across the slip's width, at most 90 mm tall. Photos are dithered apart from the text, so their dots line up with the head. |
| Clips | Where the browser can, the Camera records 0.8 seconds of silent video after the still. On screen the clip plays over its photo, and paper shows the still. Whoever may see the photo may see its clip. |
| Kept photos | **Keep without printing**, or **Stop** during the countdown, keeps a photo for its owner alone for 30 days. The Camera page lists them. |
| Where the Camera sends | It opens from the chat's `+` menu. From a group, it sends to everyone in it or one person. From a printer's chat, to that printer. A device with no camera, or a declined permission, offers **Choose a photo**. |
| Photo Booth strips | Three poses, cropped square, each with a clip where the browser can. A strip prints at each destination printer: the three photos, a caption under each and a code to the keepsake. At a party printer, each person in the photos gets a strip titled with an invented name, such as "For The Table Captain". With nobody to name, the party printer gets one strip. |
| Captions | One call to the chat's model with the three photos, in Roast or Compliment mode, charged to the printer the booth ran from. Roasts tease the poses and the scene, never bodies or anything people cannot change. When the allowance is used up or the call fails, the strip prints without captions and the keepsake says why. |
| Keepsakes | The colour photos and their clips. The strip's code opens a keepsake for 48 hours to whoever holds the paper: the page trades the paper's secret once for a cookie that opens that keepsake alone. A strip for one person carries no secret, so that person signs in. After 48 hours the owner and whoever may see the strip can open it, and after 30 days no one can. |
| Deleting a keepsake | Its owner can delete the photos and clips early. Strips not yet printed are canceled, the files are deleted, and the feed and the keepsake say the photos are gone. |
| Photos over REST and MCP | Not yet. Only documents the app composes carry photos, and the published schema is unchanged. They arrive with an upload route when an outside caller needs one. |

### App and platform

| Question | Decision |
| --- | --- |
| Database | Three Neon branches: production, `preview` shared by every preview, and `development` for local work. Each deployment's build migrates its own environment's; `pnpm dev` migrates `development`. |
| Local development | `pnpm dev` runs `dev:all`, which runs `vercel dev` on its default port 3000 with the linked project's Development values. `vercel dev` refuses a `dev` script that calls it. There is no `.env.local`: every environment's values live in Vercel, local migrations run through `vercel env run`, and hosted operator commands take their values from the shell. |
| Service address | Vercel supplies it: `VERCEL_PROJECT_PRODUCTION_URL` in production, `VERCEL_BRANCH_URL` on previews and `VERCEL_URL` under `vercel dev`. `RECEIPTY_SERVICE_ORIGIN` exists only for `next start` outside Vercel in the check scripts. |
| Name | Receipty, formerly Printswarm, at `receipty.sh`. The device protocol uses `receipty-v1` signatures and `Receipty-Lease` and `Receipty-Bytes` headers, without the deprecated `X-` prefix. Bench records and test fixtures from before the rename keep the old name. |
| Firmware | One device build, `receipty-s3`, signs in with the board's own key. Two USB-only builds remain for bench bring-up. The installer ships `firmware/releases/v0.2`. The earlier shared-secret firmware, its over-the-air update check and the single-job Python service are removed. |
| Printer admission | A board registers with a one-time grant that `pnpm flash-printer` obtains with a printer enrollment key. Each run creates a fresh key, saves it to the linked Vercel project and redeploys, then keeps it only in memory. Running it again replaces the key; enrolled boards keep working, because they sign in with their own key. Rejected: a secret in the firmware (the firmware is public), one shared secret on every board (readable from any board, and revoking it breaks all of them), first-visit owner setup (a stranger can get there first), a setup link in build logs, operator sign-in with Vercel, and pasting the production database URL. |
| Mode | Full mode is the default. `RECEIPTY_MODE=service` turns the agent and social app off. |
| Environment variables | Each environment holds only what its code reads, and a value shared by several environments is one variable. Blob and Eve's memory variables are written by the commands that connect their stores. Neon is wired by hand, by choice, rather than through the Marketplace. |
| Deployment Protection | Production stays behind Vercel's login for now. The app reaches Eve over a Vercel Services binding, which skips it. Eve reaches the app's public address with its own OIDC token (Vercel Trusted Sources: a project may always call its own deployments in the same environment), because `withEve` cannot give its generated service a binding. The virtual printer station does the same, because it calls the public device routes the way a board does. No app code holds a bypass secret, and turning protection off needs no code change. The project's automation bypass remains only for the hosted operator tools and the desk board's test flash, until launch. |
| Caching model | Cache Components and Partial Prefetching on (Next.js 16.4). Existing routes opt out with `export const instant = false` until converted. |
| Routes | Live routes are in `app/(web)/(app)/`. The fixture prototype and `RECEIPTY_PROTOTYPE` are removed; the tag `prototype-v1` keeps their designs. |
| Page status codes | With Cache Components a page's 404 or sign-in redirect arrives as HTTP 200 with the not-found screen or a client redirect. The REST API returns exact status codes. |
| Deadlines and Blob | A reply deadline closes on the sender's printer's next poll, so no Vercel Workflow runs in the app (see the reply rows below). Vercel Blob arrives with Eve's memory (step 4) and photos (step 6). |
| Quiet hours | A daily range in the printer's own time zone, which is taken from the browser that saves it. The board is not offered a slip that carries a document while the range is running. A claim or invitation slip has no document and prints at once, because someone at the printer just asked for it. |
| Printer identity | Each printer has a name, one of six pixel icons, one of eight colours and an optional voice for Eve. Names are saved in lower case, as in the reviewed prototype. Any member can change them. |
| Previews | A preview takes its origin from Vercel's branch URL, so passkeys made on a preview stay there. Every preview shares one database, so two open branches with different migrations collide. Reset the preview database when that happens. [How to test on a preview](workflows.md#test-a-pull-request-on-its-preview) |
| Ownership transfer | Holding the board's button for 30 seconds asks the service to close the printer's ownership period. Every member's access, its tokens and agent connections, its groups, shared lists and chats end with it, and its unprinted slips are canceled. The board then asks for a claim slip, which opens a fresh period with no history. The board keeps the request until the service confirms it, so a reset asked for offline still happens. A 5-second hold still resets Wi-Fi only. |
| Rate limits | Three Vercel Firewall rules count requests per IP each minute: 600 for `/api/device/`, where an idle board polls 12 times a minute, and 300 each for `/api/v1/` and `/mcp`. They log and block nothing until real traffic has been reviewed. |
| Lint and CI | ESLint runs the Next.js core web vitals and TypeScript rules over the web app. The rule against plain `<img>` is off, because photos come from the access-checked media route or straight from the camera. One GitHub Actions job runs typecheck, lint and build. |
| Build cache | On, as Vercel ships it. If a restored cache ever leaves out a newly added package, redeploy once without the cache. |

### Household and social

| Question | Decision |
| --- | --- |
| Who is in a group | Printers are. A printer joins through its ownership period, and everyone at that printer takes part through it. A transferred printer drops out with its closed period. |
| Group permissions | Every member can rename the group, change its photo, print an invite and remove any printer, their own included. There is no manager. A group whose last printer is removed stays in the database, and a still-valid invite revives it. |
| Group invites | A printed link that works any number of times for 60, 14 or 1 days. The path names the invite and the fragment carries its secret, which is stored as a hash. Expiry is the only control. |
| What a join prints | The first time a printer joins, each printer already in the group gets a notice and the new printer gets a welcome. They are queued in the same transaction that saves the membership, so a repeat scan prints nothing. |
| Slips a person asks for at the printer | A claim slip, a member invitation and a group invite are not kept in history and print during quiet hours. Every other slip carries its document and waits. |
| Group photos | Built. A member picks one on Create group or Group settings. A group without one shows its first four printers' colours. |
| Who reads a message on screen | A message to the whole group: everyone in the group, including people who join later. A message to chosen printers: the sender and the people at those printers now. A message to one person: the sender and that person. Anyone standing at a destination printer can read the paper. |
| Sending a message | Five seconds to stop, as in the chat. The sender's browser picks the message's ID, so a retried send saves nothing new. The message and one job per destination printer commit in one transaction. A slip for one person reads **For Morgan · From Alex**. |
| Reply window | Off, 1, 4, 12 or 24 hours. The slip ends with "Replies until Mon 4:00 PM Chicago time", in the printer's time zone or the sender's when the printer has none, and a code. The code's path names the message, and its fragment carries a secret stored as a hash. |
| Who can reply | Each person now at a printer the message went to, once, before the deadline. Only the named person can reply to a message for one person. The sender cannot reply. Replies are text. |
| Closing the window | The sender's printer closes it on its first poll after the deadline, in one transaction that also queues the digest. The digest has no effect until that printer can print it, and the state stays in Postgres, so a missed poll is caught by the next. This replaces the planned Vercel Workflow and runs nothing beside eve's own Workflow runtime. A reply holds the message row while it checks the deadline against the database clock, so it either lands before the window closes or is refused. |
| The digest | The original and each reply with its author's name, on the sender's printer in the group (the first by name when they have several). As many replies as fit on one slip print, then "And 3 more." and a code to the digest page. A window with no replies prints nothing. If the sender or that printer has left the group, nothing prints. |
| Sharing a digest | Only the sender, from the digest's code. It prints one copy at every printer in the group as a new message, once. The reply page tells each person the sender may share. |
| To-do lists | A personal list belongs to one person and stays theirs after they leave a printer. A shared list belongs to a printer, and whoever is at it now can read and change it. A tag is one free word, such as a person's name, and grants nothing. |
| Changing a list | Changes show at once and save in the background. Completing and deleting a task can be undone, and a restored task returns to its place. The last write wins. |
| Printing a list | The open tasks, or every task, optionally only one tag, on one of the person's printers, with a code that opens the live list for whoever may. A list too long for one slip prints as many tasks as fit and "And 4 more." |
| Today | Not built. The reviewed design has a Today view that picks tasks for the day, but the product scope does not ask for it. |
| The feed | Thirty slips a page, newest first, with an **Earlier slips** link. While a slip waits to print, the page checks again every five seconds for up to two minutes. A slip held by quiet hours reads "Napping, prints at 7:00 AM", in the viewer's time zone. |

## Data model

### `print_job`

One row is one slip for one printer. It is the public job, the queue entry and the delivery record.

| Column | Type | Added | Purpose |
| --- | --- | --- | --- |
| `id` | uuid, primary key | 1 | Public job ID and the `jobId` the board receives. |
| `ownership_period_id` | uuid, references `printer_ownership` | 1 | The destination printer during one household's ownership. |
| `escpos_bytes` | bytea, nullable | 1 | Exact bytes for the printer. Set to null when USB accepts them. Never select this column in list queries. |
| `state` | text: `pending`, `usb_accepted`, `canceled` | 1 | Stored state. |
| `expires_at` | timestamptz | 1 | Seven days after submission. A claim or invitation slip uses its claim's expiry. |
| `lease_token_hash`, `lease_expires_at` | text, timestamptz, nullable | 1 | The 120-second lease taken at download. |
| `usb_accepted_at` | timestamptz, nullable | 1 | When the board reported that USB took every byte. |
| `created_at` | timestamptz | 1 | Order of delivery. |
| `submitted_by_user_id` | text, references `household_user`, nullable | 2 | Null for slips the service issues itself. |
| `printer_grant_id` | uuid, references `printer_grant`, nullable | 2 | Set for REST and MCP jobs. A status read is limited to the same grant. |
| `idempotency_key` | text, nullable | 2 | Chosen by the client so a retry returns the first job. Null for slips the service issues itself. |
| `document` | jsonb, nullable | 2 | The validated document. Null for claim and invitation slips, which never appear in job history. |

- **Uniqueness.** (`printer_grant_id`, `idempotency_key`) is unique, so a key is scoped to the grant that used it.
- **Claim slips.** `printer_claim.print_job_id` points at the slip that carries the claim's QR code. The claim and its slip commit in one transaction.
- **Which job the board gets.** The oldest job where the period is the board's open ownership period, `state` is `pending`, `expires_at` is in the future and no lease is active.
- **States worked out when reading.** `sending` while a lease is active, and `expired` when a pending job is past `expires_at`.
- **Ownership transfer.** Closing the ownership period is enough. Its jobs and grants stop matching, so the next household cannot receive the previous household's paper.

### `printer_grant` (step 2)

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | uuid, primary key | |
| `ownership_period_id` | uuid, references `printer_ownership` | The one printer this grant can print to. |
| `user_id` | text, references `household_user` | Who created it. |
| `display_label` | text | Shown in the Connect page. |
| `script_token_hash` | text, unique, nullable | SHA-256 of a script token. The token is shown once. Null for an MCP connection. |
| `oauth_client_id` | text, references `oauth_client`, nullable | The MCP client this grant is for. Null for a script token. |
| `created_at`, `revoked_at` | timestamptz | |

A grant holds exactly one of the two credentials, which a check constraint enforces. A person has at most one working grant per MCP client, and connecting that client again replaces it. A grant works only while it is not revoked, its ownership period is open and its user is still a member of that printer. These are checked on every request, so leaving a printer or transferring it ends the grant with no cleanup job.

### Eve tables (step 4)

| Table | Columns | Purpose |
| --- | --- | --- |
| `agent_thread` | `user_id`, `ownership_period_id`, `eve_session_id`; primary key (`user_id`, `ownership_period_id`) | Finds the chat a person has open with a printer. The app writes it when it starts the session. |
| `agent_chat` | `id`, `user_id`, `ownership_period_id`, `eve_session_id` (unique), `title`, `last_active_at` | A saved chat, for chat history. Its session is the one that adds to it now: Continue moves it to a new session. Deleted 90 days after `last_active_at`, when the next turn is saved. |
| `agent_chat_turn` | `chat_id`, `eve_session_id`, `eve_turn_id`, `person_text`, `reply_markdown`, `print_job_ids`, `settled_at`; unique (`eve_session_id`, `eve_turn_id`) | One finished turn. `agent/hooks/save-chat-turns.ts` posts it on `turn.settled`. |
| `ai_usage_event` | `event_idempotency_key` (primary key), `ownership_period_id`, `cost_usd`, `recorded_at` | One row per model answer. The month's spend is a sum. |

Memory needs no table. A job Eve prints has no grant, so its idempotency key belongs to the person: (`submitted_by_user_id`, `idempotency_key`) is unique where `printer_grant_id` is null. The key is the tool call's ID.

### Household and social tables (step 5)

| Table or column | Columns | Purpose |
| --- | --- | --- |
| `printer_ownership` additions | `icon`, `color`, `voice`, `quiet_start`, `quiet_end`, `time_zone` | The printer's identity and Eve's voice. Quiet hours are set together with their time zone, or not at all. |
| `printer_group` | `id`, `name` | A group. It has no owner. |
| `group_printer` | `group_id`, `ownership_period_id`; primary key on both | A printer's membership, for one household's ownership of it. |
| `group_invite` | `id`, `group_id`, `secret_hash`, `expires_at` | A printed, reusable invite. |
| `message` | `id`, `group_id`, `sender_user_id`, `audience` (`everyone`, `printers` or `person`), `addressed_to_user_id`, `body`, `created_at` | What a person sent. `addressed_to_user_id` is set exactly when `audience` is `person`. |
| `print_job.message_id` | uuid, references `message`, nullable | The message a slip carries. A message's jobs are its deliveries. A digest at the sender's printer carries none. |
| `message` reply columns | `reply_deadline`, `reply_secret_hash`, `digest_ownership_period_id`, `replies_closed_at`, `digest_secret_hash`, `shares_digest_of_message_id` | A reply window's first three are set together. `replies_closed_at` is set once. A digest is shared at most once. |
| `message_reply` | `message_id`, `author_user_id`, `body`, `created_at`; primary key (`message_id`, `author_user_id`) | One reply per person per message. |
| `todo_list` | `id`, `name`, `owner_user_id`, `ownership_period_id`, `created_at` | Exactly one of the owner and the printer is set. |
| `todo_task` | `id`, `list_id`, `text`, `tag`, `completed_at`, `created_at` | Tasks keep the order they were added in. Tasks added together are a microsecond apart. |

### Media tables (step 6)

| Table or column | Columns | Purpose |
| --- | --- | --- |
| `media` | `id`, `owner_user_id`, `kind` (`photo`, `clip`, `profile` or `group`), `content_type`, `byte_size`, `created_at`, `expires_at` | One stored file. Its Blob pathname is the environment, `media/` and the ID. `expires_at` is null for a profile or group photo in use. |
| `household_user.image` | text, nullable | The ID of the person's `profile` photo. Only the save-profile action writes it. |
| `printer_group.image_media_id` | uuid, references `media`, nullable | The group's photo. |
| `message.photo_media_id` | uuid, references `media`, nullable | A message's photo. A message has words, a photo or both. |
| `media.clip_of_media_id` | uuid, references `media`, nullable | Set exactly on a clip, naming the photo it moves from. |
| `keepsake` | `id`, `owner_user_id`, `ownership_period_id`, `message_id`, `secret_hash`, `tone`, `notice`, `created_at`, `guest_access_until`, `expires_at`, `deleted_at` | One booth capture. `message_id` is set when the strips went to a group, and `secret_hash` is null for a strip to one person. |
| `keepsake_shot` | `keepsake_id`, `position`, `photo_media_id`, `clip_media_id`, `caption`; primary key (`keepsake_id`, `position`) | Its three photos. |
| `print_job.keepsake_id` | uuid, references `keepsake`, nullable | The keepsake a strip belongs to, so deleting it early cancels unprinted strips. |

## Print API

### REST

| Request | Behavior |
| --- | --- |
| `POST /api/v1/print-jobs` | Body is a document. `Authorization: Bearer <script token>` and `Idempotency-Key` are required. Returns `201` with the job. A repeat with the same key and document returns `200` with the first job. The same key with a different document returns `409`. |
| `GET /api/v1/print-jobs/{printJobId}` | Returns a job created by the same grant. Anything else is `404`. |
| `POST /api/v1/print-previews` | Returns the rendered slip as `image/png`. It stores nothing. |
| `GET /api/v1/print-document-schema` | The JSON Schema of a document, generated from the Zod schema. No token needed. |

A job is `{ id, state, createdAt, expiresAt, usbAcceptedAt }`. `state` is one of `pending`, `sending`, `usb_accepted`, `expired` or `canceled`. `usb_accepted` means the printer took the bytes. Paper can still come out later, and a lost acknowledgment can print a slip twice.

Errors use `application/problem+json` (RFC 9457). An invalid document returns `422` with one entry per bad field.

### MCP

`/mcp` serves three tools over Streamable HTTP: `preview_document`, `print_document` and `get_print_job`. They call the same functions as REST and return the same job shape. `print_document` takes the document and an `idempotencyKey`, which does the work of the REST header. A document the printer cannot print comes back as a tool error the agent can read.

### Device

The board's URLs and payloads under `/api/device/` do not change. The board treats job IDs and leases as opaque text, so the firmware stays as it is.

### Document, version 1

```ts
type PrintDocument = { version: 1; theme: "message"; elements: PrintElement[] };

type SingleElement =
  | { type: "heading" | "text" | "caption" | "tag"; text: string }
  | { type: "qr"; href: string; label: string }
  | { type: "divider" };

type PrintElement = SingleElement | { type: "row" | "stack"; children: SingleElement[] };
```

- Unknown fields are rejected.
- The destination comes from the token or the signed-in action, never from the document.
- Starting limits, to adjust on paper: 64 elements, 2,000 characters per text, 4,000 characters per document, 512 characters per QR link, 8 children per row or stack, and a slip at most 500 mm long.
- A QR link is an http or https URL.
- The slip font covers Latin and Cyrillic. A document with other characters, such as emoji, is refused with the characters named.
- More themes and the `photo` element are added by the steps that need them.

### Renderer

`lib/print/render.ts` lays the slip out with satori, using the IBM Plex Mono files in `lib/print/fonts/`, so a slip looks the same on every machine. Sharp turns the drawing into a 576-dot-wide, 1-bit raster. The printer receives it as ESC/POS in bands of 1,024 rows, followed by five line feeds and a cut. The same raster becomes the PNG for previews. The slip's sizes and spacing live in that file and still need tuning against real paper.

## Steps

### Step 0. Save the baseline (done)

Commit the working tree and tag it `prototype-v1`. The tag is the visual reference for every fixture screen that later steps delete.

### Step 1. One database, one mailbox (done)

Build:

1. Define every table once with `pgTable` in `db/schema.ts`. Remove `printerScope()`, `scopedRegistration()` and `householdTables(scope)` from the 14 files that use them.
2. Run migrations in every build. Production and Preview point at different databases.
3. Turn the virtual printer page and its two tables on with `RECEIPTY_VIRTUAL_PRINTERS=1`. They run locally and on previews. They refuse to run in production, because one can enroll a device without an operator.
4. Add `print_job`. Write poll, download and acknowledge in `lib/print/mailbox.ts` against it.
5. Issue a claim or invitation slip by inserting the claim row and its `print_job` row in one transaction.

Delete: `lib/queue-request.ts`, `lib/print-queue.ts`, `publishPendingClaim`, the `pending_receipt` column, `app/api/bench/receipt/route.ts`, the hosted-queue and preview-isolation scripts, and the `@vercel/oidc` dependency.

Done when `pnpm dev` prints a claim slip on a virtual printer, and the desk printer prints one from production. The first half is checked. The desk printer check waits for the operator.

### Step 2. REST print API (done)

Build:

1. Turn on `cacheComponents` and `partialPrefetching`. Run `npx @next/codemod@canary cache-components-instant-false ./app` so existing routes opt out.
2. Add `lib/print/document.ts`, `lib/print/render.ts` and `lib/print/jobs.ts` (`submitPrintJob`, `readPrintJob`).
3. Add `printer_grant` and script tokens. The Connect page creates, lists and revokes them.
4. Add the three REST routes.
5. Move the five live pages to `app/(web)/(app)/`, remove their fixture branches, and list recent jobs with their state on the console.

Done when a `curl` with a script token prints a note on the desk printer, the same request sent twice returns the same job, and the console shows it as USB accepted. This is checked on a virtual printer. The desk printer check waits for the operator.

### Step 3. MCP server (done)

Build:

1. Add `@better-auth/mcp` with its tables. The consent page at `/connect/consent` lets the person pick one printer and stores the choice as a `printer_grant`.
2. Add `app/mcp/route.ts` with the three tools, guarded by the plugin's `requireMcpAuth`.
3. Show the MCP URL on the Connect page, with a list of connections and a revoke button.

Done when Claude Code connects to `/mcp`, you approve one printer, and asking it to print a note produces paper. Revoking the connection makes its next call fail. This is checked with the official MCP client SDK on a virtual printer, in both protocol revisions. Connecting Claude Code itself and the desk printer wait for the operator.

### Step 4. Eve prints (done)

Build:

1. Add `agent/` with eve and a root `vercel.ts`, which replaces `apps/web/vercel.json`.
2. Add `agent_thread`. The app starts each eve session and signs the token that reaches it. The agent accepts a session only for the person it belongs to.
3. Add the tools `preview_document` and `print_on_my_printer`. They call the print service through `/api/agent`.
4. Add `agent/memory/file.ts` with `fileMemory()` and `byPrincipal`, and connect one private Vercel Blob store.
5. Add `ai_usage_event`, the `usage.recorded` hook that reports each answer's cost, and the check in the model function. The allowance comes from `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD`.
6. Make `/printers/[printerId]` live with `useEveAgent`. It replays the conversation from eve.

Done when Eve answers "hi", "print that" prints after the countdown, a new chat the next day recalls something you told it, and the header shows this month's spend. This is checked in a browser on the preview with a virtual printer. The desk printer and a real phone wait for the operator.

Steps 3 and 4 do not depend on each other.

### Step 5. Household and social

One slice at a time, in this order:

1. Printer settings and quiet hours. Quiet hours are one more condition on which job the board gets. (done)
2. Groups and group invitations. (done)
3. Messages to a group or a person. One message inserts one `print_job` per destination printer in one transaction. (done)
4. Paper replies and digests. The window closes on the sender's printer's first poll after the deadline. (done)
5. To-dos. (done)

Eve gains social and to-do tools after each feature exists. (done)

### Step 6. Camera and Photo Booth

One slice at a time, in this order:

1. Photos in messages: the `photo` element, Blob storage, and attaching a photo to a slip. (done)
2. The Camera page: take a photo with a short silent clip, review it, and send it. (done)
3. Photo Booth: three shots, a strip with captions, party strips, and keepsakes with their clips. (done)

### Step 7. Before a real recipient

1. Choose the final domain. Passkeys and each board's signed identity bind to the hostname. (done: `receipty.sh`)
2. Give the preview database an empty parent, so previews stop starting from a copy of production's data.
3. Build ownership transfer: the 30-second reset closes the ownership period. (done in the app and the firmware source. The board's new firmware is compiled but not yet flashed or tried on paper.)
4. Add a LICENSE, ESLint, and one CI job that runs typecheck, lint and build. (done)
5. Add Vercel Firewall rate limits on `/api/v1/*`, `/mcp` and `/api/device/*`. (done, in log mode)

### Step 8. Add a printer in one command

Someone who has deployed Receipty adds a board with one command, and understands what happens at every stage. Nothing secret is pasted or stored on the laptop.

1. **`pnpm flash-printer`**, for whoever runs the deployment:
   - Checks first: the Vercel CLI is signed in and linked, `uv` is installed, one board is on USB.
   - Creates a fresh printer enrollment key, saves it to the linked project's Production as `RECEIPTY_PRINTER_ENROLLMENT_KEY` (sensitive), redeploys the current production build and waits until it is live. On a host other than Vercel it prints the key and the variable to set.
   - Asks Receipty for this board's one-time grant, then runs the installer with it, the service address and the root certificate that the service's live TLS chain leads to. (`--preview` targets this branch's preview instead of production.)
   - Walks through the phone steps, waits until the board joins Wi-Fi and enrolls, and says so.
   - Offers another board, reusing the key, which it holds only in memory.
   - Explains itself: numbered stages, what each one does and why, how long it takes, and errors stated as cause and fix.
2. **Service:** a route that turns the enrollment key into a device registration and grant, rate limited, and a status route the command polls until the board enrolls. A grant stays single-use but lasts long enough for Wi-Fi setup at the workbench. While production is behind Vercel's login, the command reaches it with `vercel curl`, and the board still needs the desk bench bypass.
3. **Installer:** `scripts/flash.py` takes the grant from the command's environment, so it never touches disk. The board stores one root certificate, because its certificate setting is limited to about 4,000 bytes. Flashing for local Wi-Fi only still needs nothing but `uv`.
4. **Skill:** `.claude/skills/flash-printer/SKILL.md` runs the flow, reads the board's serial log when something fails, and answers: what the board stores, what ties it to one deployment, why adding a board needs a key, what running the command again does, why the rejected options were rejected (see Decisions), gifts, the Wi-Fi reset, the 30-second hold, and the protection that lasts until launch.
5. **Docs:** "Add a printer" in the README, "Deploy your own" ending with it. `device-admin grant` stays only for the automated device checks, which run against a throwaway database.

Done when, from a fresh clone of a linked deployment, `pnpm flash-printer` takes a blank board to **Make this printer yours** with no secret pasted or saved, every stage of its output says what is happening, running it again leaves the first board printing, and the skill answers each question in item 4.

## Operator actions

Only a person can do these.

1. Add `BETTER_AUTH_SECRET` to the Production environment, then merge the pull request for steps 0 to 2. The production deploy runs migrations `0001` to `0005`, because production has only the first one.
2. Flash the desk board's provisioning once for the production origin, then enroll and claim it again. Print a note with the commands in [Print from a script](workflows.md#print-from-a-script).
3. Set the AI Gateway project budget with `vercel ai-gateway budgets set project receipty --limit <dollars> --refresh-period monthly`. Vercel CLI 65.4 and later names the flag `--amount`. Until then, the per-printer allowance is the only cap on Eve's spending.
4. Buy `receipty.sh` and add it to the Vercel project. The service's address follows it automatically, and passkeys and each board's signed identity bind to it.
5. Give the preview database an empty parent in Neon, so previews stop starting from a copy of production's data.
6. Flash the desk board with the v0.2 release for the production address, then hold its button for 30 seconds and confirm a new claim slip prints.
7. After a week of real traffic, review the three rate limit rules in the Firewall dashboard and switch each from logging to returning 429.

## Open questions

1. eve's file memory has no call for the app to list or delete a person's memory. The person can ask Eve to forget something. If the app must delete memory itself, give `fileMemory()` a Postgres backend.
2. A hook that crashes partway can leave one model answer unrecorded, so a printer's recorded spend can run slightly under what it really spent. The AI Gateway project budget is the backstop.

## Out of this plan

- Hardware checks and the powered soak. They stay in [bench.md](bench.md).
- Approval of one person's Eve draft by a housemate.
- A spend ledger with reservations and rate cards.
- A database or schema per preview deployment.
