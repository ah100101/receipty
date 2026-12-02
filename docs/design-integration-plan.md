# Design integration plan

Goal: every kept screen looks and behaves like the reviewed design, wired to live data, and nothing ever says "Loading…".

The design is tag `prototype-v1`: pages in `apps/web/app/(prototype)/`, components in `apps/web/components/printswarm/`, rules in `docs/design.md`. Its screenshots at phone and desktop width are the reference for every check below.

## What went wrong

- **No app layout.** `app/(web)/(app)/` has no `layout.tsx`, so there is no sidebar, phone drawer, skip link or toast area.
- **One fallback per page.** 23 of the 24 app pages wrap everything in a single `<Suspense>` whose fallback is the text "Loading…" (`ScreenLoading`). Nothing shows until every read finishes.
- **Design layouts dropped.** 20 pages render on a bare column (`Screen`: an `h1` and a stack) instead of the design's `Workspace` → `PageHeader` → `.content`. Console, settings, account, connections, group settings and onboarding lost their design entirely.
- **The rest survived.** The stylesheet and every shadcn primitive are intact. About 60 design classes and 12 primitives sit unused. Chat, the feed reader, the to-do editor and the booth kept the design's markup.
- **The data layer is sound.** Claims, groups, messages, replies, digests, to-dos, media, booth, keepsakes, Eve and connections all have permission-checked reads and commands. The schema needs a few small additions, not a redesign.

## Decisions

Made on 2026-12-02: all five pages below are cut, and photos are built (option A).

### 1. Pages to cut

| Page | Recommendation | Why |
| --- | --- | --- |
| `/printers/[id]/approvals/[approvalId]` (a housemate approves someone's Eve draft) | Don't build | Listed under "Out of this plan" in the build plan. Eve's group sends are already approved by the requester in the chat. The chat's "shared requests" rows and the design doc's housemate approval go with it. |
| `/todo/today` (pick tasks for the day) | Don't build | The build plan's Today row: the product scope does not ask for it. The Today card on `/todo` goes with it. |
| `/review/slips` (slip gallery) | Don't build | Review scaffolding for the prototype's fixtures. |
| `/printers/[id]/todo` (one printer's lists) | Don't build | Repeats `/todo` with a filter. |
| `/setup` | Delete | It has no job left:<br>• Flashing is `pnpm flash-printer` (the page still says `uv run scripts/flash.py`).<br>• Wi-Fi setup is on the printed slip.<br>• Sign-in is on `/`. In service mode, `/` shows sign-in instead of redirecting here.<br><br>No printed slip or firmware links to it. Both not-found pages, `docs/workflows.md` and the README stop linking to it. |

The design's separate passkey step (`/claim/[code]/passkey`) stays merged into the claim page, as the design's own data-flow doc says. No decision needed.

### 2. Photos for people and groups

| Option | Cost | Result |
| --- | --- | --- |
| **A. Build them (chosen)** | About half a day | The design's photo pickers work on Account, Create group and Group settings. The product scope asks for group images and avatar uploads, and the build plan promised group photos with media.<br><br>Needs:<br>• one new column, for the group's image (avatars use the existing `household_user.image`)<br>• two viewing rules<br>• photos kept until replaced (see Data changes) |
| B. Keep initials and colour mosaics | Nothing now | A scope cut: `docs/product-scope.md` and `docs/build-plan.md` drop photos. Avatars stay initials in the person's printer colour, and groups stay four-colour mosaics. |

## The shell

- **Layout.** A new `app/(web)/(app)/layout.tsx` renders the design's `AppShell`:
  - skip link
  - sidebar at 1024 px and wider
  - phone drawer
  - `<main id="main">`
  - toaster

  Each page renders `Workspace` → `PageHeader` → content (`shell-parts.tsx`).
- **One navigation read, used in two places.**
  - The navigation needs the session, so the layout reads it inside its own `<Suspense>`, as Next's "Authentication with Cache Components" guide describes. React `cache` makes the sidebar and the drawer share one read.
  - The menu button in each `PageHeader` is a detached trigger for the drawer (Base UI's `Dialog.createHandle()`), so focus returns to it when the drawer closes. It carries no data.
  - The frame around them prerenders.
- **What the navigation holds.** `navigationFor(userId)` returns:
  - printers: name, icon, colour
  - groups: name, first four printer colours, image
  - people who share a group: name, colour, avatar, which group to open
  - the profile

  Groups, people and To-do appear in full mode only. Service mode lists printers with Settings and Console.
- **Signed-out visitors.** Claim, member invite, group invite, reply, digest, keepsake and `/connect/sign-in` keep the shell.
  - Each has its own sign-in, and `docs/design.md` gives each action one entry point per screen. So the navigation shows only the name, and the menu button is hidden.
  - A second sign-in in the navigation would also break the claim form, which keeps its signed-out state through a refresh.
- **Accent colour and collapsed sidebar without a flash.**
  - Both live in cookies that the browser writes. An inline script in the root layout's `<head>` copies them onto `<html>` before the first paint, and the stylesheet reads them there. This follows Next's "Preventing flash before hydration" guide, section "Storing the theme in a cookie".
  - The prerendered page stays generic and nothing jumps.
  - Once the navigation arrives, it says whose accent applies, and someone signed out gets the default. A cookie left by someone else on a shared browser lasts only until then. Sign-out forgets the accent.
  - Components that show the sidebar state read it with `useSyncExternalStore`. They hydrate with the server's expanded state, then update. A shared React state would change before the streamed navigation hydrates, and React does not patch attributes that differ.
  - Only a browser's very first visit shows the default accent until the navigation arrives.
- **Navigation stays current.**
  - A shared layout does not re-render on client navigation.
  - So every command that changes something the navigation shows calls `refresh()` from `next/cache`, as the to-do actions already do. The client refreshes that followed some of them are gone.
  - Those commands: claim or join a printer, save printer identity, create a group, join a group, rename a group, remove a printer from a group, save profile.
  - Commands that move to another page then call `redirect()`, following Next's redirect-after-a-mutation pattern. The old page never re-renders in between, so a claim can't flash "already claimed". Sign-in does the same on its way to the start page.
  - Leaving a printer already reloads the whole page.
- **No new caching.** If navigation measures slow later, the documented next step is `use cache` keyed by user id with `cacheTag`, and `updateTag` in those same commands.

## Loading

The rule, added to `docs/design.md` as a Loading section:

- **Never a loading message.**
  - `ScreenLoading`, `Screen` and every "Loading…" go.
  - The keepsake's "Opening the photos…" becomes a placeholder.
- **Shown at once:** the frame, fixed page titles ("Printer settings"), section headings and fixed copy.
- **Streamed:** each of these sits behind its own `<Suspense>`:
  - the navigation
  - back links
  - titles that are names
  - every data region

  These need the session or the address.
- **Placeholders:**
  - Plain `--paper-deep` blocks, sized like what replaces them.
  - Never slip-shaped, so nothing looks like a draft.
  - Still: no shimmer, pulse or fade.
- **Times:** "4:00 PM" in the viewer's own locale and time zone, as the design says. One `ClockTime` component follows Next's documented pattern for dates:
  - It takes an ISO instant. Times reach client components as instants, never as finished strings.
  - The server writes the time.
  - On a full load, an inline script corrects it before paint.
  - On client navigations, the browser formats it.
  - Feed times follow the design's `feedTime`: the time within 12 hours, then the weekday, then the date after a week.
  - Reply deadlines ("Replies until 2:00 PM") add the weekday, or the date after 6 days, when the deadline is 12 hours or more away.
  - "Napping, prints at 6:00 PM" needs an instant too. The feed read returns `quietEndsAt`: the next end of quiet hours after now in the printer's time zone, converted in SQL with `AT TIME ZONE`.

## Data changes

| Change | For |
| --- | --- |
| `device_registration.last_seen_at`, set by the board's authenticated poll at most once a minute | The console's "Online · Last check-in at 12:05 PM" and "Offline since 2:14 PM", and "Offline, will print when back" on deliveries.<br>Offline means no check-in for 3 minutes. The product scope asks for online/offline and last check-in. |
| `group_printer.joined_at`, nullable, filled for new rows only | The feed's one-line group events: "pip joined Friday Friends". The design has no other kind, and a group's first printer gets the same line when the group starts.<br>Rows from before the change show no line. Lines are fetched within each feed page's time range. The oldest page and an empty feed have no lower bound, so every line shows. Person threads show no event lines. |
| New printers get a generated name, icon and colour when their ownership starts, from the list Shuffle uses. Code only:<br>• The list moves from the client form to `printer-identity.ts`, beside the colours and icons.<br>• One helper serves both inserts: the claim slip, and the virtual printer's fixture path.<br>• It prefers a name no open printer uses, and adds a number once all 50 are taken. | "Meet pebble" instead of "Meet Printer 3F2A". The design generates the icon at claim time. |
| `printer_ownership.welcome_queued_at`, nullable | The welcome slip prints once. It queues only while this is empty, and is set in the transaction that queues the slip. |
| Photos for people and groups:<br>• two new media kinds, `profile` and `group`<br>• `media.expires_at` becomes nullable: a photo gets an expiry at upload like any other, and attaching it clears the expiry<br>• `printer_group.image_media_id`<br>• avatars stored in the existing `household_user.image` | Profile and group photos are kept until they are replaced.<br>• Uploads keep Blob's automatic expiry (`ttlDays`), so a file that is never attached deletes itself.<br>• Attaching is one transaction: lock the row that holds the reference, swap it, delete the replaced media row, then, last before commit, clear the new file's expiry with `setTtl(pathname, { ttlDays: null })`. The replaced file is deleted after commit.<br>• The expiry checks in `lib/media` treat null as kept.<br>• `mayViewMedia` gains two rules, each tied to the current reference. A `profile` photo that is its owner's `household_user.image` opens for anyone who shares an open printer or group with them, or may read a message they sent, so a person who left a group keeps their photo beside their messages. A `group` photo that is its group's `image_media_id` opens for that group's members.<br>• Better Auth's `/update-user` endpoint is turned off, since today anyone signed in can write any `image` through it. Only the save-profile action writes `image`, after checking the photo is the caller's own `profile` photo.<br>• Camera's "Your photos" still lists only camera photos.<br>• Full mode only. Service mode stores no media, so its Account page has no photo picker. |

Not changing:
- `printer_ownership.time_zone` stays the quiet-hours setting. Times on screen use the viewer's locale instead.
- No column for failures. See delivery states.

Migrations run in the production build, as today. Nothing to approve.

## Delivery states

This table replaces the one in `docs/design.md`. The first matching row wins.

| Condition | Copy |
| --- | --- |
| USB accepted every byte | "Printed 12:02 PM" |
| Canceled: keepsake deleted, ownership reset | "Canceled" |
| Queue retention ended | "Expired after 7 days" |
| No check-in for 3 minutes | "Offline, will print when back" |
| Quiet hours | "Napping, prints at 6:00 PM" |
| Anything else, including a slip the board is fetching (`sending`) | "Waiting to print" |

The design's "Didn't print the first time" is dropped:
- The board never reports a failure.
- An expired lease can mean the slip printed but its acknowledgment was lost.

It returns when the firmware reports failures.

Console rows are titled by, in order:
1. The slip's first heading element. Group messages always start with one, such as "For Morgan · From Alex", so they need no rule of their own.
2. Otherwise, the slip's first line of text.
3. Otherwise "Photo" for a photo slip, else "Slip".

## Screens

Every kept page moves onto `Workspace` → `PageHeader` → content and gets its design layout at both widths. Prototype files are in `apps/web/components/printswarm/` at the tag.

| Route | Prototype source | Today | Work |
| --- | --- | --- | --- |
| `/printers/[id]` chat | `eve.tsx`, `monthly-allowance.tsx`, `composer-menu.tsx` | Ported | • Header with tile, Silkscreen name and allowance.<br>• The composer's `+` menu (Photo Booth, Camera), which becomes the way into printer capture.<br>• Remove shared requests. |
| `/printers/[id]/console` | `service.tsx` PrinterConsole | Bare list | • Status line.<br>• Recent jobs with delivery copy.<br>• Your connected agents in the right column, with "Manage connections ›".<br>• People, member invite and Leave move to Settings, as designed. |
| `/printers/[id]/settings` | `settings.tsx`, `printer-identity-form.tsx`, `quiet-hours.tsx` | Bare column | • Identity editor on the left.<br>• On the right: Quiet hours, and People at this printer (members, Print a member invite with a preview, Leave printer). |
| `/printers/[id]/connect` | `service.tsx` AgentConnections | Bare column | • MCP command with Copy.<br>• Your connections with Revoke, on the right on desktop.<br>• Script token form. |
| `/connect/consent` | `service.tsx` Consent | Bare column | Design layout. Keeps the live request checks and client details. |
| `/connect/sign-in` | none | Bare column | Shell and header around the existing passkey sign-in. |
| `/claim/[code]` | `onboarding.tsx` Claim | One page | Redesigned. See the next section. |
| `/printers/[id]/welcome` | `onboarding.tsx` Welcome | Rename form | Redesigned. See the next section. |
| `/printers/[id]/member-invites/[code]` | `onboarding.tsx` MemberInvite | Claim form | "Join pip?" with the design's explanation, saying "shared lists" where the design said "kitchen lists". Service mode names what it has: the printer, its history, and each person's own agents and tokens. Keeps the account choice and every state. |
| `/groups/[id]` and `/groups/[id]/people/[personId]` | `feed.tsx`, `composer.tsx`, `composer-menu.tsx` | Ported | • Header with mosaic or avatar and the Group settings link.<br>• Event lines.<br>• Delivery states.<br>• The `+` menu. |
| `/groups/[id]/settings` | `group-settings.tsx` | Bare column | • Name and photo form.<br>• On the right: Member printers with Remove, and Group invitation (lifetime, Print invite, preview). |
| `/groups/new` | `onboarding.tsx` NewGroup | Tabs | Design layout, with the group photo picker. |
| `/group-invites/[code]` | `onboarding.tsx` GroupInvite | Bare column | Group name as the header. Design states. |
| Camera and booth, printer and group (4 routes) | `camera.tsx`, `booth-viewfinder.tsx` | Bare column | Header with a back link to where you came from. Design layouts at both widths. The capture code is already ported. |
| `/reply/[id]` | `paper.tsx` Reply | Bare column | • "From · Replies until" line.<br>• Original slip disclosure.<br>• Form.<br>• Reasons as headings. |
| `/digest/[id]` | `paper.tsx` Digest | Paragraphs | The digest drawn as a slip, then Share. |
| `/keepsake/[id]` | `paper.tsx`, `booth-keepsake.tsx` | Bare column | Header and design layout. Keeps the guest gate and Delete. |
| `/todo` | `todo.tsx` ListIndex | Bare list | • Progress rings and previews.<br>• Personal and Shared in equal columns.<br>• New list dialog. A personal list belongs to no printer, so its "Who can edit" choice takes the place of the design's Printer choice: "Just me", or "Everyone at" each printer. |
| `/todo/[listId]` | `todo.tsx` ListEditor | Ported | Header with back link. |
| `/account` | `settings.tsx` Account | Text links | Name and photo form, Passkeys, Your printers and Sign out, in two columns.<br>• Each passkey reads "Passkey added" and its time. The design's "This device" was sample data, and passkeys store no device name.<br>• "Add passkey" always shows. The design hid it after a second passkey. |
| `/` | `app/(prototype)/page.tsx` | Matches | • Service-mode copy, replacing `/setup`.<br>• Virtual printers link in development and previews. |
| `/dev/printers` | none | Operator tool | Unchanged, and outside the shell. |

## Meet your printer, and making it yours

These stay inside the design's rules: no confetti, emoji, illustrations or bouncing, and a slip appears only for something that will print.

**`/claim/[code]` "Meet your printer"**
- **The printer comes first:** its tile at 96 px and its generated name in Silkscreen, at display size.
- **Two lines of copy:**
  - A warm one: "pebble prints notes from your people, your lists and your agent." Service mode has no groups, lists or chat, so it says "pebble prints what your agents and scripts send."
  - What claiming does: "Your phone saves a passkey, so there's no password."
- **The live form stays:**
  - A display name for a new account.
  - "Claim as Alex" when signed in.
  - Signing in with an existing passkey.

  The primary button is in the printer's colour.
- **Every state stays:** invitation used, already claimed (with Open printer), expired, already a member.

**`/printers/[id]/welcome` "Make this printer yours"**
- **A live preview.** The 96 px tile and the name update as you type, shuffle, or pick a colour or icon. The primary button takes the colour you pick.
- **A preview of the printer's first slip**, beside the form on desktop and below it on phones.
  - It is the design's welcome slip, built with your choices: "Welcome to Receipty!", "pebble is ready", "Your next conversation can go on paper."
  - It fills the empty right column the design had.
- **The welcome slip prints once, whichever button you press.** "Save and continue" and "Skip for now" are both buttons that call the same action.
  - The printer prints it while the chat opens on "What's on your mind?" (in service mode, the console).
  - The product scope's first acceptance scenario needs this slip.
  - It queues only while `welcome_queued_at` is empty, so a reload, a double tap or another member opening the page can't print a second one.
  - The action renders the slip before saving. A name the slip font can't print, such as an emoji, gets a form error instead of a failed save.
- **The slip carries the printer's name.** Its pixel icon on paper waits for the renderer (see Not in this plan).

## Design gaps fixed instead of copied

- **Motion.** `docs/design.md` asks for two movements the prototype never built:
  - New slips slide down 8 px and fade in over 200 ms.
  - Delivery states cross-fade over 150 ms.

  With reduced motion, only the fades remain.
- **Welcome slip.** Drawn in the design, never printed. Now it prints.
- **Times.** The viewer's locale replaces a fixed Chicago clock.
- **Failure state.** Dropped until the board can report it.
- **Titles.** Tab titles match page headers.
- **Already fixed in the live app, so kept:**
  - Person threads show both directions.
  - Digests are built from real replies.
  - The reply page says "You can reply once" and names the sender, printer and group. The design's "Your final reply" suggests a reply can be changed. It can't.
  - Consent says the agent can read "the status of its own prints", which is all its token allows.
- **Buttons that wait for words.** Create group, Create list, Create token, Send reply and the claim and join buttons stay disabled until their field has words. The design shows them ready. The server renders them disabled, so a press before the page is ready can't submit the form to the address and lose the slip's code.
- **Saves that wait for a change.** Group settings' "Save changes" waits for a change, like the design's "Save profile" and the printer's "Save changes".
- **Review links dropped.** The design's "Review consent" on the connections page and the back arrow on consent opened its fixtures. Consent opens from an agent's sign-in, and Deny is the way out.
- **Camera.** A printer's camera has no "Print options": it prints only to that printer. "Choose a photo" appears when the device has no camera or the permission was declined, as the build plan says.

## Live behaviour that must survive

- **Paper pages:** secrets stay in the address fragment, and these pages sign in in place.
- **Claim and member invite:** a display name for new accounts, existing-passkey sign-in, "Claim as", and every state.
- **Eve:** streaming, New chat, and printing your own words once the allowance is used.
- **Feed:** paging ("Earlier slips"), and refreshing while slips wait.
- **Also kept:**
  - the MCP consent request checks
  - keepsake delete
  - the camera's "Your photos"
  - the booth's AI captions
  - choosing a photo when there's no camera
  - "Print with a token", the script help under the token form
- **Capture stays reachable.** Printer camera and booth now open from the chat's `+` menu.

## Phases

All work is on branch `design-integration` in one PR. Each phase leaves the preview deployable, with typecheck, lint and build passing.

| # | Phase | What you can see after it | Estimate |
| --- | --- | --- | --- |
| 1 | Shell, navigation, drawer, headers, placeholders, accent and sidebar cookies, and `refresh()` in commands. Every page moves onto the design's frame. | Sidebar, drawer and headers everywhere. No "Loading…". | 6 hours |
| 2 | One migration (`last_seen_at`, `joined_at`, `welcome_queued_at`), status reads, delivery states, `ClockTime`, generated names | Console status, offline states, event lines, times in your locale | 4 hours |
| 3 | Printer screens: console, settings, connect, consent, sign-in, chat header and `+` menu | The printer section matches | 4 hours |
| 4 | Claim, welcome, welcome slip, member invite | The new first-run flow | 3 hours |
| 5 | Groups, paper pages, camera and booth layouts | Group, reply, digest, keepsake and capture pages match | 5 hours |
| 6 | To-do index, account, photos | The rest match, with photos on Account, Create group and Group settings | 8 hours |
| 7 | Motion, deletions, doc updates, side-by-side review | Proof it matches | 3 hours |

Total: about 33 hours, so 4 working days.

Your steps at the end:
1. Review the side-by-side sheet.
2. Merge the PR. Migrations run in the production build.
3. Print one slip on the real board and check that its console reads "Online".

## How we check it matches

1. **Side by side.** A contact sheet shows every kept route at 390×844 and 1280×800, next to the `prototype-v1` screenshot of the same screen. Every difference is either real data or listed in this plan.
   - The full sheet runs locally on the same code, on a throwaway database. The digest needs a reply window closed early in SQL, which the shared preview database shouldn't get.
   - The preview gets the main pages, to catch differences in the production build.
2. **First paint.** On a full load and on a client navigation, every page shows the frame, header and placeholders.
   - Checked with a one-off `instant()` script from `@next/playwright`. It is installed in the scratchpad only and not committed.
   - Next's docs say an `instant()` scope is the same as the Navigation Inspector's "Pause on navigations", so the script covers every page instead of a few by hand.
3. **First run.** On the preview, a virtual printer goes from claim to welcome, and:
   - the welcome slip prints once
   - the sidebar shows the printer without a reload
   - "Without a reload" is checked locally, on the same code. When an action redirects, Next fetches the next page from its own address with the visitor's cookies. The check signs in to the protected preview with a header, which isn't forwarded, so Vercel's login page answers that fetch and Next loads the page in full.
4. **No leftovers.** No page-wide fallback and no loading text remain.
   - "Opening camera…" in the viewfinder and the booth's "Fitting your props…" are designed copy and stay.
   - The chat's print card keeps "Sending…" and "Sending to the print queue…", which describe the person's own action in progress.
   - Its slip preview shows a placeholder while it draws. Its send button reads "Print" until it knows where the slip goes.
5. **Builds.** Typecheck, lint and build pass.

## Deleted or changed at the end

- **Deleted code:**
  - `Screen`, `ScreenLoading` and the `.household-screen` styles.
  - Styles for cut pages: Today, gallery, approvals, shared requests.
  - shadcn primitives that nothing imports after the port.
- **The verify script:** `apps/web/scripts/verify-household.mjs` and its two `verify:household` package scripts. It checks the old screens, and the build plan says to delete a broken script unless repairing it takes minutes.
- **Dependencies only they used:** `playwright`, used only by the verify script, and `sonner`, used only by its unused primitive.
- **`/setup`** and its links in both not-found pages, `docs/workflows.md` and the README.
- **`docs/design.md`:**
  - Gains the Loading section and the new delivery table.
  - Loses the lines for the gallery, Today and housemate approval.
- **`docs/build-plan.md`:**
  - Camera opens from the chat's `+` menu, not the console.
  - The Group photos row says they are built.
  - The "How long", "Who sees a photo" and `media` rows cover profile and group photos: kept until replaced, and who may see them.
  - The feed row's napping time is in the viewer's time zone, not "Chicago time".
- **`docs/product-scope.md`:** the 30-day media lines (digital keepsakes, and deadlines) make an exception for profile and group photos.
- **`docs/screen-data-flows.md` and `docs/workflows.md`:** updated to match the new screens.

## Not in this plan

- **Failure reports from the board**, which "Didn't print the first time" needs. Firmware work.
- **USB or paper state on the console.** Firmware work.
- **Pixel icons on paper.** `docs/design.md` says slips print the sender's icon, but the slip renderer has no icon element yet.
- **Unread markers.** The design has none.
- **Photos on replies.** The design's reply page has an optional photo. The build plan's step 6 added photos to slips, the camera and the booth, but not to replies, so replies stay text.
