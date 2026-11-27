# Printswarm design language: Paper Route

This is the source of truth for how the Printswarm web app looks, reads and behaves. It covers the full-mode conversation app, the QR reply screens and the printer console. Paper output follows its own rules in the [slip section](#slips-on-screen-and-on-paper).

The approved reference is the **07 Paper Route** row on the [design canvas](https://claude.ai/artifact/Srw7hEBXUXA8ZhmuDHvEVq). The app screens built from this document live on the canvas's **App** page.

## The idea in one paragraph

Printswarm is a paper route: slips delivered from house to house. The screen is flat, warm paper. Anything that will print looks like a torn thermal slip. Every printer is a small character with its own colour and pixel icon, and that colour is how people recognise a destination at a glance. Everything else stays quiet: one sans-serif, a short type scale, no decoration. The design is inspired by Vercel's restraint, with warmth added on purpose.

## Principles

1. **Paper is the hero.** The screen frames the slip. If something will print, show it as a slip. If it will not print, do not make it look like paper.
2. **Colour means a printer.** Printer colours are the only bright colours on screen. The single exception is deadline red. Never use a printer colour for decoration, a heading or a general accent.
3. **One font per job.** Figtree for the screen, IBM Plex Mono for paper, Silkscreen for printer names. No other fonts and no exceptions.
4. **Say what the paper will do.** Status copy says what happens next in plain words: "Prints at 6:00 PM", "Held for quiet hours". Never claim more than the hardware knows.
5. **Friendly, not cute.** Warm wording and rounded controls, but no emoji, mascots, illustrations, gradients or confetti.
6. **Flat.** No shadows, glows, glass or gradients. Separate things with spacing first, then a dashed rule, then a solid rule.
7. **Print by default.** Every flow should end in paper without extra taps. Choose a sensible default, show it, and start a short countdown. The person can step in to change something or stop, but never has to. Prefer a countdown over a confirmation, and a confirmation over a form. Ask for an explicit approval only where the product scope requires one.

## Colour

All colours are CSS custom properties. Tailwind and shadcn/ui read them; components never use raw hex.

### Surfaces and ink

| Token | Hex | Use |
| --- | --- | --- |
| `--paper` | `#F1EDE4` | Page background |
| `--paper-deep` | `#E7E2D7` | Side panels, hover fills, the preview rail |
| `--slip` | `#FFFDF8` | Slips, the composer, form cards, dialogs |
| `--ink` | `#1C1B18` | Body text, primary borders, selected navigation, Everyone chip |
| `--ink-muted` | `#5F5B52` | Meta text, labels, placeholders (5.7:1 on paper) |
| `--rule` | `#CFC8B9` | Dashed dividers between regions |
| `--rule-slip` | `#B9B2A3` | Dashed rules inside slips |
| `--line` | `#D6CFC0` | Borders on pills, inputs and secondary buttons |
| `--deadline` | `#B3311B` | Reply deadlines and countdowns, errors and destructive actions |

### Printer colours

Each printer gets one colour when it is claimed. The owner can change it in printer settings. All eight pass 4.5:1 with white text and differ in lightness as well as hue.

| Token | Hex | First assigned to |
| --- | --- | --- |
| `--printer-blue` | `#3451D1` | Pip |
| `--printer-amber` | `#B45309` | Biscuit |
| `--printer-green` | `#15803D` | Lantern |
| `--printer-violet` | `#7E3AC2` | Fig |
| `--printer-teal` | `#0E7490` | |
| `--printer-rose` | `#BE185D` | |
| `--printer-olive` | `#4D7C0F` | |
| `--printer-slate` | `#4B5563` | |

Rules:

- A printer's colour fills its **tile**, which holds its white pixel icon. People inherit the colour of their printer for their round avatar. A person with two printers uses their first.
- **Your printer's colour is your action colour.** The primary button on every screen ("Print", "Send reply", "Approve") uses the signed-in person's printer colour. Alex and Morgan on Pip see blue. Jo and Sam on Biscuit see amber. Store it in `--accent` per session.
- Never colour text with a printer colour. Printer names are always ink or muted ink.
- A group's image defaults to a 2 by 2 mosaic of its first four printers' colours until someone uploads an image.
- Never use green for "online". Status is words, not traffic lights.
- Deadline red marks only time limits, errors and destructive confirmations.

## Typography

Three families, each with exactly one job:

| Family | Job | Weights |
| --- | --- | --- |
| **Figtree** | All screen text: headings, body, buttons, inputs, status | 400, 600 |
| **IBM Plex Mono** | Only text that represents paper (inside slips and slip previews), plus commands and tokens a person copies | 400, 600 |
| **Silkscreen** | Only printer names, always lowercase | 400 |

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
| `slip` | Plex Mono 13 / 20 px | 400, 600 for the slip's first line | Everything inside a slip |

Rules:

- Sentence case everywhere, on paper too. No all-caps labels or eyebrows.
- Body text is never bold except a person's name at the start of a feed line.
- Use 15 px for inputs so iOS does not zoom. Phone screens use the same scale as desktop.
- A person's name is Figtree 600. A printer's name is Silkscreen. That difference is how people tell a person from a printer.
- Use tabular numbers (`font-variant-numeric: tabular-nums`) in countdowns and timestamps that align.
- Write times as "4:00 PM", with a space and capitals, in the viewer's locale. Do not use 24-hour time unless the locale does.

## Space, shape and layout

**Spacing** uses a 4 px base: 4, 8, 12, 16, 20, 24, 32, 40. Use 8 to 12 within a group, 16 to 28 between items in a feed and 24 to 40 for page padding.

**Radius:**

| Token | Value | Use |
| --- | --- | --- |
| `--radius-tile` | 6 px at 20 px, 8 px at 24 px, 9 px at 28 px | Printer tiles. About a third of the tile size |
| `--radius-card` | 20 px | Composer, form cards, dialogs |
| `--radius-pill` | 999 px | Buttons, chips, inputs on phone |
| Slips | 0 | Slips have square tops and a torn bottom |

**Borders:** 1 px. Solid `--ink` for the composer, a page header's bottom edge and the selected state. Solid `--line` for pills and inputs. Dashed `--rule` to separate regions such as the sidebar edge or a composer's recipient row. No shadows anywhere.

**Desktop layout** (1280 px and wider):

- Left navigation, 256 px: wordmark, **Your printer**, **Groups**, **People**, then **Connect my agent** and the account at the bottom. A dashed rule on its right edge.
- Main column, flexible, content up to 760 px wide: page header, feed, composer pinned at the bottom.
- Right rail, 300 to 340 px, on `--paper-deep`: the live slip preview while composing, or the details for the selected item. It hides below 1180 px.

**Phone layout** (390 px reference):

- One column. The header has back, the destination's tile or mosaic, a `section` title and one meta line.
- The composer is pinned to the bottom: recipient chip, a pill text field, a round Print button in the accent colour, and a row of 44 px app buttons.
- Touch targets are at least 44 px.

## Components

### Printer tile

A rounded square filled with the printer colour, holding the printer's white 8 by 8 pixel icon drawn with crisp edges. Sizes are 20, 24, 28 and 40 px. Next to a tile, the printer name is in Silkscreen.

- **Held, quiet or offline:** a transparent tile with a 1.5 px dashed border in the printer colour, and the icon drawn in the printer colour. The words beside it say why: "Napping, prints at 6:00 PM", "Offline since 2:14 PM".
- Each printer's pixel icon is generated or chosen at claim time and also prints on its slips.

### Slip

The core component. A `--slip` rectangle with a torn bottom edge made by a CSS mask of 14 px teeth. Inside: Plex Mono 13 / 20, 16 to 18 px padding and 28 px at the bottom to clear the teeth.

- Line 1 is 600 weight and names the slip ("From Jane", "Photo Booth", "Saturday market"). The sender printer's tile sits on the right.
- Line 2 is the audience or mode ("To Friday Friends", "Roast mode").
- Sections are separated by dashed `--rule-slip` rules.
- A reply deadline is the last line, in deadline red, 600 weight: "Replies until 4:00 PM". A QR follows when the slip accepts replies.
- Feed slips are 200 px wide on desktop and 250 to 270 px on phone. The preview rail renders 58 mm paper at 240 px.
- On paper, the tile prints as the black pixel icon. Colour exists only on screen.
- Checklists use `[ ]` and `[x]` inside slips. Do not use checkbox widgets on a slip. Editable lists on screen use real checkboxes.
- A slip that has not been approved or sent yet, such as an Eve approval preview, uses `--paper-deep` instead of `--slip`, so it reads as a draft.

### Feed item

A slip on the left with up to three lines on the right: who and what ("**Jane** asked the group"), a meta line (time, deadline, reply count), and the per-printer delivery list when it matters. Group events such as joins are one centred meta line with no slip.

### Delivery line

One row per printer: tile, printer name in a 64 px column, meta status. Use only these verbs:

| State | Copy | Meaning |
| --- | --- | --- |
| Queued | "Waiting to print" | Submitted, not yet fetched |
| Held | "Napping, prints at 6:00 PM" | Quiet hours are active |
| Offline | "Offline, will print when back" | No recent check-in |
| Printed | "Printed 12:02 PM" | USB accepted every byte |
| Failed | "Didn't print the first time" | The board reported failure and the job will retry. Name a cause only when the board actually reports one |
| Expired | "Expired after 7 days" | Queue retention ended |

"Printed" means USB accepted the bytes. Never say "seen", "read" or "delivered to Jo".

### Composer

A `--slip` card, 20 px radius, 1 px ink border.

1. A recipient row: "To", then an **Everyone** chip (ink fill when selected), then one pill per printer with its tile and name. Selected pills have `aria-pressed="true"`. A person can be chosen from the People list.
2. A text field in Figtree body. It is not monospace, because only the preview is paper.
3. A tool row: Photo Booth, Camera, To-do, Ask for replies, then the primary button. The button states the outcome: "Print 4 slips", "Print at pip".

### Buttons

| Kind | Look | Use |
| --- | --- | --- |
| Primary | Accent fill, white Figtree 600, pill, 44 px tall | One per screen |
| Secondary | Transparent, `--line` border, pill, 36 px | Tools, Print invite |
| Selected | `--ink` fill, `--slip` text | Selected chip or navigation item |
| Destructive | Deadline-red fill, white text | Only inside a confirmation dialog |
| Icon | 44 px, 14 px radius, `--line` border, `aria-label` | Phone app row |

### Navigation item

15 px Figtree, 12 px radius, 7 by 10 px padding, `--paper-deep` on hover, ink fill when current (`aria-current="page"`). Printer items use the tile and Silkscreen name. Group items use the mosaic or image. People use round avatars.

### Dialogs and confirmations

A `--slip` card with a 20 px radius on a `rgba(28,27,24,0.4)` scrim. Use dialogs only where the product scope requires confirmation, such as removing a printer from a group. Name the consequence in the title: "Remove fig from Friday Friends?" Then name who loses access: "Riley will lose group access through fig." The destructive button repeats the verb: "Remove fig".

### Print countdown

This is the default ending for any flow that produces something to print: Photo Booth, Camera, Eve's own-printer prints and composer sends with a known audience.

- Show the slip preview, the audience as printer tiles, and a meta line naming what will print and where ("6 slips · 3 strips at biscuit").
- A countdown bar in the accent colour, 5 seconds by default, with the label "Printing in 5". Use tabular numbers.
- Touching any choice, such as the audience, mode or party printer, pauses the countdown and changes the label to "Paused". The primary button becomes "Print now".
- There are two exits: "Print now" (primary) and "Stop" (secondary). Stop keeps the capture so nothing is lost.
- When the countdown ends, the flow returns to the feed and the new slip appears there with its delivery lines.
- With `prefers-reduced-motion`, the bar does not animate. The number still counts down.

### Approval card

Used for Eve's social sends. It shows only the proposed slip and the destinations, never the chat that produced it. It has two buttons, "Print to 4 printers" (primary) and "Don't send", plus a meta line with the approval deadline.

## Voice and copy

- Address people by name and printers by their printer name. "Pip printed it", not "Your device received the job".
- Say what will happen on paper and when: "Prints at 6:00 PM", "Prints everyone's answers at 4:00 PM".
- Quiet hours are "napping" in status lines and "Quiet hours" in settings.
- Replies happen on paper. The hub never shows a reply button. It says "People reply from the paper slip."
- Errors give the cause, then the fix: "This slip's replies closed at 4:00 PM." "This message is for Morgan. Only Morgan can reply."
- No exclamation marks in interface text, except the welcome slip, which the product scope specifies.
- Do not use em dashes in interface copy. Use a full stop or the middle dot `·` to separate meta fields.

## Motion

Default to stillness. Allowed motion:

- A new slip slides down 8 px and fades in over 200 ms when it joins the feed, the way paper leaves a printer.
- A delivery state changes by cross-fading its text over 150 ms.
- Photo Booth may use its own capture motion, because the product scope specifies it.

Nothing pulses, bounces, loops or uses parallax. Respect `prefers-reduced-motion` by removing movement and keeping only the fades.

## Accessibility

- Contrast is WCAG AA at minimum. Every token pair above has been checked. Do not put muted ink on `--paper-deep` below 13 px.
- Colour is never the only signal. Every printer tile sits next to its name, and every status has words.
- Use semantic HTML: `nav`, `main`, `aside`, `header`, one `h1` per screen, real `button` and `a` elements, and a `label` on every input. Icon-only buttons need an `aria-label`.
- Pixel icons are `aria-hidden`, because the printer name beside them carries the meaning.
- Focus rings are a 2 px `--ink` outline offset by 2 px, visible on paper and slip surfaces.

## Implementation with Next.js, Tailwind, shadcn/ui and AI Elements

- Define the tokens as CSS variables in `app/globals.css` and map them in Tailwind's theme: `bg-paper`, `bg-slip`, `text-ink`, `text-ink-muted`, `border-line`, and `bg-printer-blue` through `bg-printer-slate`.
- Map shadcn/ui's variables onto ours: `--background` is `--paper`, `--card` and `--popover` are `--slip`, `--foreground` is `--ink`, `--muted-foreground` is `--ink-muted`, `--border` and `--input` are `--line`, `--primary` is `--accent`, `--destructive` is `--deadline`, and `--radius` is 20 px. Remove shadcn's default shadows.
- Add the type roles as Tailwind utilities (`text-title`, `text-section`, `text-body`, `text-meta`, `font-printer`, `font-slip`). Do not use raw `text-sm` or `text-lg` in product code.
- Controls come from shadcn/ui. The Eve thread uses shadcn AI Elements, which reads the same variables. [UI SDK](https://ui-sdk.dev) can replace individual controls later where its Agent Bridge is needed. Each control comes from exactly one library.
- Build the Printswarm components (`PrinterTile`, `PrinterName`, `Slip`, `FeedItem`, `DeliveryLine`, `Composer`, `ApprovalCard`) on those primitives. Keep them in `components/printswarm/`.
- `Slip` should render from the same document JSON the print API accepts, so the on-screen preview and the paper match.
- Light theme only for the gift release. Do not add a theme switcher.

## Don't

- Use a fourth font, all caps, bold body text or sizes outside the type roles.
- Colour text, headings or backgrounds with printer colours.
- Make something look like a slip when it will not print, or show a printable item without a slip preview.
- Add shadows, gradients, glass, emoji, illustrations, stock photos or decorative icons.
- Use green dots or traffic-light status.
- Show reply buttons in the hub, history or Eve.
- Claim that someone saw a slip.
