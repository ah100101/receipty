"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import styles from "./station.module.css";

const api = "/dev/printers/api";
type Printer = { id: string, status: string, paper_state: string };
type Receipt = { id: string, device_id: string, expected_bytes: number, accepted: number, visible: boolean, outcome: string };
async function request(data?: object) {
  const response = await fetch(api, data ? { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(data) } : { cache: "no-store" });
  if (!response.ok) throw new Error(`Printer request failed (HTTP ${response.status}). Check the deployment or local service logs.`);
  return response.json();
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
function Paper({ receipt }: { receipt: Receipt }) {
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [cuts, setCuts] = useState("");
  const [link, setLink] = useState("");
  useEffect(() => {
    if (!receipt.visible) return;
    let active = true, image = "";
    const controller = new AbortController();
    (async () => {
      const response = await fetch(api + "?receipt=" + receipt.id, { signal: controller.signal });
      if (!response.ok) throw new Error(response.status === 422 ? (await response.json()).error : "Paper image unavailable");
      const paper = await response.blob();
      image = URL.createObjectURL(paper);
      if (active) { setUrl(image); setCuts(response.headers.get("x-paper-cuts") || ""); }
      else URL.revokeObjectURL(image);
      const found = await slipLink(paper);
      if (active) setLink(found);
    })().catch(e => { if (active) setError(String(e.message)); });
    return () => { active = false; controller.abort(); if (image) URL.revokeObjectURL(image); };
  }, [receipt.id, receipt.visible]);
  return <article><p>{receipt.outcome} · {receipt.accepted.toLocaleString()} / {receipt.expected_bytes.toLocaleString()} bytes</p>
    {!receipt.visible && <p>Waiting for paper or lid closure.</p>}{error && <p role="alert">{error}</p>}{url && <><a href={url} download={`receipt-${receipt.id}.png`}><img alt="Virtual receipt" src={url}/></a>
    {link && <p><a href={link}>Open the link on this slip</a></p>}
    <small>Native text uses an approximate font. {cuts ? "Cut at row " + cuts : "No cut received"}</small></>}</article>;
}
export function PrinterStation() {
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [selected, select] = useState("");
  const [online, setOnline] = useState(true);
  const [fault, setFault] = useState("normal");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const claimRequest = useRef<{ printer: string; id: string } | null>(null);
  const refresh = useCallback(async () => {
    const state = await request();
    setPrinters(state.printers); setReceipts(state.receipts);
    select(current => current || state.printers[0]?.id || "");
  }, []);
  useEffect(() => {
    let active = true;
    request().then(state => {
      if (!active) return;
      setPrinters(state.printers); setReceipts(state.receipts);
      select(current => current || state.printers[0]?.id || "");
    }).catch(e => setError(e.message));
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!selected || !online) return;
    let active = true;
    async function tick() {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const { status } = await request({ action: "tick", id: selected, fault });
        if (active) {
          if (fault !== "normal" && ["Acknowledgment request dropped", "Acknowledgment response lost", "Transfer interrupted"].includes(status)) setFault("normal");
          await refresh();
          setError("");
        }
      } catch (e) { if (active) setError((e as Error).message); }
      finally { inFlight.current = false; }
    }
    void tick();
    const timer = setInterval(tick, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [selected, online, fault, refresh]);
  async function action(data: object) {
    setBusy(true); setError("");
    try {
      const result = await request(data);
      if (result.id) { select(result.id); setOnline(true); }
      setMessage(result.status || "");
      await refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <main className={styles.station}><header><h1>Virtual printers</h1>
    <button disabled={busy} onClick={() => action({ action: "start" })}>Start printer</button></header>
    {printers.length > 0 && <section><label>Printer <select value={selected} onChange={e => { select(e.target.value); setFault("normal"); }}>
      {printers.map((p,i) => <option key={p.id} value={p.id}>Printer {i+1} · {p.id.slice(0,8)}</option>)}</select></label>
      <button aria-pressed={!online} onClick={() => setOnline(!online)}>{online ? "Pause polling" : "Resume polling"}</button>
      <p role="status">{online ? printers.find(p => p.id === selected)?.status : "Paused"} {message && "· " + message}</p>
      <button disabled={busy} onClick={() => action({ action:"print", id:selected, fixture:"bands" })}>Print eight bands</button>
      <button disabled={busy} onClick={() => action({ action:"print", id:selected, fixture:"qr" })}>Print QR receipt</button>
      <button disabled={busy} onClick={async () => {
        if (claimRequest.current?.printer !== selected) claimRequest.current = { printer: selected, id: crypto.randomUUID() };
        setBusy(true); setError("");
        try {
          const { status } = await request({ action: "claim", id: selected, requestId: claimRequest.current.id });
          if (status === "Claim slip requested" || status === "Printer already claimed") claimRequest.current = null;
          setMessage(status);
        } catch (cause) { setError((cause as Error).message); }
        finally { setBusy(false); }
      }}>Print claim slip</button>
      <details><summary>Printer conditions</summary>
        <button disabled={busy} onClick={() => action({ action:"reset-ownership", id:selected })}>Hold the button 30 seconds</button>
        <button disabled={busy} onClick={() => action({ action:"print", id:selected, fixture:"short" })}>Queue short slip</button>
        <button disabled={busy} onClick={() => action({ action:"print", id:selected, fixture:"expiring" })}>Queue 60-second slip</button>
        <br/><label>Printer state <select value={printers.find(p => p.id === selected)?.paper_state}
        onChange={e => action({ action: "paper", id: selected, state: e.target.value })}>
        <option value="ready">Ready</option><option value="open">Lid open</option>
        <option value="empty">Out of paper</option><option value="disconnected">USB disconnected</option>
      </select></label><label>Next delivery <select value={fault} onChange={e => setFault(e.target.value)}>
        <option value="normal">Normal delivery</option><option value="disconnect">Disconnect after 14,336 bytes</option>
        <option value="drop-request">Drop acknowledgment request</option><option value="drop-response">Lose acknowledgment response</option>
      </select></label></details></section>}
    {error && <p role="alert">{error}</p>}
    {receipts.filter(r => r.device_id === selected).map(r => <Paper key={r.id} receipt={r}/>)}
  </main>;
}
