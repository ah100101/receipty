# Hosted access and printer ownership

This document describes Receipty's hosted access and device authentication model on Vercel. The Next.js app implements enrollment, challenge exchange, session issuance, and authenticated polling, receipt download and acknowledgment against print jobs held in Postgres. The shipped `v0.5` firmware release uses this signed device protocol alongside the offline setup receipt, local Wi-Fi confirmation, and BOOT-button resets. [Current installer and workflows](workflows.md)

## Protected previews and production access

Every request to a protected preview deployment includes a Vercel automation bypass. Keep Deployment Protection enabled for preview URLs. For direct hardware tests against a protected deployment, `pnpm flash-printer` (or `--test-flash` in `scripts/flash.py`) provisions a dedicated bypass for one HTTPS destination so the board can restart unattended while the HTTP client still refuses redirects. Unprotected production installs omit the bypass, and the shared firmware binary contains no bypass value. [Desk-board installer](workflows.md#flash-the-desk-board-for-protected-vercel-tests)

Production installations with Deployment Protection disabled rely solely on the printer’s own enrollment and session credentials on `/api/device/*`. Household and group access to submit jobs remains an application-level permission check.

## Who gets access

The printer console, claims and external-client authorization are available in both deployment modes (`service` and full mode). The operator enables Eve and social features in full mode (the default). See the [architecture](architecture.md#identity-and-authorization) for grant lifetimes, client onboarding and the relationship between the two modes.

| Principal | How it gains access | Permitted actions |
| --- | --- | --- |
| Installer or operator admin | Vercel project login (`vercel login`, verified via OIDC) or operator DB CLI | Enroll approved boards, inspect/revoke boards (`pnpm printers`), publish and roll out signed OTA firmware (`pnpm firmware`) |
| Enrolled printer | Proof of possession of its registered private key | Poll, fetch and acknowledge its own jobs and check compatible firmware. An unclaimed device can request its own claim receipt. |
| Person making the first claim | Redeem the printer's first claim and register a passkey | Join the printer, manage their connections and use the console. In full mode they can also use the social features and invite or join groups. |
| Person joining a shared printer | Redeem a printer-member invitation and authenticate | Use the same mode-specific features as the first person and manage their own connections. |
| Built-in Eve | The signed-in person's authorized application context | Use the app's authorized submission operation and approved social features |
| External agent or REST client | A revocable user grant tied to one printer and its current ownership | Preview, submit and inspect the status of jobs submitted under that grant. Group actions belong to the full app. |

A person can use the dashboard remotely after joining. The first-owner claim is single-use. A group invitation is reusable for its issuance-time lifetime (60 days by default). Anyone associated with a printer may use an unexpired receipt, including to rejoin after removal. There is no group-invite revocation control. Destroying the paper cannot invalidate a photo of it. Record one membership per printer. The device requires no button press for account login or claim confirmation.

A group contains printers. Members can rename their group and change its image. A current member may read retained shared printer/group history predating their membership. Someone may voluntarily leave a shared printer. Other users at that printer cannot remove them. Personal to-dos, named-recipient messages and private Eve chats keep their individual access rules. For a direct send to someone with several eligible printers in the group, address all of those printers. The QR reply route checks the signed-in account and message visibility (`messageReadableBy`), redirecting direct messages to the DM thread and group receipts to the group composer pre-targeted to the sender's printer without widening the audience or leaking recipient names to outsiders. Only the person whose chat turn drafted a group receipt with Eve can approve sending it; the server rechecks that person's authority before submitting. [Product scope](product-scope.md#people-printers-and-groups)

For group removal, verify that the acting person currently participates through a printer in the selected group and that the target printer belongs to that same group. Every current member has this authority, including when removing the printer that created the group. Require explicit confirmation naming the printer, the group and the effect on its users. Remove only the target printer’s membership in that group. The group continues when its creator leaves and needs no successor.

## What the installer and device do

1. An authorized Vercel operator runs `pnpm flash-printer`, which exchanges their Vercel CLI OIDC token for an audience pinned to `<origin>/api/printer-enrollments` and verifies project ownership against `VERCEL_PROJECT_ID`. Publishing the source and firmware gives everyone the same binaries, while each Vercel project controls admission to its own instance.
2. During USB flashing, the installer generates a unique random ECDSA P-256 key pair for the board, writes the private key into the board's `provision` flash partition, and calls `POST /api/printer-enrollments` with the device ID, chip ID, public key, and a `direct-enroll` proof signature. The service saves the public key permanently (no expiration) and retires any earlier registration for that chip ID. (The manual DB CLI `device-admin.ts grant` and `/api/device/enroll` one-time grant path also remain available for local verification and virtual printers.) The chip MAC is useful for inventory and reflash cleanup; possession of a MAC supplies no proof of identity.
3. At startup or when its session expires, the device signs a fresh server challenge bound to that device and service. Verify the signature, expiry and single use before issuing a short-lived device token. Use a maintained crypto implementation. Keep the token in RAM and renew automatically.
4. Every device route validates the token, its intended use and the device's current enabled status. Revocation takes effect on the next request, including one made with a previously issued token. A copied bearer token can exercise its limited permissions while it remains valid. Exclude grants, tokens, private keys and claim URLs from application logs and analytics.

The shared release contains no fleet secret. Ordinary flash keeps erase-and-reflash available, with private-key extraction still possible for someone with physical flash access. This design uses no eFuse programming. On device replacement or a full erase, revoke the old registration and enroll the replacement key. An ordinary Wi-Fi reset clears household network settings and preserves device identity and server-side ownership.

To start a printer over, anyone at the running board can hold BOOT for 30 seconds and release it. The board forgets its Wi-Fi and keeps the request until it is back online. The enrolled board then authenticates the release with its device credentials, and the service retires the old household's deliveries before accepting a fresh claim. The five-second gesture continues to change Wi-Fi only. [Reset and offline handoff requirements](product-scope.md#unboxing-ownership-and-starting-over)

## Local device protocol

The CLI in `apps/web/scripts/device-admin.ts` uses operator database credentials. Its `grant` command allocates a device UUID and emits a private ten-minute grant for manual installs and local verification (while `pnpm flash-printer` authenticates with Vercel OIDC and permanently registers the board's P-256 public key directly via `POST /api/printer-enrollments`). Its `revoke DEVICE_ID` command disables that registration. Run `pnpm db:migrate` from the repository root to apply checked-in Drizzle migrations using `DATABASE_URL_UNPOOLED` (direct Neon connection). Vercel runs this after every successful build, against that environment's database. Production has its own, and all previews share one. Generate migrations after editing `apps/web/db/schema.ts` with `pnpm db:generate`. Set `DATABASE_URL` for the CLI and service, and set `RECEIPTY_SERVICE_ORIGIN` to the canonical HTTPS origin on the service when overriding Vercel's default domain.

| POST path under `/api/device/` | Request | Success |
| --- | --- | --- |
| `enroll` | JSON with `deviceId`, `grant`, `publicKey`, `signature` | 204, grant consumed |
| `challenge` | JSON with `deviceId` | JSON with a challenge valid for one minute |
| `session` | JSON with `deviceId`, `challenge`, `signature`, plus optional paired `firmwareVersion`/`firmwareBuild` and `failedFirmwareBuild` (`v0.6+`) | JSON with a bearer token valid for five minutes |
| `claim` | Bearer token and an empty JSON object for the first receipt, or a stable `replacementRequest` UUID for a deliberate replacement | 204 after scheduling the receipt, 409 when already claimed |
| `poll` | Authorization header with the bearer token | 204 when empty, JSON `{ jobId }` for the next print job, or JSON `{ update: { version, build, bytes, sha256, signature } }` for an eligible `v0.6+` OTA update |
| `download` | Bearer token and JSON with `jobId` | ESC/POS bytes, `Receipty-Bytes` with their exact length, and an `Receipty-Lease` header for the 120-second lease |
| `firmware` (`GET`) | Bearer token and `?version=<ver>` | Signed `application/octet-stream` firmware binary streamed from private Vercel Blob with exact `Content-Length` and `Receipty-Bytes` |
| `acknowledge` | Bearer token and JSON with `lease` | 204 after the job is recorded as accepted by USB |
| `ownership-reset` | Bearer token after a 30-second BOOT hold | 204 after closing the open ownership period and canceling pending jobs |

Operator endpoints under `/api/operator/` authenticate with a Vercel CLI OIDC token scoped to `<origin>/api/operator` (distinct from `<origin>/api/printer-enrollments`): `GET /api/operator/printers`, `DELETE /api/operator/printers/[deviceId]`, and `GET`/`POST`/`PATCH /api/operator/firmware`. Signed OTA releases bind `receipty-ota-v1\nreceipty-s3-8mb\n<version>\n<build>\n<bytes>\n<sha256>` with an offline ECDSA P-256 key pinned into both `packages/shared/src/firmware-ota.ts` and `firmware/src/release_signing_keys.h`.

For device proofs the signer signs five UTF-8 fields separated by LF with no trailing LF: `receipty-v1`, the configured service origin, the operation (`enroll`, `direct-enroll`, or `session`), the device UUID, and the nonce (grant, chip ID, or challenge). Use ECDSA P-256 with SHA-256, an uncompressed SPKI DER public key, and a DER signature. Send binary fields in unpadded base64url. On a lost grant-enrollment response, a device that retained its ID and key can try the challenge exchange before requesting a new grant. Session renewal replaces the previous token. [Local verification command](workflows.md#verify-device-authentication-locally)

## What the recipient sees

1. The offline receipt joins the phone to the printer's setup network. Local Wi-Fi confirmation still works if the hosted service is down.
2. Once online at home, an enrolled, unclaimed printer prints **Make this printer yours** with a QR for the HTTPS dashboard. Opening or previewing the link displays the claim. A new person creates a passkey, or an existing person signs in. Once their credential is saved and their session established, confirmation spends the claim and assigns membership in one database transaction. If the connection drops between steps, the person can sign in and reopen the receipt to finish. [Claim walkthrough](workflows.md#claim-a-printer-and-sign-back-in)
3. The dashboard remembers the person with a secure session cookie. When it expires, the person signs back in from wherever they are. If the claim receipt goes missing or expires, a person at the unclaimed printer can request a replacement. The board keeps its Wi-Fi settings. Replacing the receipt invalidates the earlier code. Ordinary polling and rebooting keep the current issuance.
4. An associated person can invite someone to share a printer by printing a printer-member invitation. Keep this credential separate from a group receipt and consume the printer-member invite once. Give an existing member a way to leave the printer themselves. A fresh invite lets a new account access that printer's retained shared history. Keep the previous account's personal data separate. [Passkey overview](https://developers.google.com/identity/passkeys)

## Print job enforcement

The Next.js device routes are publicly reachable over HTTPS. Every protected handler authenticates before returning data or changing a print job. The server derives the printer identity from the authenticated device session. A caller-supplied device ID cannot select another queue.

| Operation | Server-side rule |
| --- | --- |
| Submit a job | For a social send, check first-party application authority, the person's printer association, and the selected group destinations. For an external REST or MCP grant, enforce its single printer and current user access even if the request names a group or calls a social route. Record the authorized destination on each job and support an idempotency key for retries. |
| Poll or fetch | Select work for the authenticated printer. Lease the job that belongs to the session's printer and its open ownership period before streaming the server-rendered ESC/POS bytes. Apply printer scope to every job lookup, including direct downloads. |
| Report delivery or failure | Match both printer and job, validate the state transition and accept a repeated identical report. USB acknowledgment records byte delivery. Physical paper output can still be uncertain. |
| Lost acknowledgment or power during printing | An unacknowledged job becomes eligible for redelivery after its lease expires. An occasional extra physical copy is acceptable. Messages expire seven days from submission. |

**Acceptance test:** enroll A and B under different households. A can fetch and acknowledge A's job. A guessed ID for B yields no bytes and no state change. Revoke A while it holds a live token and verify its next poll fails while B continues printing. Test expired and reused challenges, simultaneous claims on one printed invitation, and loss of access after a person voluntarily leaves a printer while signed in. [Next.js authentication guidance](https://nextjs.org/docs/app/guides/authentication) · [OWASP object-level authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
