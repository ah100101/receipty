# Receipty product scope

The first gift release uses the full, English-language, mobile-first conversation UI with a desktop widescreen layout. Members can take a photo, keep a list, talk to their agent and send something to a friend's receipt printer. Start with about ten printers, support growth beyond ten, and design for overlapping groups such as ten, three and two people. One printer with no group remains a complete experience. Both deployment modes also support people who connect their own agent and use only the print service. See the [approved architecture](architecture.md) for the self-hosted service and the full app.

## Jo opens the box

The first gift build includes Photo Booth, Camera, To-do, Messages and Eve. The goal is a quick, self-guided setup. Acceptance follows what Jo can do end to end. The interview's timing estimates are illustrative and carry no stopwatch or timing-test requirement.

| Step | What Jo experiences |
| --- | --- |
| Power on | A well-designed welcome slip explains the gift and how to set it up. The first QR works offline. |
| Join the printer | Jo connects to Wi-Fi, creates or uses her passkey and joins the printer. Introduce its name and individual icon. Offer an optional character prompt to influence how the built-in Eve speaks. Skipping customization should still produce a working printer with a persona. Each person's chats and private memory remain separate. A second, shared memory holds facts for everyone at the printer, such as bin days, and starts empty when the printer changes hands. |
| Create or join a group | After joining a printer, Jo can create a named group with an image or scan an existing printed invitation and accept it. If she scans the group slip first, guide her to join a printer, then use the same normal scan-and-accept flow. |
| Send the first message | The full app opens to a private conversation with the named printer. People and groups open print feeds. Jo selects a destination and sends a slip or opens Photo Booth from the composer. Someone bringing their own agent can go straight to **Connect my agent** after the claim. |

The open-source release follows feedback from the first recipients. Its README must explain printer and group memberships, isolation between operators, and how to deploy an independent instance on Vercel with minimal configuration. Document each required setting and walk an operator from supported hardware through a one-command prebuilt flash targeting their service with their grant. A fresh checkout must not confer access to the gift fleet.

## What we can build on

The Freenove can print Wi-Fi instructions offline, recover from a wrong password, and forget its network after a five-second BOOT hold. The hosted bench firmware can prove its device identity, fetch a queued receipt, stream it over USB, and acknowledge delivery. The Rongta accepted bytes with its lid open or paper out and finished the receipt later. The API can report that USB accepted the bytes. It cannot tell a sender that a friend saw a slip, or exactly when paper emerged. Local development has virtual printers that exercise the same delivery API. The checked-in prebuilt installer still ships the local-only profile. Passkey accounts and first claims use the live service. Groups, social sends and a public submission API are product work ahead. [Hardware evidence](bench.md) · [Device protocol](hosted-access.md) · [Virtual printers](virtual-printers.md)

Two prior projects give us concrete design references:

| Reference | Behavior worth preserving or discussing |
| --- | --- |
| `receipt-photo-booth`, “Out of Character” | The experience people enjoyed includes the crafted camera UI, Roast/Compliment, invented names drawn from the photo, an addressed strip per visible person and a QR for color photos with motion around each exposure. Preserve the original three-shot, paper-first reveal as the reference. A failed video capture still leaves a real photo. |
| `receipt-api` | REST and MCP expose the same document, preview, submission, and job-status semantics. A retry with the same key returns the original job and image. Reusing the key with a different document is a conflict. Its premium receipt studies and the booth's composed bitmap are useful visual fixtures. Its LAN trust assumptions and direct TCP printer connection belong to the spike. |

## Unboxing, ownership and starting over

Proposed onboarding uses two different pieces of paper. The first works in a house with no internet connection. The second proves that someone has access to this particular printer and takes them to the hosted app.

```mermaid
sequenceDiagram
    participant I as Authorized installer
    participant B as ESP32 and printer
    participant S as Receipty service
    participant P as Recipient's phone
    I->>B: Provision for this service using a one-time device grant
    B->>S: Enroll the board's public key with proof of possession
    Note over I,S: Proposed gift process enrolls before boxing and clears installer Wi-Fi
    B-->>P: On first home boot, print Wi-Fi setup QR offline
    P->>B: Join setup hotspot and enter home Wi-Fi on branded local page
    B->>S: Join home Wi-Fi and authenticate as the enrolled device
    S-->>B: Supply a short-lived, single-use ownership claim
    B-->>P: Print the claim QR and instructions to return to the internet
    P->>S: Open claim, confirm, and create a passkey or sign in
    S-->>P: Confirm claim and introduce the printer persona
```

The gift preparation step matters. Today's operator grant lasts ten minutes. A sealed gift could sit for a month. **Proposed acceptance test:** enroll at the workbench, remove the installer Wi-Fi while retaining device identity, box it, and successfully claim it after the original grant has expired. The branded local page must load its assets offline. Returning from the setup hotspot to the hosted app, recovering an expired slip, and signing into an existing account must all work on a real phone. A QR preview or GET alone must never consume a claim. The first person chooses whether to join or create a group after setup. [Existing access design](hosted-access.md)

| What the person means by “reset” | Proposed behavior |
| --- | --- |
| “My router or Wi-Fi password changed” | Hold BOOT for five seconds. Print setup instructions. Keep the board identity, ownership, group permissions, and account. Rejoin Wi-Fi and continue with eligible jobs. This physical gesture already exists. |
| “I'm giving this to someone else” | Anyone at the running board can hold BOOT for 30 seconds and release it. The board authenticates the release. Retire its former user associations, group memberships, printer claim/member credentials for that ownership period and pending deliveries. The new person sets up Wi-Fi and claims the enrolled board into a fresh printer history. Ordinary group invite slips keep their printed lifetime. |
| “I bought it used and cannot reach the owner” | Use the same 30-second physical reset and ordinary claim flow. The previous owner and operator do not participate. The new holder gains control of this printer and starts with their own account. |
| “I lost my phone” | A synced copy or a separately stored passkey signs the person back in to their original account. If every credential is lost, another current member can invite a new account to the printer and its retained shared history. A sole member can use the planned 30-second ownership reset to reclaim the hardware into a fresh printer history. Private chats and personal to-dos remain tied to the original account. The public profile uses a chosen display name and supports avatar uploads. |

The firmware measures the hold on release: five seconds changes Wi-Fi, and thirty starts over. Both restart into Wi-Fi setup. Test short, five-second and thirty-second releases while powered on. Each release must trigger exactly one action. Exercise a transfer while the printer is offline, with a job leased, and after USB has accepted bytes while the lid is open. For an offline reset, the board must remember the pending release across restarts, print Wi-Fi setup instructions, and finish the release on the new network before it can fetch work or offer a new claim. A job already buffered inside the Rongta can still emerge. The handoff instructions must tell the person at the printer how to finish or clear that output. A Wi-Fi reset, a device re-enrollment after a full erase, and transfer of ownership must be independently testable.

## People, printers and groups

Each person has their own account. A printer has a name, an icon, and a set of people associated with it. **The printer joins the group.** Everyone associated with that printer participates in its groups. For example, adding Jo and Sam's kitchen printer to Friday Friends gives both of them Friday Friends access. Removing the printer ends access through it for both. A person associated with another printer in that group can still participate through that printer. This also works for people who live apart. A person's association is sufficient evidence of access.

A group has its own name, image and member printers. Any member can rename it or change its image. Printer personas identify destinations on screen and paper. Each person authors replies under their own name and can leave a printer voluntarily. A person sharing a printer cannot eject another user from that printer. Removing a whole printer from a group is a separate action.

**Leaving or removing a printer.** Any current member of Friday Friends can invite or remove any printer in Friday Friends, including the founding printer. Every member has the same group permissions. Before removal, show a confirmation such as **“Remove Pip from Friday Friends? Alex and Morgan will lose group access through Pip.”** The action removes Pip’s membership in Friday Friends. Alex and Morgan retain their accounts, their printer and their other groups. Friday Friends continues when its creator leaves. There is no manager role to transfer.

Any person associated with a group printer can choose **Print invite**, set its lifetime (default **60 days**) and print a reusable QR. Any associated person can add their printer while the invite is valid. Show who joins and which printer is joining. Repeated acceptance creates one membership. The expiry set at issue is the only invite control. Tearing up the paper ends its physical circulation, while a photograph remains usable until expiry. A removed printer can rejoin with any still-valid group slip, including the one it originally used.

**When a printer joins.** If Pip joins Friday Friends, queue one **“Pip joined Friday Friends”** slip for each printer already in Friday Friends. Queue one **“Welcome to Friday Friends, Pip!”** slip for Pip. Use the group's membership at the time of the join. The receipts follow each destination's quiet hours and normal offline delivery. Trigger them when a membership is created so a repeat scan or retried acceptance queues no extra slips.

**Group messages.** Sending to everyone creates one delivery per selected group printer. People sharing a destination see the same group conversation and can each reply with their own account. A sender can also choose a subset of printers or address someone in the group by name.

**Personally addressed slips.** Jane selects Morgan in Messages. When Morgan shares a printer with Alex, their kitchen gets one slip marked **For Morgan · From Jane**. When Morgan is associated with two printers in the addressed group, send one copy to each distinct eligible printer. Both QRs refer to the same underlying message and Morgan gets one reply total. Alex may see the paper, but scanning its QR shows **“This message is for Morgan. Only Morgan can reply.”** Keep the named-recipient rule for personal message access and downloads.

Jo and Sam can scan one group-addressed kitchen slip and each reply with their own account. The service records the signed-in author and atomically accepts at most one reply per person per message, even across two phones, multiple slips or simultaneous requests. On repeat submission show **“You've already replied to this print.”** On expired messages show the deadline.

Photo Booth and Camera inherit the destination open in the composer. In a group they default to **Everyone** in that group, including the sender's printer when it belongs. Show the audience before sending. People can address individuals or a subset of group printers. To-do is personal or printer-shared.

Quiet hours use a daily start and end in printer-local time. Overnight ranges end the following day. Quiet hours hold jobs until the printer is available, subject to the existing seven-day queue expiry. The slip can arrive after its reply deadline. Expose online/offline, last check-in and quiet-until status. Give senders per-printer confirmation of submission and, when available, delivery or failure. USB acceptance is the strongest hardware confirmation. Quiet hours are the incoming-paper control. Omit sender muting and routine confirmation dialogs.

**Shared history.** Current members can browse retained history belonging to their printer and group, including items from before they joined. Membership authorizes shared history without a join-date filter. A new user does not inherit private Eve chats, personal to-dos, personal-message reply rights, or personal media downloads. A historical record is not an entry point for replying. Separate successive ownership periods when a printer is physically reset.

## Conversations, composer actions and paper

| App | Experience to scope |
| --- | --- |
| Photo Booth | In the first build the photographer can optionally select **We’re at this printer** from the destinations chosen for the booth session. By default, each selected printer gets one keepsake. The designated party printer gets one personalized strip per person in the photo, and each other selected printer gets one keepsake. With three people and four printers, three strips at the party plus one at each other printer yields six slips total. Without a party selection, the same shot yields four slips. A phone’s usual printer association alone never selects the party location. If motion or captions fail, print the available photos cleanly. Put the diagnostic on the digital keepsake only. |
| Camera | Offer retake/review and keep accepted shots even when never printed. Discard retakes. Capture short silent motion when supported and fall back to stills. Default audience is Everyone. |
| To-do | Persist named lists, tags and tasks. Personal lists belong to the signed-in person. Shared lists belong to the printer and its current users. A person's name can be a tag without granting access. Eve can add, complete, filter and print tasks on request using the same server-derived identity and list permissions as the web UI. A QR for a live list observes those permissions. |
| Messages | Send text and/or photos. The paper QR opens the only reply screen. No reply action appears in the ordinary hub, history or agent. A recipient can use a previously received slip during quiet hours until the original deadline. A later send waits for paper delivery. |
| Eve | Web research, news, summaries, recipes with source QR, image prints, authorized job history and filtered to-dos. The printer lends its name, icon and optional voice to the agent. Each user has private, expiring conversations. Own-printer requests print directly. Social sends wait for a human approval as described below. |

**Four-hour message example.** At noon Alex sends a question with a four-hour window. Store one closing instant and freeze each slip's local date, time and zone at queue time. If a printer is quiet until 6 PM, the slip prints at 6 with the original **Replies until 4 PM** deadline. An authorized QR holder can send one final text and/or image reply before the deadline. Disclose that the sender may share it later. With responses, close the window once and print the original and its attributed replies at the sender's printer. With zero replies, send no digest. The sender can explicitly share the digest from its QR. Use a durable wake-up at the deadline. [Vercel Workflows](https://vercel.com/docs/workflows)

**Digital keepsakes.** A booth QR gives its holder access to one downloadable keepsake for 48 hours from capture. After that, check the signed-in viewer's access. Late paper keeps the original deadline. Personal messages require sign-in from the start. Creators can delete media early. At 30 days expire the media, including clips, originals and derivatives. Profile and group photos are the exception: each is kept until it is replaced, and the replaced file is deleted then. The app must enforce these deadlines on every read. QR handles and secrets stay out of logs and referrers. A guest download grants no reply or print permission. Apply native Blob TTL on writes and make a user's early-delete action cover derived copies. [Private Blob storage](https://vercel.com/docs/vercel-blob/private-storage) · [Automatic Blob deletion](https://vercel.com/changelog/vercel-blob-now-supports-ttls-for-automatic-deletion)

## Authentication and the print API

| Caller | Proposed authority |
| --- | --- |
| Person using the hub | Admit through a printer claim or printer-member invite and authenticate with a discoverable passkey. The service stores a public credential and remembered sessions. A fresh account can join an existing printer without email or password recovery. Use an isolated relying-party identity for local/preview tests. [WebAuthn](https://www.w3.org/TR/webauthn-3/) · [Better Auth passkey-first registration](https://better-auth.com/docs/plugins/passkey) |
| Built-in Eve | A personal session and trusted server-side caller identity govern access to private and shared tools. Printing to the user's own printer proceeds on request. A group send or send addressed to someone else pauses for explicit approval. The requester approves their own draft. Recheck authority and submit exactly once if approved. |
| External REST or MCP client | Expose a standards-based MCP contract for many clients and verify Claude Code first. Use OAuth discovery and scoped, audience-bound, revocable grants. Provide a user-created revocable single-printer token for unattended REST scripts. Permit preview and submission to the printer on the grant. External clients cannot send to groups, invite people, use social routes or inherit the built-in Eve's group approval. [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization) |
| ESP32 | An authorized installer admits a particular board. The board holds its private key and proves possession to the API. The service derives the printer from the resulting session for each poll, download and acknowledgment. Installing public firmware grants no household access. [Signed device protocol](hosted-access.md) |

Production uses app authentication. Hosted tests retain Deployment Protection and the approved bypass alongside normal device and user checks. The authenticated Eve web channel and server tools derive identity from the caller. Evaluate Vercel Connect for supported external credentials. Receipty enforces its own to-do, group and printer membership in the service. [Eve authentication](https://eve.dev/docs/guides/auth-and-route-protection) · [Vercel Connect](https://vercel.com/docs/connect)

```mermaid
sequenceDiagram
    participant C as Hub, Eve or external client
    participant A as Print API
    participant D as Postgres
    participant B as ESP32
    participant P as Rongta
    C->>A: Submit document with authorized destination and idempotency key
    A->>A: Authorize and durably record intended copies
    A-->>C: Return submission ID for status
    A->>D: Render each slip and save one print job per destination printer
    B->>A: Request challenge and sign it
    A-->>B: Issue five-minute device session
    B->>A: Poll, then request assigned job
    A->>D: Lease the job for this printer
    A-->>B: Stream exact ESC/POS bytes
    B->>P: Write bytes over USB
    B->>A: Acknowledge after full USB acceptance
    A->>D: Record that USB accepted the job
```

The public API is its own contract even when it shares the Next.js deployment. Publish a versioned JSON schema, REST documentation and MCP tool descriptions. Accept uploads and bounded public image URLs, snapshot their accepted contents once, and preserve identical renders through retries. Support per-destination outcomes and resumable group submissions. Enforce a few server-side paper, size and copy limits with clear feedback. Ordinary print actions should stay one-step. The explicit social approval applies to built-in Eve.

**Generative receipt design.** A REST or MCP caller can print one element or compose many in the same JSON document. Elements include photos, captions, headings, long text, tags, labeled QR codes, dividers and aligned rows or stacks. A booth strip, editorial note and compact checklist are compositions. A theme controls typography, spacing, borders and image treatment across compositions. A single three-photo strip must be renderable in three or four distinct visual designs. Receipt, handwritten, pixel and traditional reader styles are creative references, pending paper studies. Test narrow rows, long content and QR legibility at 576 dots. The ESP32 receives final bytes. [json-render custom schemas and renderers](https://json-render.dev/docs/custom-schema)

## Proposed acceptance sequence

1. **One gift, one person.** Unbox an enrolled printer after the bench grant expires. Join Wi-Fi, claim it, create a passkey, and print a named welcome slip. Change routers, sign in from another device, and transfer it to an unrelated account without exposing old jobs.
2. **One photo, two clients.** Submit the same document to the user's printer through REST and an external MCP client. Verify preview parity and idempotent retries. With the same external grant, try group discovery, group send, direct delivery to a friend's printer and the social app routes. Each must deny access and queue nothing. Revoke the grant and verify even own-printer submission stops. Check the photo QR and compare a representative slip with the desk printer.
3. **Several printers, one group.** Admit two printers with one QR. Verify one welcome at each join and one announcement at each existing destination. A removed printer can rejoin with the same unexpired slip. Expiry prevents subsequent joins. Test group edits and removal by ordinary members, voluntary departure from a printer, historical group access for new members, and exclusion from private data. Address Morgan at two eligible printers and verify one named slip per printer.
4. **One conversation on paper.** Verify that the printed QR opens the reply flow and the ordinary history view offers no reply action. Deny a personal reply from Alex, accept Morgan's and deduplicate a second try from another printer. For group slips, accept one reply each from two accounts. Test quiet delivery with the original deadline, duplicate digest closure, no replies, explicit resharing and media expiry.
5. **All five gift apps.** Run social, rendering and authorization journeys locally with virtual printers, including the booth's four- and six-slip examples, clean photo fallback, and one composition across themes. Check scoped to-dos, cross-user approval without chat disclosure, budget exhaustion and expiry without cron. Use real phones for camera, passkeys and QR changes, and a representative desk-printer signoff for firmware, protocol or renderer changes.

## Operator controls and expiry

The operator sets the model and a monthly AI spending allotment per printer through server-only configuration, preferably deployment environment variables. People using the hub cannot change either. The amount is an operator input. Unused monthly allowance never carries over. Charge a request to the initiating printer, even when the resulting receipt goes to a group. Apply the budget to paid model calls across features, including Eve research, booth captions and persona generation. Record the cost of each model answer once, and stop new model calls when the month's total passes the allowance. Exhaustion pauses paid work and leaves ordinary printing available. Key the allowance by UTC calendar month so it renews on the first of each month.

Use native TTLs where the backing service supports them and durable, one-shot deadlines where it does not. Expiry uses no cron jobs. Scheduled slips are a different thing: a person asks Eve for them, and they run on Vercel Schedules (see the architecture). Media expires after 30 days, except profile and group photos, which are kept until replaced. Print jobs expire after seven days. A message's reply deadline is independent of how long its history is kept. For records without native TTL, define both when access ends and how stored copies are removed. Closing a UI or filtering expired rows alone does not delete their content.

Two first-party platform behaviors need a prototype against the installed Eve version:

- Eve can gate an individual tool call before execution. By default only the person whose turn requested the call can approve it, and Receipty keeps that default. Give unanswered approvals a deadline. [Eve human-in-the-loop](https://eve.dev/docs/human-in-the-loop)
- Eve's default session timeout is 30 idle days and an open turn can outlive it. Workflow payload retention applies after a run finishes. Eve memory providers control deletion of their own records. Bound pending turns, define a transcript lifetime, and verify expiry for sessions, persisted copies and memory independently. Chat baseline: eve's copy goes when a chat ends or after 30 idle days. The app's saved copy, for chat history, goes 90 days after the chat was last used, or earlier when the person deletes it. Avoid diagnostics containing private content. [Eve session lifecycle](https://eve.dev/docs/concepts/sessions-runs-and-streaming) · [Eve memory](https://eve.dev/docs/memory) · [Workflow retention](https://vercel.com/docs/workflows/retention)

## Can the operator read the content?

The gift release uses the standard storage protections provided by Neon and Vercel Blob, private media with scoped access, and server-side receipt rendering. Authorized service code and sufficiently privileged operators can read content. The operator has deferred extra encryption intended to make the content unreadable to them. This decision keeps the existing rendering and ESP32 delivery design. If revisited, consider the original media, the queued receipt raster and its QR, and any inputs sent to AI together. [Vercel Blob security](https://vercel.com/docs/vercel-blob/security) · [Neon security](https://neon.com/docs/security/security-overview)

## Open scope questions

The operator sets the spending amount for their instance. Numeric paper limits, final visual themes and history retention settings, including the proposed 30-idle-day chat lifetime, can be refined as the service is exercised. Use the reviewed prototype for UI decisions and bundle any material departures for review. [Build plan](build-plan.md)
