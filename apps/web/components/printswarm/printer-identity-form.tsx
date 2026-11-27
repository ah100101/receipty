"use client";
import { useState } from "react";
import { Shuffle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PrinterTile } from "./identity";
import { Disclosure } from "./disclosure";
import type { Printer } from "@/lib/prototype/fixtures";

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
const colors = ["blue", "amber", "green", "violet", "teal", "rose", "olive", "slate"];
const icons = ["pip", "biscuit", "lantern", "fig", "folio", "leaf"];

export function PrinterIdentityForm({
  printer,
  printers,
  nameLabel,
  editVoice,
  submitLabel,
  onSave,
  skip,
}: {
  printer: Printer;
  printers: Printer[];
  nameLabel: string;
  editVoice: boolean;
  submitLabel: string;
  onSave: (identity: Pick<Printer, "name" | "icon" | "color" | "voice">) => void;
  skip?: React.ReactNode;
}) {
  const [name, setName] = useState(printer.name);
  const [color, setColor] = useState(printer.color);
  const [icon, setIcon] = useState(printer.icon);
  const [voice, setVoice] = useState(printer.voice);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  function shuffleName() {
    const existing = new Set(
      [name, ...printers.map((p) => p.name)].map((value) => value.toLowerCase()),
    );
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
    normalizedName !== printer.name ||
    color !== printer.color ||
    icon !== printer.icon ||
    voice !== printer.voice;
  return (
    <form
      className="identity-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!normalizedName) return;
        setName(normalizedName);
        onSave({ name: normalizedName, color, icon, voice });
      }}
    >
      <div className="identity-editor">
        <PrinterTile printer={{ ...printer, color, icon }} size={40} />
        <div className="identity-name">
          <label htmlFor="printer-name">{nameLabel}</label>
          <div className="name-input">
            <Input
              id="printer-name"
              name="printerName"
              required
              autoComplete="off"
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
      <Disclosure title={editVoice ? "Appearance and voice" : "Appearance"}>
        <fieldset className="identity-choices">
          <legend>Printer colour</legend>
          <div className="palette">
            {colors.map((value) => (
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
            {icons.map((value) => (
              <label key={value} title={value}>
                <input
                  type="radio"
                  name="icon"
                  value={value}
                  checked={icon === value}
                  onChange={() => setIcon(value)}
                  aria-label={value}
                />
                <PrinterTile printer={{ ...printer, color, icon: value }} size={28} />
              </label>
            ))}
          </div>
        </fieldset>
        {editVoice && (
          <label className="field">
            Agent voice
            <Textarea
              name="persona"
              value={voice}
              onChange={(event) => setVoice(event.target.value)}
            />
          </label>
        )}
      </Disclosure>
      <div className="actions">
        <Button type="submit" disabled={!normalizedName || (!skip && !changed)}>
          {submitLabel}
        </Button>
        {skip}
      </div>
    </form>
  );
}
