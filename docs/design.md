# Receipty design language: Paper Route

This is the source of truth for how the Receipty web app looks, reads and behaves. It covers the full-mode conversation app, QR reply routing and the printer console. Paper output follows its own rules in the [receipt section](#receipt).

## The idea in one paragraph

Receipty is a paper route: receipts delivered from house to house. The screen is flat, warm paper. Anything that will print looks like a torn thermal receipt. Every printer is a small character with its own color and pixel icon, and that color is how people recognise a destination at a glance. Everything else stays quiet: one sans-serif, a short type scale, no decoration. The design is inspired by Vercel's restraint, with warmth added on purpose.

## Principles

1. **Paper is the hero.** The screen frames the receipt. If something will print, show it as a receipt. If it will not print, do not make it look like paper.
2. **Color means a printer.** Printer colors are the only bright colors on screen. The single exception is deadline red. Never use a printer color for decoration, a heading or a general accent.
3. **One font per job.** Figtree for the screen, IBM Plex Mono for paper, Silkscreen for printer names and the Receipty wordmark. No other fonts and no exceptions.
4. **Say what the paper will do.** Status copy says what happens next in plain words: "Prints at 6:00 PM", "Held for quiet hours". Never claim more than the hardware knows.
5. **Friendly, not cute.** Warm wording and rounded controls, but no emoji, mascots, illustrations, gradients or confetti.
6. **Flat.** No shadows, glows, glass or gradients. Separate things with spacing first, then a dashed rule, then a solid rule. The one exception is the drawn printer on the signed-out homepage: its receipts cast a soft shadow, so the paper looks real as it hangs and falls.
7. **Print by default.** Every flow should end in paper without extra taps. Choose a sensible default, show it, and start a short countdown. The person can step in to change something or stop, but never has to. Prefer a countdown over a confirmation, and a confirmation over a form. Ask for an explicit approval only where the product scope requires one.

## Color

All colors are CSS custom properties. Tailwind and shadcn/ui read them; components never use raw hex.

### Surfaces and ink

The web app supports light and dark modes (defaulting to the device's `prefers-color-scheme`, overridden with a cookie before the first paint). Physical thermal receipts (`--slip`, `--slip-draft`, `--slip-ink`, `--rule-slip`) stay unchanged in both modes so receipts on screen always match real paper.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--paper` | `#F1EDE4` | `#151412` | Page background |
| `--paper-deep` | `#E7E2D7` | `#1F1D1A` | Hover fills and inactive controls |
| `--surface` | `#FFFDF8` | `#23211E` | Composer, inputs, dialogs and sheets |
| `--slip` | `#FFFDF8` | `#FFFDF8` | Printable thermal receipts (always real paper) |
| `--slip-ink` | `#1C1B18` | `#1C1B18` | Text and rules inside thermal receipts |
| `--ink` | `#1C1B18` | `#EFECE5` | Body text and selected navigation |
| `--ring` | `rgb(28 27 24 / 0.55)` | `rgb(239 236 229 / 0.45)` | Keyboard focus rings |
| `--ink-inverse` | `#FFFDF8` | `#151412` | Text and icons on `--ink` fills |
| `--ink-muted` | `#5F5B52` | `#A8A295` | Meta text, labels, placeholders (5.7:1+ on paper) |
| `--rule` | `#CFC8B9` | `#3A3731` | Dashed dividers between regions |
| `--rule-slip` | `#B9B2A3` | `#B9B2A3` | Dashed rules inside receipts |
| `--line` | `#D6CFC0` | `#36332D` | Borders on pills, inputs and cards |
| `--line-strong` | `#B9B2A3` | `#4D483F` | Secondary button borders and link underlines |
| `--deadline` | `#B3311B` | `#EE6E57` | Errors, invalid borders, and voice recording cap warning (`#C43820` destructive fill in dark) |

### Printer colors

Each printer gets one color when it is claimed. The owner can change it in printer settings. All eight pass 4.5:1 with white text and differ in lightness as well as hue. Dark mode gently lifts them so dashed offline tiles also stay legible on `#151412`.

| Token | Light | Dark | First assigned to |
| --- | --- | --- | --- |
| `--printer-blue` | `#3451D1` | `#4361E6` | Pip |
| `--printer-amber` | `#B45309` | `#B85C0B` | Biscuit |
| `--printer-green` | `#15803D` | `#16843F` | Lantern |
| `--printer-violet` | `#7E3AC2` | `#8A46CF` | Fig |
| `--printer-teal` | `#0E7490` | `#0E7A96` | |
| `--printer-rose` | `#BE185D` | `#C81E65` | |
| `--printer-olive` | `#4D7C0F` | `#528211` | |
| `--printer-slate` | `#4B5563` | `#5D6978` | |

Rules:

- A printer's color fills its **tile**, which holds its white pixel icon. People inherit the color of their printer for their round avatar. A person with two printers uses their first.
- **Your printer's color is your action color.** The primary button on every screen ("Print", "Create group") uses the signed-in person's printer color. Alex and Morgan on Pip see blue. Jo and Sam on Biscuit see amber. Store it in `--accent` per session.
- Never color text with a printer color. Printer names are always ink or muted ink.
- A group's image defaults to a 2 by 2 mosaic of its first four printers' colors until someone uploads an image.
- Never use green for "online". Status is words, not traffic lights.
- Deadline red marks only time limits, errors and destructive confirmations.

## Typography

Three families, each with exactly one job:

| Family | Job | Weights |
| --- | --- | --- |
| **Figtree** | All screen text: headings, body, buttons, inputs, status | 400, 600 |
| **IBM Plex Mono** | Only text that represents paper (inside receipts and receipt previews), plus commands and tokens a person copies | 400, 600 |
| **Silkscreen** | Only printer names, always lowercase, and the Receipty wordmark | 400 |

Load them with `next/font/google`. Do not load other weights.

### Type roles

These are the only text styles. Do not invent sizes.

| Role | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| `title` | 28 / 34 px, tracking −0.01em | 600 | One per screen: the destination or page name |
| `section` | 18 / 24 px | 600 | Panel and section headings, phone screen titles, the wordmark |
| `body` | 15 / 22 px | 400, 600 for names | Messages, buttons, inputs, navigation |
| `meta` | 13 / 18 px, `--ink-muted` | 400, 600 for a deadline | Timestamps, delivery status, helper text, labels |
| `printer` | Silkscreen 12 / 16 px, tracking 0.02em | 400 | Printer names everywhere, including inside sentences |
| `slip` | Plex Mono 13 / 20 px | 400, 600 for the receipt's first line | Everything inside a receipt |

Rules:

- Sentence case everywhere, on paper too. No all-caps labels or eyebrows. Public landing pages (`/`, `/about`, `/sign-in`) may use larger marketing display headings; inside the app workspace, keep strictly to the 28 px `title` role.
- Body text is never bold except a person's name at the start of a feed line.
- Use 16 px for inputs on narrow screens so iOS does not zoom. Phone screens otherwise use the same scale as desktop.
- A person's name is Figtree 600. A printer's name is Silkscreen. That difference is how people tell a person from a printer.
- Use tabular numbers (`font-variant-numeric: tabular-nums`) in countdowns and timestamps that align.
- Write times as "4:00 PM", with a space and capitals, in the viewer's locale. Do not use 24-hour time unless the locale does.

## Space, shape and layout

**Spacing** uses a 4 px base: 4, 8, 12, 16, 20, 24, 32, 40. Use 8 to 12 within a group, 16 to 28 between items in a feed and 24 to 40 for page padding.

**Radius:**

| Token | Value | Use |
| --- | --- | --- |
| `--radius-tile` | 6 px at 20 px, 8 px at 24 px, 9 px at 28 px | Printer tiles. About a third of the tile size |
| `--radius-card` | 20 px | Dialogs and the camera viewfinder |
| `--radius-pill` | 999 px | Buttons, chips, inputs on phone |
| Receipts | 0 | Receipts have square tops and a torn bottom |

**Layout**

The public pages (home, About, Docs and sign-in) share one header and footer. The header has the app mark and the Receipty wordmark, linking home, with About and Docs on the right, plus Sign in (swapped to Open app when signed in) on About and Docs. Home and sign-in omit the header button because each has its own passkey sign-in button. The footer says Receipty is open source, to host your own or join this one by invitation, and links About, Docs and GitHub. The header already names Receipty, so the homepage's headline says what it is ("Your personal paper agent."), with Sign in with a passkey as its primary ink button and an outline What is Receipty? link beside it. Below the buttons, a muted line explains how newcomers join (a printer's claim receipt, a member invite, or the setup guide). Beside the greeting, or below it on phones, a drawn printer prints example receipts. On phones the joining line sits above the printer, and the printer's area is only as tall as a hanging receipt: a falling receipt drops over the footer and off the page, rather than adding space to scroll. The sign-in page holds the passkey button and says joining is by invitation only, with an invite receipt or link or a new printer's claim receipt.

Below 1024 px, use the single reading column and navigation drawer. Every page header starts with the app mark, a pixel receipt on an ink tile, which links home: the person's printer chat, or Account when they have several printers. A fine rule sets it apart from the page's title. Groups and DMs then show their identity beside the title, and a printer chat goes by its name alone, to leave the name room beside the chat's buttons. Detail pages place the parent link above the heading. Phone composers stay within thumb reach.

At 1024 px and wider, the toggle inside the sidebar switches between names and a narrow icon rail. Group mosaics and people’s avatars stay interactive, with names on hover and keyboard focus. Remember this preference on reload. The sidebar and phone drawer use the same navigation tree. Within a printer, keep Printer settings and Printer console directly under its name, in that order. Manage connections belongs to Printer console. Open Group settings from the group header. Give Group settings and Manage connections a single desktop title and an icon-only parent link on phones. Highlight the current destination. Group and DM history use a keyboard-selectable receipt list beside the paper and its delivery details. Keep the composer below the list. Center the agent transcript and composer in one reading column, with the person's messages on the right. Each print call keeps its receipt preview folded until opened, at every width, so the receipt is a surprise on paper. A Chats button beside New chat opens a sheet of earlier chats, with each chat's first words and when it was last used. An earlier chat reads like the transcript, with Continue in the composer's place. Give the booth a large live stage with its controls beside it. Give the job list, booth stage and settings editor the primary area, with connected agents, controls or preferences in a right-hand column. Use the full workspace for these tools and center single-purpose forms. Give personal and shared lists equal columns.

On the private agent screen, place the pixel token symbol and the numeric monthly limit (5) together in the header. Use the same token symbol for balances and usage. Tapping the amount opens a dialog with usage, remaining balance and the next renewal.

Give each action one visible entry point per screen. Keep at most one primary button per screen (for example, on Printer settings, **Save changes** is primary and **Save quiet hours** is outline). Reserve a secondary line for information that changes a decision, such as which printer will receive a photo. Let whitespace separate sections. Use a fine border for an editable field and the dashed rule on the printed receipt.

On phones, keep the composer at the bottom with room for the safe area. Use 44 px touch targets. On phones and desktops, center the empty agent prompt and its note and lunch suggestions within the conversation pane. Ordinary messages receive conversational replies. Own-printer print requests print immediately as tool calls with a folded preview and delivery state; group drafts wait for explicit approval. When Eve asks a question with choices, show the question as plain text with each choice as a small outline button below it; after an answer, one muted line says which was chosen. Typing a message instead also answers. Scheduling a receipt and saving to memory appear as one-line activity rows, like a web search. The Account page has a Notifications section for this device: one line of explanation, then **Turn on notifications**, or "On for this device" with **Turn off**. Where the browser cannot notify, say why in one meta line, and on an iPhone or iPad that has not added Receipty to the Home Screen, say how. Replies render Markdown. Keep the composer usable throughout. Keep review tools and printer options available at either width.

## Components

### Printer tile

A rounded square filled with the printer color, holding the printer's white 8 by 8 pixel icon drawn with crisp edges. Sizes are 20, 24, 28 and 40 px. Next to a tile, the printer name is in Silkscreen.

- **Held, quiet or offline:** a transparent tile with a 1.5 px dashed border in the printer color, and the icon drawn in the printer color. The words beside it say why: "Napping, prints at 6:00 PM", "Offline since 2:14 PM".
- Each printer's pixel icon is generated or chosen at claim time and also prints on its receipts.

### Receipt

The core component. A `--slip` rectangle with a torn bottom edge made by a CSS mask of 14 px teeth. Inside: Plex Mono 13 / 20, 16 to 18 px padding and 28 px at the bottom to clear the teeth.

- Line 1 is 600 weight and names the receipt ("From Jane", "Photo Booth", "Saturday market"). The sender printer's tile sits on the right.
- Line 2 is the audience or mode ("To Friday Friends", "Roast mode").
- Sections are separated by dashed `--rule-slip` rules.
- Printed group and DM receipts end with a **Scan to reply** QR code on paper (stripped from on-screen feeds so feeds stay uncluttered).
- Feed receipts use up to 290 px on desktop and 280 px on phones.
- On paper, the tile prints as the black pixel icon. Color exists only on screen.
- Checklists use `[ ]` and `[x]` in compact feed previews and drawn square checkboxes on printed paper. Do not use interactive checkbox widgets inside a feed receipt; editable lists on screen use real checkboxes.
- A receipt that has not been sent yet uses `--paper-deep` instead of `--slip`, so it reads as a draft.

### Feed item

Each receipt has one caption with the author, action and time. Put it beneath the receipt on phones and alongside it on wider screens. A short delivery summary expands to show individual printers and timings. Give group events one line.

### Delivery line

One row per printer: tile, printer name in a 64 px column, meta status. Use only these words. The first matching row wins:

| Condition | Copy |
| --- | --- |
| USB accepted every byte | "Printed 12:02 PM" |
| Canceled: keepsake deleted, ownership reset | "Canceled" |
| Queue retention ended | "Expired after 7 days" |
| No check-in for 3 minutes | "Offline, will print when back" |
| Quiet hours | "Napping, prints at 6:00 PM" |
| Anything else, including a receipt the board is fetching | "Waiting to print" |

There is no failed state, because the board never reports a failure, and an expired lease can mean the receipt printed but its acknowledgment was lost. Add "Didn't print the first time" when the firmware reports failures.

"Printed" means USB accepted the bytes. Never say "seen", "read" or "delivered to Jo".

On **Printer console**, append a board's confirmed firmware version to the muted status line with a middle dot (`· v0.6`, or `· v0.7 queued` while a newer signed release is queued for the board). Keep it quiet Figtree metadata without badges, dots, or buttons; omit it on `v0.5` boards that do not report a firmware version.

### Composer

Keep the additions menu, text field and primary send or print action on one line. Let the field grow as the author writes. The primary action has an accessible name that describes the outcome, such as “Print 4 receipts”.

The `+` menu contains media actions, each with a labelled Lucide icon. Group authors use the sliders button to choose recipients (omitted on DM pages, where the recipient is fixed). To-do opens from navigation. Camera and Photo Booth inherit the current destination (Everyone, selected printers, or one person). Always show the short destination summary ("To everyone in Friday Friends", "To Pip") above the group composer and in its skeleton so the target stays clear with zero layout shift.

The mobile print-settings sheet aligns its native selector to the dialog edges and reveals individual printer checkboxes when a sender chooses a subset. Show one focus indicator for keyboard navigation.

In private agent chats, groups and DMs, when the browser supports audio capture, the text field and attachments are both empty, the composer is not uploading or sending, and the printer's monthly allowance has room, the primary action swaps to a microphone button. In groups and DMs with a photo already attached and an empty text field, **Dictate caption** appears in the `+` menu so photo-only receipts still print in one tap. Tapping voice transforms the composer in place with zero height shift: flat vertical waveform bars and a tabular-nums timer (shifting to `--deadline` in the final 15 seconds of the 2-minute cap in agent chats or 90-second cap in groups and DMs), with Cancel (`X`) and Confirm (`Check`) in the composer's action slots. Stopping releases the microphone immediately, spins the Confirm button while transcribing, and drops the text into the focused field to review, edit or send. When a printer's monthly token allowance is exhausted, agent features and voice input pause (agent chat prints typed words directly without attachments, while groups and DMs keep typed text and photo printing), with a one-time top toast (flat `--surface` card, `1px solid var(--line-strong)`, fade-only) noting when tokens renew. Under `prefers-reduced-motion`, the scrolling waveform yields to a static listening label and timer.

### To-do

The list index separates personal and shared lists. Each row shows upcoming tasks and remaining work. Capture multiple tasks by pasting one per line, optionally ending each with a `#tag` (with inline tag autocomplete from existing list tags, and clickable tag suggestions in the edit dialog). Sort tasks locally by Date created, A–Z, or Category; Category groups open tasks under solid-rule `#tag` headers (with Uncategorized last), while Date created and A–Z stay ungrouped with quiet `#tag` metadata under each row. Keep completed tasks flat behind a single disclosure and offer Undo when checking off or deleting a task.

Print the tasks visible under the current sort, tag filter and completion disclosure so paper mirrors the screen: grouped with boxed `#tag` labels when sorted by Category without a single-tag filter, and flat with inline `· #tag` otherwise. The paper QR opens the original live list.

Multi-line capture draws on Todoist’s paste-to-add interaction, and shared completion follows the behaviour of Apple Reminders. [Todoist bulk entry](https://www.todoist.com/help/todoist/features/add-or-manage-multiple-tasks-in-todoist-PcPoskdUp) · [Reminders shared lists](https://support.apple.com/en-ca/guide/iphone/iph2a8f9121e/ios)

### Expandable sections

A native disclosure has a full-width keyboard-focusable row, a trailing chevron and a 44 px minimum target. Align the expanded fields to the summary. A delivery breakdown uses a compact inset so individual printers read as part of the same receipt.

### Printer settings

Show the printer tile beside its editable name. Keep color, icon and voice visible together. A shuffled suggestion stays in the draft until saved. The tile previews the selected color and pixel icon. Quiet hours use daily start and end times in the printer’s local time zone and may span midnight.

### Buttons

| Kind | Look | Use |
| --- | --- | --- |
| Primary | Accent fill, white Figtree 600, pill, 44 px tall | One per screen |
| Secondary | Fine outline, 44 px target | Standalone actions such as Add passkey and Sign out |
| Selected | `--ink` fill, `--slip` text | Selected chip or navigation item |
| Destructive | Deadline-red fill, white text | Only inside a confirmation dialog |
| Icon | 44 px target, visible focus, `aria-label` | Header and composer |

A button whose work is under way keeps its label, is disabled, and shows a spinner to the left of the label, in place of any leading icon.

### Navigation item

15 px Figtree, 12 px radius, 7 by 10 px padding, `--paper-deep` on hover, ink fill when current (`aria-current="page"`). Printer items use the tile and Silkscreen name. Group items use the mosaic or image. People use round avatars.

### Dialogs and confirmations

A `--slip` card with a 20 px radius on a `rgba(28,27,24,0.4)` scrim. Use dialogs for focused composer settings, receipt previews and confirmations. Name the consequence in the title: "Remove fig from Friday Friends?" Then name who loses access: "Riley will lose group access through fig." The destructive button repeats the verb: "Remove fig".

### Print countdown

Use the 5-second countdown only for Photo Booth right after its three poses finish (where printing starts automatically after the pose timer). Own-printer prints from Eve, and explicit Print clicks (To-do, Notes, Camera review, Messages, or printing a stopped Photo Booth strip), print immediately without a countdown. Group drafts from Eve wait on an explicit Send confirmation.

- Show the receipt preview, the audience as printer tiles, and a meta line naming what will print and where ("6 receipts · 3 strips at biscuit").
- A countdown bar in the accent color, 5 seconds by default, with the label "Printing in 5". Use tabular numbers.
- Touching any choice, such as the audience, mode or party printer, pauses the countdown and changes the label to "Paused". The primary button becomes "Print now".
- There are two exits: "Print now" (primary) and "Stop" (secondary). Stop keeps the capture so nothing is lost.
- When the countdown ends, the flow returns to the feed and the new receipt appears there with its delivery lines.
- With `prefers-reduced-motion`, the bar does not animate. The number still counts down.

### Camera

- The camera fills the screen's height: a 3:4 portrait viewfinder with the card radius, then the shutter bar under it.
- The bar holds a round 72 px shutter in the middle, the switch to the other camera on its left (only when there are two), and for a group, the sliders button for recipients on its right. A meta line under it names where the photo goes.
- The viewfinder shows exactly the crop that is saved, printed and shown in the feed. Only the front camera's live picture is mirrored.
- Each receipt from the camera prints a code under the photo. It opens the receipt's page, where the full-size photo shows with **Download full size** for 30 days.

### Photo Booth

Keep the shared back link and menu around the booth. Inside, use the app's own tokens, type roles and controls, with no decoration of its own:

- Compliment / Roast and Silly / Nice are pill-shaped pairs just above the viewfinder. The chosen option fills with the printer color.
- The choices, the viewfinder and the camera's bar stay together as one group, centred in the space under the header. Spare height goes above and below the group, never between its parts.
- The viewfinder is a square with the card radius on the page background.
- Under it sits the camera's bar: the switch to the other camera, the camera's round shutter at thumb height, and the same Print options button and dialog as the camera.
- Mirror only the front-facing preview. One press counts down three poses, with a shorter countdown after the first. The count is white on an ink disc. Respect reduced motion when flashing the shutter.

Show the three photographs together during the print countdown. Reveal captions on the delivered strip and its color keepsake. Use the same square crop for the preview, silent clips, paper and download. The print settings and party copies follow the destination the photographer opened.

## Voice and copy

- Address people by name and printers by their printer name. "Pip printed it", not "Your device received the job".
- Say what will happen on paper and when: "Prints at 6:00 PM", "Napping, prints at 6:00 PM".
- Quiet hours are "napping" in status lines and "Quiet hours" in settings.
- Scanning a printed receipt's QR code routes directly to the DM thread or the group composer pre-targeted to the sender's printer.
- Errors give the cause, then the fix: "This receipt is for Morgan." "You are no longer in this group."
- No exclamation marks in interface text, except the welcome receipt, which the product scope specifies.
- Do not use em dashes in interface copy. Use a full stop or the middle dot `·` to separate meta fields.
- Show times in the viewer's own locale and time zone. A feed time is the time within 12 hours, then the weekday, then the date after a week. A keepsake guest deadline 12 hours or more away adds the weekday, or the date after 6 days.

## Loading

Never show a loading message. Show the frame, fixed page titles ("Printer settings"), section headings, fixed copy and static controls at once. The navigation, back links, titles that are names and every data region stream in behind their own boundaries, because they need the session or the address.

Static buttons, icon buttons and empty-by-default composers render immediately as real disabled controls (for example, a disabled **New chat** button or **Save changes** button) rather than blank blocks. Reserve plain `--paper-deep` placeholders strictly for unknown dynamic data — names, counts, saved input values, identities and receipts. Never make placeholders receipt-shaped, so nothing looks like a draft, and never shimmer, pulse or fade them.

Each page's skeleton mirrors that page box for box: the same sections, headings, fields and button rows, at the same sizes and positions, so nothing moves when the data arrives. A skeleton that cannot know a count, such as the number of receipts, shows a typical one.

## Motion

Default to stillness. Allowed motion:

- A new receipt slides down 8 px and fades in over 200 ms when it joins the feed, the way paper leaves a printer.
- A delivery state changes by cross-fading its text over 150 ms.
- Photo Booth may use its own capture motion, because the product scope specifies it.
- A pending button's spinner turns until its work finishes.
- While recording voice input, flat ink waveform bars scroll in response to live microphone levels; under `prefers-reduced-motion`, they stop and show a static listening label beside the elapsed timer.
- The signed-out homepage's printer loops four example receipts, seven seconds each: a receipt feeds out of the slot in steps, sways a little while it hangs to be read, tears off with a small tug and falls out of view. With reduced motion, one receipt hangs still.

Apart from that spinner, the homepage's printer, and Eve's subtle thinking indicator while a chat turn is active, nothing pulses, bounces, loops or uses parallax. Respect `prefers-reduced-motion` by removing movement and keeping only the fades. The spinner still turns, slowly, because it is the only sign that the work goes on.

## Accessibility

- Contrast is WCAG AA at minimum. Every token pair above has been checked. Do not put muted ink on `--paper-deep` below 13 px.
- Color is never the only signal. Every printer tile sits next to its name, and every status has words.
- Use semantic HTML: `nav`, `main`, `aside`, `header`, one `h1` per screen, real `button` and `a` elements, and a `label` on every input. Icon-only buttons need an `aria-label`.
- Pixel icons are `aria-hidden`, because the printer name beside them carries the meaning.
- Focus rings are a 2 px `--ring` outline offset by 1 px (inset on scroll regions and inputs), visible on paper and receipt surfaces in both light and dark modes.

## Implementation with Next.js, Tailwind, shadcn/ui and AI Elements

- Define the tokens as CSS variables in `app/globals.css` and map them in Tailwind's theme: `bg-paper`, `bg-surface`, `bg-slip`, `text-ink`, `text-ink-muted`, `border-line`, and `bg-printer-blue` through `bg-printer-slate`.
- Map shadcn/ui's variables onto ours: `--background` is `--paper`, `--card`, `--popover` and `--color-sidebar` are `--surface`, `--muted` and `--secondary` are `--paper-deep`, `--foreground` is `--ink`, `--muted-foreground` is `--ink-muted`, `--border` and `--input` are `--line`, `--primary` is `--accent`, `--destructive` is `--deadline`, `--ring` is `--ring`, and `--radius` is 20 px. Remove shadcn's default shadows.
- Add the type roles as Tailwind utilities (`text-title`, `text-section`, `text-body`, `text-meta`, `font-printer`, `font-slip`). Do not use raw `text-sm` or `text-lg` in product code.
- Controls come from shadcn/ui. The Eve thread uses shadcn AI Elements, which reads the same variables. [UI SDK](https://ui-sdk.dev) can replace individual controls later where its Agent Bridge is needed. Each control comes from exactly one library.
- Build the Receipty components (`PrinterTile`, `PrinterName`, `Slip`, `FeedItem`, `DeliveryLine`, `Composer`) on those primitives. Keep them in `components/household/`.
- `Slip` should render from the same document JSON the print API accepts, so the on-screen preview and the paper match.
- Keep the theme toggle quiet and out of page headers: in the footer on signed-out pages, and in the bottom navigation footer (`.nav-footer`) of the desktop sidebar and mobile drawer in the app.

## Don't

- Use a fourth font, all caps, bold body text or sizes outside the type roles.
- Color text, headings or backgrounds with printer colors.
- Make something look like a receipt when it will not print, or show a printable item without a receipt preview.
- Add shadows, gradients, glass, emoji, illustrations, stock photos or decorative icons.
- Use green dots or traffic-light status.
- Show reply buttons in the hub, history or Eve.
- Claim that someone saw a receipt.
