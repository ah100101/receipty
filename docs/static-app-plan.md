# Static web app plan

**Status.** This plan was completed. It describes the fixture prototype as tagged `prototype-v1`. Screens that have gone live were removed from the prototype, and the browser walkthrough script was retired with them. The current build order is in the [build plan](build-plan.md).

Build the Printswarm web app as a clickable, static prototype inside `apps/web`, so we can review real pages on a phone and a laptop before any of it is wired to accounts, Neon, Queues or Eve. Every screen follows the [Paper Route design language](design.md) and the [product scope](product-scope.md). The canvas mockups are a starting point, not the spec. When a page disagrees with the scope, the scope wins and `design.md` gets updated.

**Implementation status** — All seven phases are implemented on `paper-route-static-app`. The full-mode homepage welcomes visitors at `/` and opens their workspace through simulated passkey sign-in. Open `/printers/pip` for the private chat, `/groups/friday-friends` for the print feed, or `/review/slips` for all 13 paper designs.

For a local review, set `PRINTSWARM_PROTOTYPE=1` in the repository root’s `.env.local` and run `pnpm dev`. The browser walkthroughs run against a running app with `pnpm verify:prototype`. Install Chromium once with `pnpm --filter @printswarm/web exec playwright install chromium`, or set `PRINTSWARM_BROWSER_CHANNEL=chrome` to use installed Chrome. Set `PRINTSWARM_REVIEW_URL` to test a different origin.

The walkthroughs simulate passkeys and use locally held fixtures. Real phone camera permissions, iOS Safari and scanning printed QRs still need a device walkthrough.

## What "static" means here

| Real in the prototype | Faked in the prototype |
| --- | --- |
| Every route, layout, component and design token we will ship | Sign-in, passkeys and sessions. A viewer switcher stands in |
| Interactions inside a page: composer, destination picker, print countdown, dialogs, approvals, reply form, to-do edits | Persistence. Interaction state lives in the browser and resets on reload |
| Permission outcomes, read from fixture data (Alex can't reply to Morgan's slip) | Server checks. Fixtures encode the expected answer |
| Delivery lines moving through their states on a timer | Queues, the device API and real paper |
| The phone's camera preview when allowed | Uploads, captions and image generation |
| Eve threads built from the shadcn/ui AI Elements patterns | Model calls. Eve replies come from scripted transcripts |

## Keeping the prototype out of production

The production origin serves the bench printer and the device API, so it must never show fake data.

1. Every prototype page lives in one route group, `app/(prototype)/`, with its own root layout that imports `globals.css` and the fonts.
2. Hardware setup at `/setup` and the virtual station at `/dev/printers` use the separate `app/(service)/` root layout. API routes stay independent of both layouts.
3. In full mode, `/` serves the public welcome outside the workspace. Its sample note is written for the homepage. The review sign-in control is available only when the prototype is enabled. In service mode or on the default production bench, `/` opens `/setup`.
4. A nested layout inside `(prototype)` calls `await connection()` and then `prototypeEnabled()`. It calls `notFound()` when the prototype is off. Reading the flag per request means a prerendered page can't bake in the build-time value.
5. `prototypeEnabled()` goes in `lib/printer-environment.ts` next to `printerScope()`. It returns true when `PRINTSWARM_PROTOTYPE=1`, and throws if the flag is set while `VERCEL_ENV` is `production`.
6. Set `PRINTSWARM_PROTOTYPE=1` for Vercel Preview and in the root `.env.local`. Add `--env-file-if-exists=../../.env.local` to the `build` script as well, so a local `pnpm build && pnpm start` sees the flag.
7. Each route group gets its own not-found page. Moving between the two root layouts does a full page load, which is expected.

## Stack

1. **Next.js 16.4 App Router**, already in `apps/web` with React 19.3. Read the bundled docs in `node_modules/next/dist/docs/` before writing routes.
2. **Tailwind CSS v4.** Install `tailwindcss`, `@tailwindcss/postcss` and `postcss`, then add `postcss.config.mjs` and `app/globals.css` with `@import "tailwindcss";`. The tokens from `design.md` become CSS variables there, and the type roles become utilities (`text-title`, `text-section`, `text-body`, `text-meta`, `font-printer`, `font-slip`).
3. **shadcn/ui** for every control: button, input, select, combobox (destination picker), toggle group (Roast/Compliment), time inputs (quiet hours), tabs, dropdown menu, dialog, sheet and toast (sonner).
   - Add `"paths": {"@/*": ["./*"]}` to `apps/web/tsconfig.json` first, then run `pnpm dlx shadcn@latest init` from `apps/web`.
   - Init asks for one primitive library: Radix, Base UI or React Aria. Pick one and use only that.
   - Restyle through the variable mapping in `design.md`, with no default shadows.
   - Light theme only: hard-code `theme="light"` on the toaster, remove `next-themes`, and delete the `.dark` block and `@custom-variant dark` that init adds.
4. **shadcn/ui AI Elements patterns** for the Eve thread: Chat, Message, Prompt Input, Tool and Confirmation. These are copied into the project, with no package to install. Use the patterns from [ui.shadcn.com/docs/ai-elements](https://ui.shadcn.com/docs/ai-elements). Don't use the old `elements.ai-sdk.dev` registry: it is deprecated at the end of November 2026 and pulls in the `ai` package, `streamdown` and `shiki`. The prototype needs neither `ai` nor `@ai-sdk/react`.
5. **`next/font/google`**: Figtree (variable), IBM Plex Mono with `weight: ["400", "600"]`, and Silkscreen with `weight: ["400"]`, all with `subsets: ["latin"]`. Pixel icons are inline SVG components, one per printer.

Each control comes from exactly one library. The feed `Composer` is built on shadcn/ui alone, not on the AI Elements prompt input.

## Route map

Every route works at 390 px (phone) and from 1024 px (collapsible workspace navigation and task-specific desktop layouts). Path segments are stable ids, never names, because printers and groups can be renamed and display names can repeat. Fixture ids are readable (`pip`, `friday-friends`) but are treated as opaque.

**Service mode** (`PRINTSWARM_MODE=service`, built first):

| Route | What it shows | States to review |
| --- | --- | --- |
| `/printers/[printerId]/console` | Printer console: status, quiet hours, people at the printer, connected agents, recent authorized jobs with delivery lines | Online, offline, quiet until 6 PM, stale check-in, no jobs yet |
| `/printers/[printerId]/connect` | Manage connections: MCP command, tokens, revoke | Nothing connected, two connections, just revoked |
| `/connect/consent` | MCP sign-in consent naming the client, printer and actions | Pick a printer, deny |

**Setup and joining:**

| Route | What it shows | States to review |
| --- | --- | --- |
| `/claim/[claimCode]` | Meet your printer from the claim slip. Viewing never consumes the claim | Valid, expired slip, already claimed, signed in already |
| `/claim/[claimCode]/passkey` | Create a passkey or sign in to an existing account | New account, existing account |
| `/printers/[printerId]/welcome` | Name, icon and the optional voice prompt for the persona | Skipped, customised, budget used up (default persona, no generation) |
| `/printers/[printerId]/member-invites/[memberInviteCode]` | Join someone's printer as a second person | Valid, expired, already a member, new account after a lost phone (shared history yes, private chats and to-dos no) |
| `/groups/new` | Create a group with a name and image, or scan an invite | Create, scan |
| `/group-invites/[groupInviteCode]` | Add your printer to a group | Valid, expired, no printer yet (claim first), already a member, choose which of your printers joins |

**Full-mode hub:**

| Route | What it shows | States to review |
| --- | --- | --- |
| `/` | Public welcome with an example slip, sign-in and printed setup instructions | First visit, return from sign-out, sign in with an existing printer or none |
| `/printers/[printerId]` | Private Eve chat with the printer persona | Conversational replies, explicit print tools with a countdown or shared approval, budget used up (ordinary printing still works) |
| `/printers/[printerId]/approvals/[approvalId]` | Approval for any member of the initiating printer: only the slip, destinations, copies and deadline | Pending, approved, "Don't send", approved by someone else (one submission), requester lost access on recheck, past the approval deadline |
| `/printers/[printerId]/settings` | Rename or shuffle the shared printer and agent name, personalize its appearance, schedule quiet hours, manage members and leave | Sole member, two members, after leaving |
| `/groups/[groupId]` | Group print feed and composer | Normal, fig in quiet hours, lantern offline, subset send, addressed slip, "Ask for replies" with a deadline, "pip joined Friday Friends" line, new member viewing history from before they joined (no reply action) |
| `/groups/[groupId]/people/[personId]` | Slips addressed to one person | Morgan at two printers gets one slip at each, one reply total |
| `/groups/[groupId]/booth`, `/printers/[printerId]/booth` | Photo Booth for that destination: three shots, then the print countdown | Everyone (4 slips), party printer picked (6 slips), compliment mode, retake, stopped, budget used up (clean photos, no captions or invented names), camera refused (placeholder frames) |
| `/groups/[groupId]/camera`, `/printers/[printerId]/camera` | Camera with retake and review, then the print countdown | Accepted, retaken, kept without printing |
| `/todo`, `/todo/today`, `/printers/[printerId]/todo`, `/printers/[printerId]/todo/[listId]` | Personal and printer-shared lists, tags, a personal daily checklist, filtered paper slips | Personal, shared, a name tag that grants no access |
| `/groups/[groupId]/settings` | Name, image, printers, remove dialog, print invite with its lifetime | Remove fig, remove the founding printer, choose 60, 14 or 1 days |
| `/account` | Display name, avatar, passkeys, sign out | One passkey, two passkeys |

After the countdown, Booth and Camera return to the destination they were opened from.

**Paper, opened from a QR:**

| Route | What it shows | States to review |
| --- | --- | --- |
| `/reply/[messageCode]` | The only reply screen | Open, for someone else, already replied, past the deadline, signed out, Jo and Sam each replying to one kitchen slip |
| `/digest/[digestCode]` | Replies printed at the sender's printer, with an explicit share action | Has replies, shared |
| `/keepsake/[keepsakeCode]` | Booth keepsake download | Guest within 48 hours, needs sign-in, expired at 30 days |

The full names make the QR codes slightly denser. Revisit the short forms during paper studies if a QR scans poorly at 576 dots.

**Review only:**

| Route | What it shows |
| --- | --- |
| `/review/slips` | Every slip design at 576-dot width: claim, welcome, member invite, group invite, "pip joined Friday Friends", "Welcome to Friday Friends, pip!", group message with reply QR, addressed message ("For Morgan · From Jane"), booth strip, booth keepsake, reply digest, to-do list, Eve recipe with source QR |

The zero-reply case has no route because it produces no digest. Fixtures confirm the sender's printer receives nothing.

## Shared pieces

Build these once, in `components/printswarm/`.

| Component | Used by |
| --- | --- |
| `PrinterTile`, `PrinterName`, `GroupMosaic`, `Avatar` | Everywhere |
| `AppShell` and a shared destination header, mobile drawer and desktop sidebar | All hub, console and settings pages |
| `Slip`, rendered from a print document, with the jagged edge | Feed, Booth, Camera, approvals, reply, slip gallery |
| `FeedItem` and `DeliveryLine` with all six states from `design.md` | Feeds, console job list, Eve tool results |
| `Composer` with a media menu with labelled icons and a separate print settings control | Feeds and Eve chat |
| `PrintCountdown` | Booth, Camera, Eve own-printer prints, composer sends |
| `ApprovalCard` | Inline in the requesting chat and on the shared approval route |
| `ReviewLink` | Every internal link, so the viewer and scenario stay in the URL |

Fixture slips are draft print documents: a JSON composition of the elements in `product-scope.md` (photo, caption, heading, text, tag, labelled QR, divider, rows and stacks) plus a theme. The draft type lives in `lib/prototype/print-document.ts` and is replaced by the versioned public schema when the renderer is built.

## Review tools

Expand **Review tools** in the desktop sidebar or the mobile navigation drawer on any prototype page.

1. **Viewing as:** Alex, Morgan, Jo, Sam, Jane or Riley. Switching changes the nav, permissions and reply outcomes.
2. **Scenario:** fig in quiet hours, lantern offline, Eve budget used up, invite expired, claim expired.
3. **Mode:** full or service. Service hides Eve, feeds, Booth, Camera and To-do and opens the printer console, matching `PRINTSWARM_MODE=service`.
4. **Reset:** clears interaction state back to the fixtures. The viewer, scenario and mode in the URL stay as they are.

How the state works:

- Viewer, scenario and mode are query parameters, so a link reproduces what the reviewer saw. Every internal link goes through `ReviewLink` so they're never dropped.
- The server layout and each page await the request-time prototype guard before rendering fixtures. Interactive leaves read the router’s query context and subscribe to browser memory through `useSyncExternalStore`. The layout stays on the server. These routes render their controls on the initial request without a Suspense fallback.
- Pages read fixtures in client components. Server pages don't read `searchParams`.
- Interaction state (sends, edits, approvals, replies) is in memory and resets on reload.

## Fixture data

One typed file, `lib/prototype/fixtures.ts`:

- **Fixed time:** `PROTOTYPE_NOW` is a constant. Every "past the deadline", "within 48 hours" and "a week ago" is computed from it, so the review states don't drift and the server and browser render the same text. Timers start only in `useEffect`.
- **People:** Alex (pip), Morgan (pip and lantern), Jo and Sam (biscuit), Jane (lantern, started Friday Friends) and Riley (fig).
- **Groups:** Friday Friends (all four printers) and Book club (pip plus two printers that exist only in fixtures).
- **History:** a week of messages, booth strips, an addressed slip to Morgan at pip and lantern, a slip held past its reply deadline, a reply digest, a question with zero replies, a join announcement, and one delivery in each of the six delivery states.
- **Eve:** scripted threads for a recipe printed to pip, a group send waiting for approval, and a monthly allowance of 5 tokens. Pip starts with 1.25 tokens of fixture usage. The fresh and exhausted scenarios show zero and full usage respectively.
- **To-do:** a personal list, a shared kitchen list and tags.
- **Agents:** a Claude Code MCP connection, a "Morning weather" token and recent jobs for the console.

Pages read fixtures through plain functions in `lib/prototype/data.ts`, such as `getGroupFeed(groupId, viewerPersonId)`. When the real service lands, these are replaced one at a time and the pages stay the same.

## Camera on phones

- Protected previews are HTTPS, so `getUserMedia` is available. Each phone reviewer signs in to Vercel or uses a Shareable Link, because Deployment Protection stays on.
- The `<video>` element needs `playsInline`, `muted` and `autoPlay`, or iOS Safari shows a single frame.
- In-app browsers can refuse the camera or keep asking. Treat `NotAllowedError` as "use placeholder frames".
- Stop every track when the page unmounts. Mirror the live preview only, never the captured frame.

## Build order

Each phase ends with a protected Vercel preview and the listed walkthrough.

| Phase | Work | Walkthrough on the preview | Time |
| --- | --- | --- | --- |
| 1. Foundation | Route groups and guard, Tailwind, shadcn/ui, tokens, fonts, type utilities, pixel icons, shells, `ReviewLink` and review tools, fixtures with `PROTOTYPE_NOW`, draft print document type, `Slip` | Shells on phone and desktop, every printer colour, type roles, production returns 404 | 2 days |
| 2. Service mode | Printer console with recent jobs, delivery lines in all six states, Manage connections, consent | Switch to service mode, revoke an agent, read each delivery state | 1 day |
| 3. Group feed | Group and person feeds, composer with destination picker and reply window, countdown on sends, join lines, pre-join history, group settings with remove dialog and invite lifetime | Send to Everyone, to two printers and to Morgan, watch the delivery lines, remove fig | 1.5 days |
| 4. Booth and Camera | Camera preview with fallback, three-shot capture, print countdown with pause, party printer, compliment mode, budget fallback, Stop and Print now | 4-slip and 6-slip outcomes, interrupt the countdown, retake, refuse the camera | 1.5 days |
| 5. Eve | AI Elements thread, scripted replies, own-printer print with countdown, approval card and every approval state, budget state | Ask for a recipe, ask for a group send, approve as Morgan, decline as Alex | 1.5 days |
| 6. Setup, invites and paper | Claim, passkey, persona, member invite, create or join a group, reply, digest, keepsake | Unbox as Jo, join pip as a second person, reply as Alex and then Morgan, reply as Jo and Sam | 1.5 days |
| 7. The rest | Printer settings with leave, to-do, account, the full slip gallery | Edit a shared list, leave a printer, check every slip | 1 day |

About 10 days of build time. Phases 3 to 7 can be reordered to see a particular flow sooner. Service mode stays second, matching the architecture's first software milestone.

## Not in this plan

These stay out so the prototype stays static: real passkeys, the database, Queues, ESC/POS rendering, the versioned print schema, Eve runtime and model calls, media upload, QR scanning, and the 30-second transfer on the board. Each is swapped in behind `lib/prototype/data.ts` when the [implementation sequence](build-plan.md) reaches it. [UI SDK](https://ui-sdk.dev) isn't in the build either. It can replace a single control later if there's a concrete need.

## Decisions

Settled on November 26, 2026, in one round before scaffolding as the architecture asks.

1. **Eve group sends keep explicit approval**, as `product-scope.md` requires. Any member of the initiating printer approves the exact slip, destinations, copies and deadline.
2. **shadcn/ui runs on Base UI.** Every control uses it, and no Radix or React Aria primitives are added.
3. **Booth and Camera use the real camera** in the browser, with nothing uploaded. If permission is refused, they fall back to placeholder frames.
4. **Hosted MCP URL:** the Connect page shows `[YOUR PRINTSWARM URL]` until the domain is chosen.
5. **Failure cause:** delivery lines say "Didn't print the first time" unless the board reports a cause.

## How the build runs

All seven phases run in one go, without stopping for review between phases.

- Work happens on a new branch off `main`. The first commit holds the pending doc changes (scope, architecture, design and this plan), then there is one commit per phase. Nothing is pushed to `main` and nothing deploys to production.
- Each phase is deployed as a protected Vercel preview, with `PRINTSWARM_PROTOTYPE=1` set for Preview only.
- Each phase's walkthrough is still run, against the preview and `pnpm dev`, before the next phase starts. Problems are fixed in place.
- Anything that needs a human is listed at the end instead of blocking the run: passkeys, a real phone camera, iOS Safari and QR scanning.
