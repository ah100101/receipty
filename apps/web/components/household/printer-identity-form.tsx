"use client";
import { useState } from "react";
import { Shuffle, Check } from "lucide-react";
import { PrinterHero, PrinterTile } from "./identity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { finishWelcomeAction, savePrinterIdentityAction } from "@/lib/household/actions";
import {
  maximumPrinterNameCharacters,
  maximumVoiceCharacters,
  printerColors,
  printerIcons,
  printerNameIdeas,
  type PrinterIdentity,
} from "@/lib/household/printer-identity";
import { welcomeSlipLines } from "@/lib/household/welcome-slip";
import { StatusLine } from "./common";
import { useOperation } from "./use-operation";

/**
 * Edits a printer's name, colour, icon and voice. Settings save in place. The welcome step, right
 * after claiming, shows the printer and its first slip as they change, then opens the printer.
 */
export function PrinterIdentityForm({
  printerId,
  identity,
  otherPrinterNames,
  nameLabel,
  editVoice,
  welcome = false,
}: {
  printerId: string;
  identity: PrinterIdentity;
  /** The person's other printers, so a suggested name is not one they already use. */
  otherPrinterNames: string[];
  nameLabel: string;
  editVoice: boolean;
  welcome?: boolean;
}) {
  const save = useOperation();
  const skip = useOperation();
  const [saved, setSaved] = useState(identity);
  const [name, setName] = useState(identity.name);
  const [color, setColor] = useState(identity.color);
  const [icon, setIcon] = useState(identity.icon);
  const [voice, setVoice] = useState(identity.voice);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  // "Printer updated" shows until the next change, so it never sits beside changes not yet saved.
  const [updated, setUpdated] = useState(false);
  function shuffleName() {
    const existing = new Set([name, ...otherPrinterNames].map((value) => value.toLowerCase()));
    const pool = printerNameIdeas.filter((value) => !existing.has(value));
    const unused = pool.filter((value) => !suggestions.includes(value));
    const choices = unused.length ? unused : pool;
    const idea = choices.length
      ? choices[Math.floor(Math.random() * choices.length)]
      : printerNameIdeas[Math.floor(Math.random() * printerNameIdeas.length)] + " " + (suggestions.length + 1);
    setSuggestions(unused.length ? [...suggestions, idea] : [idea]);
    setName(idea);
    setUpdated(false);
    setAnnouncement("Suggested name: " + idea);
  }
  const normalizedName = name.trim().toLowerCase();
  // The preview keeps the saved name while the field is empty.
  const shownPrinter = { name: normalizedName || saved.name, color, icon };
  async function finishWelcome(chosen: PrinterIdentity | null) {
    const refusal = await finishWelcomeAction(printerId, chosen);
    // A finished step opens the printer, so reaching this line means it was refused.
    throw new Error(refusal.reason);
  }
  const form = (
    <form
      className={welcome ? "identity-form printer-accent" : "identity-form"}
      data-color={welcome ? color : undefined}
      // Every field's change bubbles up to here.
      onChange={() => setUpdated(false)}
      onSubmit={(event) => {
        event.preventDefault();
        save.run(async () => {
          if (!normalizedName) throw new Error("Name the printer.");
          const next = { name: normalizedName, color, icon, voice: voice.trim() };
          if (welcome) return finishWelcome(next);
          setUpdated(false);
          const refusal = await savePrinterIdentityAction(printerId, next);
          if (refusal) throw new Error(refusal.reason);
          setName(normalizedName);
          setSaved(next);
          setUpdated(true);
        });
      }}
    >
      {welcome && <PrinterHero printer={shownPrinter} />}
      <div className="identity-editor">
        {!welcome && <PrinterTile printer={{ color, icon }} size={40} />}
        <div className="identity-name">
          <label htmlFor="printer-name">{nameLabel}</label>
          <div className="name-input">
            <Input
              id="printer-name"
              name="printerName"
              required
              autoComplete="off"
              maxLength={maximumPrinterNameCharacters}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="button"
              variant="ghost"
              className="shuffle-name"
              aria-label="Shuffle name"
              title="Shuffle name"
              onClick={shuffleName}
            >
              <Shuffle aria-hidden="true" />
              Shuffle
            </Button>
          </div>
        </div>
      </div>
      {/* Says which name Shuffle chose to people who cannot see the field change. */}
      <span className="sr-only" role="status">
        {announcement}
      </span>
      <div className="identity-fields">
        <fieldset className="identity-choices">
          <legend>Printer colour</legend>
          <div className="palette">
            {printerColors.map((value) => (
              <label key={value} title={value}>
                <input
                  type="radio"
                  name="color"
                  value={value}
                  checked={color === value}
                  onChange={() => setColor(value)}
                  aria-label={value}
                />
                <span className="color-swatch" data-color={value}>
                  {color === value && <Check aria-hidden="true" />}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="identity-choices">
          <legend>Pixel icon</legend>
          <div className="palette">
            {printerIcons.map((value) => (
              <label key={value} title={value}>
                <input
                  type="radio"
                  name="icon"
                  value={value}
                  checked={icon === value}
                  onChange={() => setIcon(value)}
                  aria-label={value}
                />
                <PrinterTile printer={{ color, icon: value }} size={28} />
              </label>
            ))}
          </div>
        </fieldset>
        {editVoice && (
          <label className="field">
            Agent voice
            <Textarea
              name="persona"
              autoComplete="off"
              maxLength={maximumVoiceCharacters}
              placeholder="Thoughtful, with a soft spot for recipes…"
              value={voice}
              onChange={(event) => setVoice(event.target.value)}
            />
          </label>
        )}
      </div>
      <div className="actions">
        <Button type="submit" pending={save.pending} disabled={skip.pending}>
          {welcome ? "Save and continue" : "Save changes"}
        </Button>
        {welcome && (
          <Button
            type="button"
            variant="link"
            pending={skip.pending}
            disabled={save.pending}
            onClick={() => skip.run(() => finishWelcome(null))}
          >
            Skip for now
          </Button>
        )}
      </div>
      {!welcome && <StatusLine message={updated ? "Printer updated" : ""} />}
      {save.feedback}
      {skip.feedback}
    </form>
  );
  if (!welcome) return form;
  const slip = welcomeSlipLines(shownPrinter.name);
  return (
    <>
      {form}
      <section className="welcome-slip workspace-aside" aria-labelledby="welcome-slip-title">
        <h2 id="welcome-slip-title">First slip</h2>
        <article className="slip" data-theme="message">
          <header>
            <strong>{slip.heading}</strong>
            <PrinterTile printer={shownPrinter} size={20} />
          </header>
          <p className="paper-caption">{slip.caption}</p>
          <p className="paper-text">{slip.text}</p>
        </article>
        <p className="text-meta">Prints when you save or skip.</p>
      </section>
    </>
  );
}
