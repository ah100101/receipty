# Printswarm architecture

**Approved November 26, 2026.** Build one self-hostable print service in the existing Next.js app, with one Vercel project, one HTTPS origin and one Neon Postgres database per installation. The conversation-first web app is an optional client of this service. A person can use their own agent for the lifetime of the printer. This is the implementation target. The [bench record](bench.md) describes what runs today.

## Who chooses what

| Who | Path from setup to first print |
| --- | --- |
| Gift recipient using Printswarm | Follow the offline Wi-Fi slip, scan the online claim slip, register a passkey and open a private conversation with the named printer. A group is optional. |
| Person bringing their own agent | Use the same claim or join an existing printer. Choose **Connect my agent**, add the installation's MCP URL in the client, authorize one printer and ask the client to print. This path exists in both deployment modes. |
| Independent operator | Deploy their own instance, configure its origin and storage, and flash supported boards using the prebuilt installer and an enrollment grant from that instance. Each installation controls its own users, grants and devices. |

The operator selects the deployment mode. Each person selects their own client.

| Planned server setting | Routes and dependencies |
| --- | --- |
| `PRINTSWARM_MODE=service` | The root opens a small printer console for claims, passkeys, connections, revocation, printer status and recent authorized jobs. REST, remote MCP, the renderer and device routes operate with zero AI credentials. Full-mode routes are disabled on the server. |
| `PRINTSWARM_MODE=full` | Serves the same console and APIs alongside private Eve chats, people and group feeds, Photo Booth, Camera and To-dos. Changing an installation to full mode on the same origin and database preserves claims and grants. |

## Data flow

```text
  Every installation                      Full mode
  Agent -> remote MCP /mcp                Person -> group or direct print
  Script -> versioned REST API            Eve -> authorized print tool
           |                                      |
           | single-printer grant                 | first-party authority
           +------------------+-------------------+
                              v
                     Print service in Next.js
              authorize -> validate -> preview or submit
                              |
           +------------------+-------------------+
           |                                      |
      Neon + Drizzle                       Vercel Workflow
      ownership, grants,                   resume submission,
      receipts, copy IDs, status           render and publish copies
                                                  |
                              +-------------------+----------------+
                              v                                    v
                    Private Vercel Blob                      Vercel Queues
                    media, safe previews,                    per-printer
                    exact ESC/POS bytes                      delivery refs
                              ^                                    ^
                              +----------- Device API -------------+
                                                ^
                                      outbound HTTPS from ESP32
                                                |
                                     ESP32 -> USB -> Rongta
```

1. **Authorize the request.** REST and MCP expose the same versioned document, preview, submit and status semantics. Derive the external destination from its grant. For first-party social sends, resolve the permitted people and printers on the server. Keep Eve dependencies outside the core print and device routes.
2. **Accept once.** Start durable processing and record the authorized submission, frozen audience, ownership periods, deadlines and one stable delivery ID per intended copy before reporting acceptance. A retry with the same key and content returns the original receipt. Reusing the key for different content is a conflict.
3. **Render and publish.** Snapshot assets and render each distinct versioned JSON composition and theme into 576-dot ESC/POS. Store the exact bytes in private Blob. Publish a reference per copy with expiry seven days from original submission. Interrupted fan-out resumes from the recorded copies. Digital previews omit live paper-only reply codes.
4. **Pull onto paper.** A registered board signs a fresh challenge with its private key for a five-minute device session. The API derives its current printer, checks ownership, quiet hours and expiry, and offers only eligible work. Download leases the copy and streams the exact byte count. The ESP32 acknowledges after USB accepts all bytes. Quiet hours hold jobs without extending their expiry or reply deadlines.
5. **Report the outcome.** The console, receipt card and authorized agent read delivery state from the same service. Acknowledgment means USB accepted the bytes. The Rongta can finish later, and a lost acknowledgment can produce another slip. Track board check-in separately from USB readiness so a disconnected printer can be distinguished from stale board contact. [Device protocol](hosted-access.md) · [Vercel Queues delivery semantics](https://vercel.com/docs/queues/concepts)

## Identity and authorization

| Caller | Authority and lifetime |
| --- | --- |
| Person | A printed single-use claim or printer-member invitation and a passkey establish membership. A signed-in person can use the console remotely, manage their own connections and leave the printer. |
| External MCP client | Use remote HTTP MCP with OAuth discovery and authorization code flow with PKCE. Consent names the client, printer and actions. Validate the installation/resource audience, requesting user, client grant, current membership and printer ownership on each action. Allow preview, submission and status for jobs submitted under that grant. Renew and revoke access independently per connection. |
| REST script | Issue a separate revocable single-printer token for unattended use. Enforce the same printer and job restrictions. Social actions and device polling require their own principal types. |
| Built-in Eve | Use the requesting person's identity for private data and tools. Own-printer sends proceed directly. For a social send, any current member of the initiating printer may approve the exact content, destinations, copies and deadline. Expose only the draft to the approver, recheck both people's authority, and submit once. |
| ESP32 | A single-use installer grant enrolls its board-generated key. A five-second BOOT hold clears Wi-Fi. The planned 30-second transfer retires the previous ownership period, grants, pending approvals and deliveries. Persist an offline release across restarts and complete it before fetching work or issuing a new claim. Bytes already buffered in the printer can still emerge. |

The household routes use Better Auth's passkey plugin. Its OAuth provider plugin remains a candidate for external clients. Ship connection recipes for Claude Code, Claude and ChatGPT that name the client and account types verified. Keep provider credentials used by Eve tools separate from grants issued to print clients. [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization) · [Better Auth OAuth provider](https://better-auth.com/docs/plugins/oauth-provider) · [Ownership and recovery](product-scope.md#unboxing-ownership-and-starting-over)

## Full-mode experience

The navigation drawer selects **private chats, people, groups or To-do**. The composer carries the destination into its `+` actions. Use Eve's web integration and shadcn AI Elements for private threads, scrolling, the composer, tool results and approvals. The same receipt card can appear as an Eve tool result or a feed item and resolves current status from its receipt ID. [Eve for Next.js](https://eve.dev/docs/guides/frontend/nextjs) · [shadcn AI Elements](https://ui.shadcn.com/docs/ai-elements)

| Destination | Behavior |
| --- | --- |
| Named printer | Each member has private chats and memory with the printer's shared persona. Open personal and printer-shared lists from To-do in navigation. Operator-configured models and a monthly per-initiating-printer allowance govern paid features. Ordinary printing remains available when the allowance is exhausted. |
| Group | The printer joins the group and its members inherit access. A human send publishes one feed item with per-printer outcomes. A group mention of the agent prepares a private draft for approval. Booth and Camera inherit the chosen audience. A booth can produce personalized copies at the explicitly selected party printer and one at every other destination. |
| Person | Send an addressed slip to each of that person's distinct eligible printers in the selected group. The sender and named recipient can open the digital message. Other people at the same printer may see the paper. |

For subset sends, limit digital history to the sender and current members of selected printers. A local reprint is a new intentional copy. A paper reply requires the QR and an eligible signed-in person. Accept one reply per person per message before the frozen deadline, even across several slips. A one-time workflow produces a sender digest when replies exist. Booth guest downloads expire after 48 hours from capture, then require authorized membership until media expires at 30 days. Deleting media early covers derivatives and affected pending deliveries. Use native TTLs and durable deadlines. See the [product scope](product-scope.md) for invitations, retention, themes and first-release examples.

## Where to resume

The signed device protocol, protected hosted queue, local and preview virtual printers, and physical USB delivery have bench evidence. The bench queue carries bytes directly and the public prebuilt installer still ships the local-only profile. The live console supports first claims and returning passkey users in both modes. External submission, the general renderer, ownership transfer and the social app are future work. [Bench results](bench.md) · [Virtual printer environment](virtual-printer-plan.md)

**First software milestone:** deploy service mode with zero AI credentials, claim a virtual printer, connect a real MCP client, print a receipt, read its status, revoke the connection and verify a subsequent print is denied. Verify the same path is available in full mode. Exercise local and isolated, same-origin previews. Every hosted test retains Deployment Protection and the approved bypass alongside Printswarm authentication. Production rollout uses Printswarm credentials alone.

The reviewed Paper Route prototype supplies the mobile and desktop interaction baseline. The first gift release plan tracks live integration, automated acceptance and the remaining operator checks. [First gift release build plan](implementation-sequence.md#first-gift-release-build-plan)
