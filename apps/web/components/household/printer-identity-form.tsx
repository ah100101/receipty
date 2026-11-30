"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shuffle, Check } from "lucide-react";
import { PrinterTile } from "@/components/printswarm/identity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { savePrinterIdentityAction } from "@/lib/household/actions";
import {
  maximumPrinterNameCharacters,
  maximumVoiceCharacters,
  printerColors,
  printerIcons,
  type PrinterIdentity,
} from "@/lib/household/printer-identity";
import { useOperation } from "./household-controls";

const nameIdeas = [
  "thimble",
  "cricket",
  "pocket",
  "dumpling",
  "wiggle",
  "sparrow",
  "goose",
  "tater",
  "inkling",
  "marzipan",
  "crumb",
  "pepper",
  "tulip",
  "puddle",
  "walnut",
  "postie",
  "bramble",
  "doodle",
  "peach",
  "waffle",
  "miso",
  "otto",
  "hazel",
  "pickles",
  "sprout",
  "clover",
  "sunday",
  "midge",
  "turnip",
  "juno",
  ...["paper", "honey", "pocket", "little"].flatMap((word) =>
    ["wren", "fox", "bee", "moth", "finch"].map((animal) => word + " " + animal),
  ),
];
/** Edits a printer's name, colour, icon and voice. Used when a printer is first claimed and in its settings. */
export function PrinterIdentityForm({
  printerId,
  identity,
  otherPrinterNames,
  nameLabel,
  editVoice,
  submitLabel,
  continueTo,
}: {
  printerId: string;
  identity: PrinterIdentity;
  /** The person's other printers, so a suggested name is not one they already use. */
  otherPrinterNames: string[];
  nameLabel: string;
  editVoice: boolean;
  submitLabel: string;
  /** Where the welcome step goes next. Settings stay on the page. */
  continueTo?: string;
}) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [saved, setSaved] = useState(identity);
  const [name, setName] = useState(identity.name);
  const [color, setColor] = useState(identity.color);
  const [icon, setIcon] = useState(identity.icon);
  const [voice, setVoice] = useState(identity.voice);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  function shuffleName() {
    const existing = new Set([name, ...otherPrinterNames].map((value) => value.toLowerCase()));
    const pool = nameIdeas.filter((value) => !existing.has(value));
    const unused = pool.filter((value) => !suggestions.includes(value));
    const choices = unused.length ? unused : pool;
    const idea = choices.length
      ? choices[Math.floor(Math.random() * choices.length)]
      : nameIdeas[Math.floor(Math.random() * nameIdeas.length)] + " " + (suggestions.length + 1);
    setSuggestions(unused.length ? [...suggestions, idea] : [idea]);
    setName(idea);
    setAnnouncement("Suggested name: " + idea);
  }
  const normalizedName = name.trim().toLowerCase();
  const changed =
    normalizedName !== saved.name || color !== saved.color || icon !== saved.icon || voice.trim() !== saved.voice;
  return (
    <form
      className="identity-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!normalizedName) return;
        const next = { name: normalizedName, color, icon, voice: voice.trim() };
        run(async () => {
          setAnnouncement("");
          if (!(await savePrinterIdentityAction(printerId, next))) throw new Error("Could not save this printer.");
          setName(normalizedName);
          setSaved(next);
          if (continueTo) router.replace(continueTo);
          else {
            setAnnouncement("Printer updated");
            router.refresh();
          }
        });
      }}
    >
      <div className="identity-editor">
        <PrinterTile printer={{ color, icon }} size={40} />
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
              maxLength={maximumVoiceCharacters}
              placeholder="Thoughtful, with a soft spot for recipes."
              value={voice}
              onChange={(event) => setVoice(event.target.value)}
            />
          </label>
        )}
      </div>
      <div className="actions">
        <Button type="submit" disabled={pending || !normalizedName || (!continueTo && !changed)}>
          {submitLabel}
        </Button>
        {continueTo && (
          <Link className="text-link" href={continueTo}>
            Skip for now
          </Link>
        )}
      </div>
      {feedback}
    </form>
  );
}
