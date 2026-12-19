import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { deviceRegistration } from "../db/schema.ts";
import { database } from "../lib/database.ts";
import { revokeDeviceRegistration } from "../lib/printer-enrollment.ts";
import { randomSecret, secretHash } from "../lib/secrets.ts";

const [command, deviceId] = process.argv.slice(2);
const db = database();
try {
  if (command === "grant" && !deviceId) {
    const grant = randomSecret();
    const newDeviceId = randomUUID();
    await db.insert(deviceRegistration).values({
      deviceId: newDeviceId,
      grantHash: secretHash(grant),
      grantExpiresAt: sql`now() + interval '10 minutes'`,
    });
    // Private provisioning output for the installer.
    process.stdout.write(JSON.stringify({ deviceId: newDeviceId, grant }) + "\n");
  } else if (command === "revoke" && deviceId) {
    const result = await revokeDeviceRegistration(deviceId);
    if (!result.found) throw new Error("Unknown device ID");
  } else {
    throw new Error("Usage: device-admin.ts grant | revoke DEVICE_ID");
  }
} finally {
  await db.$client.end();
}
