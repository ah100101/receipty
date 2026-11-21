import { randomUUID } from "node:crypto";
import { deviceDatabase, randomSecret, secretHash } from "../lib/device-store.ts";

const [command, deviceId] = process.argv.slice(2);
const database = deviceDatabase();
try {
  if (command === "grant" && !deviceId) {
    const grant = randomSecret();
    const newDeviceId = randomUUID();
    await database`
      INSERT INTO device_registration (device_id, grant_hash, grant_expires_at)
      VALUES (${newDeviceId}, ${secretHash(grant)}, now() + interval '10 minutes')
    `;
    // Private provisioning output for the installer.
    process.stdout.write(JSON.stringify({ deviceId: newDeviceId, grant }) + "\n");
  } else if (command === "revoke" && deviceId) {
    const result = await database`
      UPDATE device_registration SET revoked_at = now(), grant_hash = NULL,
        challenge = NULL, session_hash = NULL
      WHERE device_id = ${deviceId} RETURNING device_id
    `;
    if (!result.length) throw new Error("Unknown device ID");
  } else {
    throw new Error("Usage: device-admin.ts grant | revoke DEVICE_ID");
  }
} finally {
  await database.end();
}
