# Hosted access and printer ownership

This is the proposed design for Printswarm on Vercel. The Next.js app implements enrollment, challenge exchange, session issuance, and authenticated polling, receipt download and acknowledgment through Vercel Queues. Two software printers and the release-counter-4 ESP32 bench candidate have authenticated over local HTTPS. The shipped v0.1 firmware and single-job bench stub use a per-device bearer secret supplied at install time. The offline setup slip, local Wi-Fi confirmation and BOOT-button Wi-Fi reset already work. [Current installer and workflows](workflows.md)

## Hosted testing and production access

Every request to a hosted Printswarm test deployment includes the Vercel automation bypass, including health checks, operator submissions and negative device-authentication tests. Keep Deployment Protection enabled for all test URLs. The Mac relay attaches the bypass on forwarded requests. For direct hardware tests the explicit test flash provisions a dedicated bypass for one HTTPS destination. The board can restart unattended, and the HTTP client refuses redirects. The normal installer omits the bypass. The shared application binary contains no bypass value. [Desk-board installer](workflows.md#flash-the-desk-board-for-protected-vercel-tests)

Removing the bypass dependency is a **production rollout step**. During testing, keep the existing project and protected URLs. At production rollout, the device API must accept the printer’s own enrollment and session credentials. Household and group access to submit jobs remains an application-level permission check.

## Who gets access

| Principal | How it gains access | Permitted actions |
| --- | --- | --- |
| Installer or Swarm admin | Authenticated admin session for this service | Enroll approved boards, replace or revoke a device identity |
| Enrolled printer | Proof of possession of its registered private key | Poll, fetch and acknowledge its own jobs and check compatible firmware. An unclaimed device can request its own claim slip. |
| Household owner | Redeem the printer's first claim and register a passkey | Use the household dashboard, print, invite or remove members and authorize a transfer |
| Household member | Redeem an owner-issued invitation and register a passkey | Use the household apps and submit jobs to permitted printers |
| Eve | The signed-in person's authorized application context | Use the same submission operation and household checks as the dashboard |

A person can use the dashboard remotely after joining. Proximity is part of initial onboarding through a printed invitation. A forwarded photo of a valid, unused slip can be redeemed by whoever gets there first. We accept that tradeoff for the gift experience. The device requires no button press for account login or claim confirmation.

## What the installer and device do

1. An authorized installer obtains a short-lived, single-use enrollment grant for one board on the intended service. Publishing the source and firmware gives self-hosters the same software. Each service operator controls admission to their own instance.
2. The board generates a random signing key pair and retains the private key in ordinary device flash. Over authenticated HTTPS it presents the grant, public key and proof of possession. The service consumes the grant atomically and registers the public key. The chip MAC is useful for inventory. Possession of a MAC supplies no proof of identity.
3. At startup or when its session expires, the device signs a fresh server challenge bound to that device and service. Verify the signature, expiry and single use before issuing a short-lived device token. Use a maintained crypto implementation. Keep the token in RAM and renew automatically.
4. Every device route validates the token, its intended use and the device's current enabled status. Revocation takes effect on the next request, including one made with a previously issued token. A copied bearer token can exercise its limited permissions while it remains valid. Exclude grants, tokens, private keys and claim URLs from application logs and analytics.

The shared release contains no fleet secret. Ordinary flash keeps erase-and-reflash available, with private-key extraction still possible for someone with physical flash access. This design uses no eFuse programming. On device replacement or a full erase, revoke the old registration and enroll the replacement key. An ordinary Wi-Fi reset clears household network settings and preserves device identity and server-side ownership.

## Local device protocol

The CLI in `apps/web/scripts/device-admin.ts` uses operator database credentials. Its `grant` command allocates a device UUID and emits a private ten-minute grant for the installer. Its `revoke DEVICE_ID` command disables that registration. Run `pnpm db:migrate` from the repository root to apply checked-in Drizzle migrations using `DATABASE_URL_UNPOOLED` (direct Neon connection). Vercel runs this after a successful Next.js build. Configure a separate database or Neon branch for each preview environment that deploys. Generate migrations after editing `apps/web/db/schema.ts` with `pnpm db:generate`. Set `DATABASE_URL` for the CLI and service, and set `PRINTSWARM_SERVICE_ORIGIN` to the canonical HTTPS origin on the service.

| POST path under `/api/device/` | Request | Success |
| --- | --- | --- |
| `enroll` | JSON with `deviceId`, `grant`, `publicKey`, `signature` | 204, grant consumed |
| `challenge` | JSON with `deviceId` | JSON with a challenge valid for one minute |
| `session` | JSON with `deviceId`, `challenge`, `signature` | JSON with a bearer token valid for five minutes |
| `poll` | Authorization header with the bearer token | 204 when empty, otherwise JSON with the next job ID |
| `download` | Bearer token and JSON with `jobId` | ESC/POS bytes, `X-Printswarm-Bytes` with their exact length, and an `X-Printswarm-Lease` header for the 120-second lease |
| `acknowledge` | Bearer token and JSON with `lease` | 204 after the queue acknowledges this delivery |

For both proofs the device signs five UTF-8 fields separated by LF with no trailing LF: `printswarm-v1`, the configured service origin, the operation (`enroll` or `session`), the device UUID, and the grant or challenge. Use ECDSA P-256 with SHA-256, an uncompressed SPKI DER public key, and a DER signature. Send binary fields in unpadded base64url. On a lost enrollment response, a device that retained its ID and key can try the challenge exchange before requesting a new grant. Session renewal replaces the previous token. [Local verification command](workflows.md#verify-device-authentication-locally)

## What the recipient sees

1. The offline receipt joins the phone to the printer's setup network. Local Wi-Fi confirmation still works if the hosted service is down.
2. Once online, an enrolled, unclaimed printer prints **Make this printer yours** with a separate claim QR for the real HTTPS dashboard. Opening the link displays a claim screen. Complete passkey registration and consume the claim atomically with assigning the first owner. Link previews or a simple GET must leave the claim usable.
3. The dashboard remembers the person with a secure session cookie. When that session expires, the person uses their passkey from wherever they are. Ownership persists. If an unused claim expires, the unclaimed printer can issue a replacement, invalidating the earlier claim. Avoid printing new slips on every poll.
4. The owner can request a fresh member invitation on paper. Bind it to the household, role and expiry, and consume it once. Removing a member takes effect on their next protected action. Reserve ownership transfer and lost-passkey recovery for explicit flows. Define and test a recovery path before adding other households. [Passkey overview](https://developers.google.com/identity/passkeys)

## Queue enforcement

The Next.js device routes are publicly reachable over HTTPS. Every protected handler authenticates before returning data or mutating queue state. The server derives the printer identity from the authenticated device session. A caller-supplied device ID cannot select another queue.

| Operation | Server-side rule |
| --- | --- |
| Submit a job from the dashboard or Eve | Check current household membership and permission for the destination printer. Store that printer ID on the job. Support an idempotency key for submission retries. |
| Poll or fetch | Select work for the authenticated printer. Lease one message from the Vercel Queues topic selected from the device session before streaming the server-rendered ESC/POS bytes. Apply printer scope to every job lookup, including direct downloads. |
| Report delivery or failure | Match both printer and job, validate the state transition and accept a repeated identical report. USB acknowledgment records byte delivery. Physical paper output can still be uncertain. |
| Lost acknowledgment or power during printing | An unacknowledged job becomes eligible for redelivery after its lease expires. An occasional extra physical copy is acceptable. Messages expire seven days from submission. |

**Acceptance test:** enroll A and B under different households. A can fetch and acknowledge A's job. A guessed ID for B yields no bytes and no state change. Revoke A while it holds a live token and verify its next poll fails while B continues printing. Test expired and reused challenges, simultaneous claims on one printed invitation, and member removal with an existing browser session. [Next.js authentication guidance](https://nextjs.org/docs/app/guides/authentication) · [OWASP object-level authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
