import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import type { PrintDocument } from "@receipty/shared/print-document";
import { PaperSlip } from "@/components/household/paper-slip";
import { VercelMark, vercelDeployUrl } from "@/components/household/site-frame";
import styles from "./docs.module.css";

export function DeployWithVercelCard() {
  return (
    <section className={styles.deployCard} aria-label="One-click deploy on Vercel">
      <div className={styles.deployCopy}>
        <p className={styles.calloutTitle}>One-click deploy on Vercel</p>
        <p className={styles.calloutBody}>
          Clones Receipty into your GitHub account, attaches Neon Postgres and a private Vercel Blob store, runs
          database migrations during the first build, and deploys both the web app and the agent service (built on{" "}
          <a href="https://eve.dev/docs" className={styles.externalLink} target="_blank" rel="noopener noreferrer">
            <span>Eve</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          ). You only enter <code>BETTER_AUTH_SECRET</code> and a monthly AI allowance (pre-filled to <code>5</code>).
        </p>
      </div>
      <a className={styles.deployButton} href={vercelDeployUrl} target="_blank" rel="noopener noreferrer">
        <VercelMark />
        <span>Deploy with Vercel</span>
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </section>
  );
}

export function DocCallout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className={styles.callout}>
      <p className={styles.calloutTitle}>{title}</p>
      <div className={styles.calloutBody}>{children}</div>
    </aside>
  );
}

export function DocSlipExample({ document, caption }: { document: PrintDocument; caption?: string }) {
  return (
    <figure className={styles.slipStage}>
      <div className={styles.slipFrame}>
        <PaperSlip printer={null} document={document} />
      </div>
      {caption && <figcaption className={styles.diagramCaption}>{caption}</figcaption>}
    </figure>
  );
}

export function Esp32BoardDiagram() {
  return (
    <figure className={styles.diagramCard}>
      <svg
        viewBox="0 0 560 220"
        className={styles.diagramSvg}
        role="img"
        aria-label="Freenove ESP32-S3-WROOM Board Lite held with the metal shield up and both USB-C ports facing you: left port connects to the printer, right port connects to 5V power or your computer for flashing, and BOOT is the button above the right port."
      >
        {/* Board outline */}
        <rect
          x="150"
          y="20"
          width="210"
          height="136"
          rx="10"
          fill="var(--paper-deep)"
          stroke="var(--ink)"
          strokeWidth="2"
        />

        {/* Header pin rows */}
        {[34, 48, 62, 76, 90, 104, 118, 132].map((y) => (
          <g key={y}>
            <rect x="160" y={y} width="5" height="5" rx="1" fill="var(--ink-muted)" />
            <rect x="345" y={y} width="5" height="5" rx="1" fill="var(--ink-muted)" />
          </g>
        ))}

        {/* Metal ESP32-S3 shield */}
        <rect
          x="182"
          y="30"
          width="146"
          height="50"
          rx="4"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.5"
        />
        <text
          x="255"
          y="60"
          textAnchor="middle"
          fill="var(--ink)"
          fontFamily="var(--paper-family), monospace"
          fontSize="14"
          fontWeight="600"
        >
          ESP32-S3
        </text>

        {/* RST button (left) */}
        <rect
          x="196"
          y="96"
          width="24"
          height="22"
          rx="3"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.5"
        />
        <circle cx="208" cy="107" r="4" fill="var(--ink-muted)" />
        <text
          x="208"
          y="132"
          textAnchor="middle"
          fill="var(--ink-muted)"
          fontFamily="var(--paper-family), monospace"
          fontSize="10"
        >
          RST
        </text>

        {/* BOOT button (right, highlighted) */}
        <rect
          x="290"
          y="94"
          width="26"
          height="26"
          rx="4"
          fill="var(--ink)"
        />
        <rect x="298" y="102" width="10" height="10" rx="2" fill="var(--ink-inverse)" />

        {/* BOOT callout pointer */}
        <line x1="324" y1="107" x2="392" y2="107" stroke="var(--ink)" strokeWidth="2" />
        <polygon points="324,107 334,101 334,113" fill="var(--ink)" />
        <rect x="398" y="92" width="128" height="30" rx="15" fill="var(--ink)" />
        <text
          x="462"
          y="112"
          textAnchor="middle"
          fill="var(--ink-inverse)"
          fontFamily="var(--paper-family), monospace"
          fontSize="13"
          fontWeight="600"
        >
          BOOT (GPIO0)
        </text>

        {/* Left USB-C port (Printer) */}
        <rect
          x="184"
          y="148"
          width="48"
          height="16"
          rx="3"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="2"
        />
        {/* Right USB-C port (Power / Flash) */}
        <rect
          x="278"
          y="148"
          width="48"
          height="16"
          rx="3"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="2"
        />

        {/* Port labels */}
        <line x1="208" y1="168" x2="208" y2="182" stroke="var(--line-strong)" strokeWidth="1.5" />
        <text
          x="194"
          y="197"
          textAnchor="middle"
          fill="var(--ink)"
          fontFamily="var(--screen-family), sans-serif"
          fontSize="12"
          fontWeight="600"
        >
          Printer (left)
        </text>
        <text
          x="194"
          y="212"
          textAnchor="middle"
          fill="var(--ink-muted)"
          fontFamily="var(--screen-family), sans-serif"
          fontSize="10.5"
        >
          USB-C to USB-B
        </text>

        <line x1="302" y1="168" x2="302" y2="182" stroke="var(--line-strong)" strokeWidth="1.5" />
        <text
          x="316"
          y="197"
          textAnchor="middle"
          fill="var(--ink)"
          fontFamily="var(--screen-family), sans-serif"
          fontSize="12"
          fontWeight="600"
        >
          Power (right)
        </text>
        <text
          x="316"
          y="212"
          textAnchor="middle"
          fill="var(--ink-muted)"
          fontFamily="var(--screen-family), sans-serif"
          fontSize="10.5"
        >
          5 V charger or flash
        </text>
      </svg>
      <figcaption className={styles.diagramCaption}>
        Hold the Freenove ESP32-S3-WROOM Board Lite with the metal shield facing up and both USB-C sockets toward you.
        The left port drives the printer over USB-OTG; the right port takes 5 V power and connects to your computer for flashing.
      </figcaption>
    </figure>
  );
}

export function ArchitectureDiagram() {
  return (
    <figure className={styles.diagramCard}>
      <svg
        viewBox="0 0 680 284"
        className={styles.diagramSvg}
        role="img"
        aria-label="Receipty architecture: an 80 mm USB receipt printer connects to an ESP32-S3 bridge, which polls a Vercel Next.js web app over outbound HTTPS. The web app connects to Postgres, private Vercel Blob storage, and the agent service built on Eve."
      >
        <defs>
          <marker
            id="docs-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 1 1 L 9 5 L 1 9 z" fill="var(--ink-muted)" />
          </marker>
        </defs>

        {/* Hardware column */}
        <rect x="16" y="28" width="164" height="84" rx="12" fill="var(--paper-deep)" stroke="var(--line-strong)" strokeWidth="1.5" />
        <text x="98" y="56" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="13" fontWeight="600">
          80 mm USB printer
        </text>
        <text x="98" y="76" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="11">
          ESC/POS + auto cut
        </text>
        <text x="98" y="95" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          Own 24 V supply
        </text>

        <line x1="98" y1="154" x2="98" y2="116" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#docs-arrow)" />
        <text x="108" y="138" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="10">
          USB bulk OUT
        </text>

        <rect x="16" y="156" width="164" height="104" rx="12" fill="var(--paper-deep)" stroke="var(--ink)" strokeWidth="1.5" />
        <text x="98" y="184" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="13" fontWeight="600">
          ESP32-S3 bridge
        </text>
        <text x="98" y="204" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="11">
          P-256 key in flash
        </text>
        <text x="98" y="223" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          Wi-Fi captive setup
        </text>
        <text x="98" y="241" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          Outbound HTTPS only
        </text>

        {/* Outbound HTTPS arrow */}
        <line x1="184" y1="204" x2="244" y2="164" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#docs-arrow)" />
        <text x="206" y="156" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="10">
          HTTPS poll
        </text>

        {/* Web app center */}
        <rect x="248" y="42" width="184" height="200" rx="14" fill="var(--surface)" stroke="var(--ink)" strokeWidth="2" />
        <text x="340" y="72" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="14" fontWeight="600">
          Next.js web app
        </text>
        <text x="340" y="92" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="11">
          Vercel · apps/web
        </text>
        <line x1="268" y1="108" x2="412" y2="108" stroke="var(--line)" strokeDasharray="4 4" />
        <text x="270" y="130" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="12">
          · Web UI & Web Push
        </text>
        <text x="270" y="152" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="12">
          · Better Auth passkeys
        </text>
        <text x="270" y="174" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="12">
          · Receipt raster renderer
        </text>
        <text x="270" y="196" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="12">
          · Device, REST & MCP APIs
        </text>
        <text x="340" y="224" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="10">
          OIDC service binding
        </text>

        {/* Right arrows */}
        <line x1="436" y1="78" x2="486" y2="58" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#docs-arrow)" />
        <line x1="436" y1="142" x2="486" y2="142" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#docs-arrow)" />
        <line x1="436" y1="206" x2="486" y2="226" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#docs-arrow)" />

        {/* Backing services column */}
        <rect x="490" y="20" width="174" height="72" rx="12" fill="var(--paper-deep)" stroke="var(--line-strong)" strokeWidth="1.5" />
        <text x="577" y="47" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="13" fontWeight="600">
          Postgres
        </text>
        <text x="577" y="67" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          Jobs, keys, groups, lists
        </text>

        <rect x="490" y="106" width="174" height="72" rx="12" fill="var(--paper-deep)" stroke="var(--line-strong)" strokeWidth="1.5" />
        <text x="577" y="133" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="13" fontWeight="600">
          Vercel Blob (private)
        </text>
        <text x="577" y="153" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          Photos, booth, agent memory
        </text>

        <rect x="490" y="192" width="174" height="76" rx="12" fill="var(--paper-deep)" stroke="var(--ink)" strokeWidth="1.5" />
        <text x="577" y="218" textAnchor="middle" fill="var(--ink)" fontFamily="var(--screen-family), sans-serif" fontSize="13" fontWeight="600">
          Agent service (Eve)
        </text>
        <text x="577" y="237" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--paper-family), monospace" fontSize="11">
          vercel.ts · agent/
        </text>
        <text x="577" y="255" textAnchor="middle" fill="var(--ink-muted)" fontFamily="var(--screen-family), sans-serif" fontSize="11">
          AI Gateway, sandbox, cron
        </text>
      </svg>
      <figcaption className={styles.diagramCaption}>
        One Vercel project deploys both the Next.js web app and the agent service built on Eve. Printers only ever open
        outbound HTTPS connections, so home routers need no port forwarding.
      </figcaption>
    </figure>
  );
}
