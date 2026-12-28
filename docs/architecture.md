# Receipty architecture

Receipty is one self-hostable print service in a Next.js app, with one Vercel project, one HTTPS origin and one Neon Postgres database per installation. The conversation-first web app is an optional client of this service. A person can use their own agent for the lifetime of the printer.

## Who chooses what

| Who | Path from setup to first print |
| --- | --- |
| Gift recipient using Receipty | Follow the offline Wi-Fi receipt, scan the online claim receipt, register a passkey and open a private conversation with the named printer. A group is optional. |
| Person bringing their own agent | Use the same claim or join an existing printer. Open **Printer console** → **Manage connections**, add the installation's MCP URL in the client, authorize one printer and ask the client to print. This path exists in both deployment modes. |
| Independent operator | Deploy their own instance on Vercel, link the repository, and flash supported boards with `pnpm flash-printer`, which uses Vercel OIDC to permanently enroll each board's unique P-256 key over USB. Each installation controls its own users, grants and devices. |

The operator selects the deployment mode. Each person selects their own client.

| Server setting | Routes and dependencies |
| --- | --- |
| `RECEIPTY_MODE=service` | The root opens a small printer console for claims, passkeys, connections, revocation, printer status and recent jobs. REST, remote MCP, the renderer and device routes operate with zero AI credentials. Full-mode routes are disabled on the server. |
| Full mode, the default (`RECEIPTY_MODE` unset) | Serves the same console and APIs alongside private Eve chats, people and group feeds, Photo Booth, Camera, Notes and To-dos. Changing an installation to full mode on the same origin and database preserves claims and grants. |

## Data flow

```text
  Every installation                      Full mode
  Script -> REST /api/v1                  Person -> group or direct print
  Agent  -> remote MCP /mcp               Eve    -> print & job tools + offline sandbox
           |                                      |
           | single-printer grant                 | signed-in person
           +------------------+-------------------+
                              v
                  Print service (lib/print)
           authorize -> validate -> render -> save
                              |
                              v
                      Postgres: print_job
              one row per receipt: the exact ESC/POS
              bytes, its state and its lease
                              ^
                              |
                   Device API /api/device
                              ^
                    outbound HTTPS from ESP32
                              |
                   ESP32 -> USB -> Rongta
```

1. **Authorize the request.** REST, MCP and Eve call the same functions in `lib/print`. An external caller's destination comes from its grant. For first-party social sends, the service resolves the permitted people and printers. Every data function takes the caller as an argument and checks permission itself.
2. **Accept once.** The service renders the document to 576-dot ESC/POS and saves the bytes with the job in one transaction, inside the request. The job is accepted when that commit succeeds. A retry with the same key and document returns the first job. The same key with a different document is a conflict.
3. **Pull onto paper.** A registered board signs a fresh challenge with its private key for a five-minute device session. The API offers the oldest waiting job for the board's open ownership period. A download leases the job for 120 seconds and streams the exact byte count. The ESP32 acknowledges after USB accepts all bytes.
4. **Report the outcome.** The console and the job's status read from the same row. Acknowledgment means USB accepted the bytes. The Rongta can finish later, and a lost acknowledgment can produce another receipt. Jobs that are not collected within seven days expire.

A job belongs to an ownership period: one household's stretch of owning a printer. Closing the period on transfer is enough to stop its jobs and grants, so the next household cannot receive the previous household's paper. [Device protocol](hosted-access.md)

Vercel Blob stores Eve's memory and photos. Rendering reads a photo from Blob when a receipt carries one.

## Identity and authorization

| Caller | Authority and lifetime |
| --- | --- |
| Person | A printed single-use claim or printer-member invitation and a passkey establish membership. A signed-in person can use the console remotely, manage their own connections and leave the printer. |
| REST script | A revocable single-printer token, created on the Connect page and stored only as a hash. It works while it is not revoked, the ownership period is open and its creator is still a member. A status read is limited to jobs the same token created. |
| External MCP client | Remote HTTP MCP with OAuth through Better Auth's `mcp()` plugin. The client identifies itself with a Client ID Metadata Document. Every connection asks the person which printer, and the choice is saved as a grant for that person and client. It can preview, print, check printer status, and list, inspect or cancel pending jobs created by that grant. |
| Built-in Eve | The app signs a short-lived token for the signed-in person's own chat, and Eve's service accepts nothing else. Eve's tools act as that person through internal `/api/agent/*` routes over the same `lib/print` service functions as REST and MCP, alongside an offline sandbox (`bash` capped at 60 s and metered against the monthly allowance, file tools, and PNG/JPEG/WebP image printing from `/workspace`). Prints to the person's own printer happen immediately when requested. Canceling a pending receipt and sending to other people wait for that person's own approval. |
| ESP32 | `pnpm flash-printer` provisions a unique permanent P-256 key pair onto the board over USB and registers its public key via Vercel OIDC (no expiration). A five-second BOOT hold clears Wi-Fi. A 30-second BOOT hold closes the ownership period. Bytes already buffered in the printer can still emerge. |

The household routes use Better Auth's passkey plugin. Passkeys and each board's signed identity bind to the service origin. Each preview branch is its own origin. [Ownership and recovery](product-scope.md#unboxing-ownership-and-starting-over)

## Full-mode experience

The navigation drawer selects **private chats, To-do, Notes, Camera, Photo Booth, groups or people**. The composer carries the destination into its `+` actions, and supports English voice dictation across private chats, groups, and direct messages via `POST /api/printers/[printerId]/transcriptions` (ephemeral audio sent through Vercel AI Gateway to OpenAI, metered against the printer's monthly AI allowance, and paused cleanly when the allowance is exhausted). Eve runs as its own service beside the Next.js app, at `/eve/v1` on the same origin. The same receipt card can appear as an Eve tool result or a feed item and resolves current status from its job.

| Destination | Behavior |
| --- | --- |
| Named printer | Each member has private chats and memory with the printer's shared persona, and Eve keeps a second memory shared by everyone at the printer. People can install Receipty from the browser as an app. A person with one printer gets that printer's tile as the app's icon; anyone else gets Receipty's mark. An iPhone keeps the icon it was installed with. Each person can turn on notifications per device on the Account page; when someone sends them a receipt or a photo strip, a notification says who sent it and where it is printing, never the words. It uses Web Push from a service worker that caches nothing, as Next's progressive web app guide shows, and iPhones need Receipty added to the Home Screen first. Eve can ask a question with two or three choices, which the chat shows as buttons. A member can ask Eve to schedule tasks later or on repeat in their browser's time zone — researching news, printing a morning briefing, checking a condition and printing only if it holds, or maintaining to-do lists and memory. Each run is one turn of Eve as that member in a new session nobody watches: if the task calls for paper it prints without a countdown, it cannot send to other people or ask anything, its summary and any printed receipts are saved in the person's Chats so they can read or continue it later, and it counts against the allowance. A run is skipped when the allowance is spent, and the schedule pauses for good when the member leaves the printer (or skips without disabling while the installation runs in service mode). Schedules use eve's dynamic schedules on Vercel Schedules, which are in beta. Open personal and printer-shared lists from To-do in navigation. Operator-configured models and a monthly per-printer allowance govern paid features. Ordinary printing remains available when the allowance is exhausted. |
| Group | The printer joins the group and its members inherit access. A human send publishes one feed item with per-printer outcomes. A group mention of the agent prepares a private draft for the requester to approve. Booth and Camera inherit the chosen audience. |
| Person | Send an addressed receipt to each of that person's distinct eligible printers in the selected group. The sender and named recipient can open the digital message. Other people at the same printer may see the paper. |

See the [product scope](product-scope.md) for invitations, retention, themes and first-release examples.

## Where things stand

The signed device protocol, the Postgres print mailbox, claims, passkeys, member invitations, the REST print API, the MCP server, private chats with Eve, voice input transcription, printer settings with quiet hours, groups with printed invites, messages to a group or a person, QR reply shortcuts, Notes, to-do lists, Eve's tools for groups, notes and lists, photos in messages, the Camera, the Photo Booth with its keepsakes, Web Push notifications, and ownership transfer are built. The checked-in `v0.5` firmware bundle ships the signed device protocol, embedded Mozilla TLS root bundle, Paper Route Wi-Fi captive portal, and 30-second ownership reset, and local virtual printers exercise the same device routes. [Virtual printers](virtual-printers.md)
