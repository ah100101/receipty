import { eq, sql } from "drizzle-orm";
import { scopedRegistration } from "../db/schema.ts";
import { randomUUID } from "node:crypto";
import { deviceDatabase, randomSecret, secretHash } from "../lib/device-store.ts";

import { printerScope } from "../lib/printer-environment.ts";
const deviceRegistration = scopedRegistration(printerScope());

const [command, deviceId] = process.argv.slice(2);
const database = deviceDatabase();
try {
  if (command === "grant" && !deviceId) {
    const grant = randomSecret();
    const newDeviceId = randomUUID();
    await database.insert(deviceRegistration).values({
      deviceId: newDeviceId, grantHash: secretHash(grant), grantExpiresAt: sql`now() + interval '10 minutes'`,
    });
    // Private provisioning output for the installer.
    process.stdout.write(JSON.stringify({ deviceId: newDeviceId, grant }) + "\n");
  } else if (command === "revoke" && deviceId) {
    const result = await database.update(deviceRegistration)
      .set({ revokedAt: sql`now()`, grantHash: null, challenge: null, sessionHash: null })
      .where(eq(deviceRegistration.deviceId, deviceId)).returning({ deviceId: deviceRegistration.deviceId });
    if (!result.length) throw new Error("Unknown device ID");
  } else {
    throw new Error("Usage: device-admin.ts grant | revoke DEVICE_ID");
  }
} finally {
  await database.$client.end();
}
