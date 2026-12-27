"use client";
import { Choice } from "./common";
import { PrinterName, PrinterTile } from "./identity";
import type { MessageAudience } from "@receipty/shared/message-audience";

export type GroupRecipientPrinter = {
  id: string;
  name: string;
  icon: string;
  color: string;
  memberUserIds: string[];
};

export type GroupRecipientPerson = {
  userId: string;
  name: string;
};

export type ResolvedGroupRecipientSelection<TPrinter extends GroupRecipientPrinter = GroupRecipientPrinter> = {
  isEveryone: boolean;
  isPrinters: boolean;
  person: GroupRecipientPerson | undefined;
  personUnavailable: boolean;
  selectedPrinters: TPrinter[];
  label: string;
  audience: MessageAudience;
};

/**
 * Resolves the active group recipient state without ever falling back to Everyone when a previously
 * chosen person or printer leaves the group.
 */
export function resolveGroupRecipientSelection<TPrinter extends GroupRecipientPrinter>({
  groupName,
  printers,
  people,
  recipients,
  chosenPrinterIds,
  fixedRecipient,
}: {
  groupName: string;
  printers: readonly TPrinter[];
  people: readonly GroupRecipientPerson[];
  recipients: string;
  chosenPrinterIds: readonly string[];
  fixedRecipient?: GroupRecipientPerson;
}): ResolvedGroupRecipientSelection<TPrinter> {
  const isEveryone = !fixedRecipient && recipients === "everyone";
  const isPrinters = !fixedRecipient && recipients === "printers";
  const person =
    fixedRecipient ?? (!isEveryone && !isPrinters ? people.find((candidate) => candidate.userId === recipients) : undefined);
  const personUnavailable = !fixedRecipient && !isEveryone && !isPrinters && !person;
  const selectedPrinters = isEveryone
    ? [...printers]
    : isPrinters
      ? printers.filter((printer) => chosenPrinterIds.includes(printer.id))
      : person
        ? printers.filter((printer) => printer.memberUserIds.includes(person.userId))
        : [];
  const label = person
    ? person.name
    : isPrinters
      ? selectedPrinters.map((printer) => printer.name).join(", ")
      : isEveryone
        ? groupName
        : "";
  const audience: MessageAudience = person
    ? { kind: "person", userId: person.userId }
    : isEveryone
      ? { kind: "everyone" }
      : { kind: "printers", printerIds: selectedPrinters.map((printer) => printer.id) };

  return { isEveryone, isPrinters, person, personUnavailable, selectedPrinters, label, audience };
}

/** Shared Recipients dropdown and printer subset checklist used by the group composer, Camera, and Photo Booth. */
export function GroupRecipientFields({
  groupName,
  printers,
  people,
  recipients,
  chosenPrinterIds,
  personUnavailable,
  onRecipientsChange,
  onChosenPrinterIdsChange,
}: {
  groupName: string;
  printers: readonly GroupRecipientPrinter[];
  people: readonly GroupRecipientPerson[];
  recipients: string;
  chosenPrinterIds: readonly string[];
  personUnavailable: boolean;
  onRecipientsChange: (value: string) => void;
  onChosenPrinterIdsChange: (updater: (current: string[]) => string[]) => void;
}) {
  return (
    <div>
      <Choice
        label="Recipients"
        value={personUnavailable ? "" : recipients}
        onChange={(value) => {
          if (value) onRecipientsChange(value);
        }}
      >
        {personUnavailable && (
          <option value="" disabled>
            Choose recipients…
          </option>
        )}
        <option value="everyone">Everyone in {groupName}</option>
        <option value="printers">Choose printers…</option>
        {people.length > 0 && (
          <optgroup label="People">
            {people.map((candidate) => (
              <option key={candidate.userId} value={candidate.userId}>
                {candidate.name}
              </option>
            ))}
          </optgroup>
        )}
      </Choice>
      {recipients === "printers" && (
        <fieldset className="printer-checklist">
          <legend className="sr-only">Choose printers</legend>
          {printers.map((printer) => (
            <label key={printer.id}>
              <PrinterTile printer={printer} />
              <span>
                <PrinterName name={printer.name} />
              </span>
              <input
                type="checkbox"
                aria-label={printer.name}
                checked={chosenPrinterIds.includes(printer.id)}
                onChange={(event) =>
                  onChosenPrinterIdsChange((current) =>
                    event.target.checked ? [...current, printer.id] : current.filter((id) => id !== printer.id),
                  )
                }
              />
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
