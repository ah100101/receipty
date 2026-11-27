import { connection } from "next/server";
import { printerScope, prototypeEnabled } from "@/lib/printer-environment";

export default async function Setup({ searchParams }: PageProps<"/setup">) {
  await connection();
  const serviceMode =
    process.env.PRINTSWARM_MODE === "service" || (await searchParams).mode === "service";
  return (
    <main
      style={{
        maxWidth: "38rem",
        margin: "12vh auto",
        padding: "0 1rem",
        fontFamily: "system-ui",
        lineHeight: 1.6,
      }}
    >
      <h1>Printswarm</h1>
      {printerScope() && (
        <p>
          <a href="/dev/printers">Open virtual printers</a>
        </p>
      )}
      {prototypeEnabled() && (
        <p>
          <a href={serviceMode ? "/printers/pip/console?mode=service" : "/"}>
            {serviceMode ? "Open printer console" : "Open Printswarm"}
          </a>
        </p>
      )}
      <h2>Set up your printer</h2>
      <p>
        Connect the receipt printer to the bridge’s USB host port. Power the printer and bridge,
        then scan the Wi-Fi code on the setup slip.
      </p>
      <details>
        <summary>Flashing a new board?</summary>
        <p>From the repository root, connect the supported ESP32-S3 board by UART and run:</p>
        <pre>uv run scripts/flash.py</pre>
      </details>
    </main>
  );
}
