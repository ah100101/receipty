"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import jsQR from "jsqr";
import type { AcceptedReceipt, PaperState, VirtualPrinter } from "@/lib/virtual-printer/station";
import type { Fault } from "@/lib/virtual-printer/bridge";
import styles from "./station.module.css";

const api = "/dev/printers/api";
const storageKey = "virtual-printers";

/** A printer as this browser remembers it: its identity and paper state, and the last status it reported. */
type StoredPrinter = VirtualPrinter & { status: string };
/** A slip shown under its printer. Slips live only in this tab and are gone after a reload. */
type ShownReceipt = AcceptedReceipt & { id: string; deviceId: string };

// The printers live in localStorage, so a reload or a second tab finds them again.
const listeners = new Set<() => void>();
const noPrinters: StoredPrinter[] = [];
let storedText: string | null = null;
let storedPrinters: StoredPrinter[] = noPrinters;
function readPrinters(): StoredPrinter[] {
  const text = localStorage.getItem(storageKey);
  if (text !== storedText) {
    storedText = text;
    storedPrinters = text ? JSON.parse(text) : noPrinters;
  }
  return storedPrinters;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
function savePrinter(printer: StoredPrinter) {
  const printers = readPrinters();
  const next = printers.some((p) => p.deviceId === printer.deviceId)
    ? printers.map((p) => (p.deviceId === printer.deviceId ? printer : p))
    : [...printers, printer];
  localStorage.setItem(storageKey, JSON.stringify(next));
  for (const listener of listeners) listener();
}
/**
 * Changes some of a printer's fields, starting from its latest saved state. A cycle and the paper
 * control can finish in either order, and each must keep the other's change.
 */
function updatePrinter(deviceId: string, change: Partial<StoredPrinter>) {
  const printer = readPrinters().find((p) => p.deviceId === deviceId);
  if (!printer) throw new Error("This printer is no longer saved in this browser.");
  savePrinter({ ...printer, ...change });
}
/** The printer's identity as the server needs it, from its latest saved state. */
function identityOf(deviceId: string): VirtualPrinter {
  const printer = readPrinters().find((p) => p.deviceId === deviceId);
  if (!printer) throw new Error("This printer is no longer saved in this browser.");
  const { deviceId: id, privateKey, grant, sessionToken, paperState } = printer;
  return { deviceId: id, privateKey, grant, sessionToken, paperState };
}

async function request(data: object) {
  const response = await fetch(api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  if (!response.ok) throw new Error(`Printer request failed (HTTP ${response.status}). Check the deployment or local service logs.`);
  return response.json();
}

/**
 * Runs one cycle of a printer from its latest saved state and saves what comes back. One tab at a
 * time drives a printer, as one board holds its own memory. With `wait` false, a printer another
 * tab is driving is skipped and the result is null.
 */
async function cycle(deviceId: string, data: object, wait: boolean): Promise<{ status: string; receipts: AcceptedReceipt[] } | null> {
  return navigator.locks.request("virtual-printer-" + deviceId, { ifAvailable: !wait }, async (lock) => {
    if (!lock) return null;
    const result = await request({ ...data, printer: identityOf(deviceId) });
    // The cycle owns the session; the paper state may have changed while it ran.
    updatePrinter(deviceId, { sessionToken: result.printer.sessionToken, grant: result.printer.grant, status: result.status });
    return { status: result.status, receipts: result.receipts };
  });
}

function withAccepted(current: ShownReceipt[], deviceId: string, accepted: AcceptedReceipt[]) {
  const shown = accepted.map((receipt) => ({ ...receipt, id: crypto.randomUUID(), deviceId })).reverse();
  return [...shown, ...current].slice(0, 30);
}

/** The link in a slip's QR code, so a claim or invitation can be opened on this computer. */
async function slipLink(paper: Blob): Promise<string> {
  const bitmap = await createImageBitmap(paper);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.drawImage(bitmap, 0, 0);
  const code = jsQR(context.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height);
  bitmap.close();
  return code && /^https?:\/\//.test(code.data) ? code.data : "";
}

function Paper({ receipt }: { receipt: ShownReceipt }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const image = "png" in receipt.paper ? "data:image/png;base64," + receipt.paper.png : "";
  useEffect(() => {
    if (!image || !receipt.visible) return;
    let active = true;
    fetch(image)
      .then((response) => response.blob())
      .then(slipLink)
      .then((found) => active && setLink(found))
      .catch((cause) => active && setError((cause as Error).message));
    return () => {
      active = false;
    };
  }, [image, receipt.visible]);
  return (
    <article>
      <p>{receipt.outcome} · {receipt.acceptedBytes.toLocaleString()} / {receipt.expectedBytes.toLocaleString()} bytes</p>
      {!receipt.visible && <p>Waiting for paper or lid closure.</p>}
      {"error" in receipt.paper && <p role="alert">{receipt.paper.error}</p>}
      {error && <p role="alert">{error}</p>}
      {receipt.visible && "png" in receipt.paper && (
        <>
          <a href={image} download={`receipt-${receipt.id.slice(0, 8)}.png`}>
            <img alt="Virtual receipt" src={image} />
          </a>
          {link && <p><a href={link}>Open the link on this receipt</a></p>}
          <small>Native text uses an approximate font. {receipt.paper.cuts.length ? "Cut at row " + receipt.paper.cuts.join(",") : "No cut received"}</small>
        </>
      )}
    </article>
  );
}

export function PrinterStation() {
  const printers = useSyncExternalStore(subscribe, readPrinters, () => noPrinters);
  const [chosen, choose] = useState("");
  const selected = printers.some((p) => p.deviceId === chosen) ? chosen : (printers[0]?.deviceId ?? "");
  const printer = printers.find((p) => p.deviceId === selected);
  const [receipts, setReceipts] = useState<ShownReceipt[]>([]);
  const [online, setOnline] = useState(true);
  const [fault, setFault] = useState<Fault>("normal");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const claimRequest = useRef<{ printer: string; id: string } | null>(null);

  useEffect(() => {
    if (!selected || !online) return;
    let active = true;
    async function tick() {
      try {
        const result = await cycle(selected, { action: "tick", fault }, false);
        if (!active || !result) return;
        setReceipts((current) => withAccepted(current, selected, result.receipts));
        if (fault !== "normal" && ["Acknowledgment request dropped", "Acknowledgment response lost", "Transfer interrupted"].includes(result.status))
          setFault("normal");
        setError("");
      } catch (cause) {
        if (active) setError((cause as Error).message);
      }
    }
    void tick();
    const timer = setInterval(tick, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selected, online, fault]);

  async function act(work: () => Promise<string | undefined>) {
    setBusy(true);
    setError("");
    try {
      setMessage((await work()) ?? "");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const startPrinter = () =>
    act(async () => {
      const { printer: started } = await request({ action: "start" });
      savePrinter({ ...started, status: "Ready" });
      choose(started.deviceId);
      setOnline(true);
      return "Printer started";
    });
  const queue = (fixture: string) =>
    act(async () => (await request({ action: "print", printer: identityOf(selected), fixture })).status);
  const runAndShow = (data: object) =>
    act(async () => {
      const result = await cycle(selected, data, true);
      if (!result) return undefined;
      setReceipts((current) => withAccepted(current, selected, result.receipts));
      return result.status;
    });
  const requestClaimSlip = () =>
    act(async () => {
      if (claimRequest.current?.printer !== selected) claimRequest.current = { printer: selected, id: crypto.randomUUID() };
      const result = await cycle(selected, { action: "claim", requestId: claimRequest.current.id }, true);
      if (result?.status === "Claim receipt requested" || result?.status === "Printer already claimed") claimRequest.current = null;
      return result?.status;
    });
  function changePaper(paperState: PaperState) {
    updatePrinter(selected, { paperState });
    // Closing the lid or adding paper releases the slips the printer was holding.
    if (paperState === "ready")
      setReceipts((current) => current.map((receipt) => (receipt.deviceId === selected ? { ...receipt, visible: true } : receipt)));
  }

  return (
    <main className={styles.station}>
      <header>
        <h1>Virtual printers</h1>
        <button disabled={busy} onClick={startPrinter}>Start printer</button>
      </header>
      {printer && (
        <section>
          <label>
            Printer{" "}
            <select value={selected} onChange={(e) => { choose(e.target.value); setFault("normal"); }}>
              {printers.map((p, i) => (
                <option key={p.deviceId} value={p.deviceId}>Printer {i + 1} · {p.deviceId.slice(0, 8)}</option>
              ))}
            </select>
          </label>
          <button aria-pressed={!online} onClick={() => setOnline(!online)}>{online ? "Pause polling" : "Resume polling"}</button>
          <p role="status">{online ? printer.status : "Paused"} {message && "· " + message}</p>
          <button disabled={busy} onClick={() => queue("bands")}>Print eight bands</button>
          <button disabled={busy} onClick={() => queue("qr")}>Print QR receipt</button>
          <button disabled={busy} onClick={requestClaimSlip}>Print claim receipt</button>
          <details>
            <summary>Printer conditions</summary>
            <button disabled={busy} onClick={() => runAndShow({ action: "reset-ownership" })}>Hold the button 30 seconds</button>
            <button disabled={busy} onClick={() => queue("short")}>Queue short receipt</button>
            <button disabled={busy} onClick={() => queue("expiring")}>Queue 60-second receipt</button>
            <br />
            <label>
              Printer state{" "}
              <select value={printer.paperState} onChange={(e) => changePaper(e.target.value as PaperState)}>
                <option value="ready">Ready</option>
                <option value="open">Lid open</option>
                <option value="empty">Out of paper</option>
                <option value="disconnected">USB disconnected</option>
              </select>
            </label>
            <label>
              Next delivery{" "}
              <select value={fault} onChange={(e) => setFault(e.target.value as Fault)}>
                <option value="normal">Normal delivery</option>
                <option value="disconnect">Disconnect after 14,336 bytes</option>
                <option value="drop-request">Drop acknowledgment request</option>
                <option value="drop-response">Lose acknowledgment response</option>
              </select>
            </label>
          </details>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {receipts.filter((r) => r.deviceId === selected).map((r) => <Paper key={r.id} receipt={r} />)}
    </main>
  );
}
