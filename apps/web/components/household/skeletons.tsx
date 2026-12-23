import type { ReactNode } from "react";
import {
  Aperture,
  ArrowUp,
  Bell,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  Flame,
  Heart,
  History,
  ImagePlus,
  KeyRound,
  LogOut,
  Plus,
  Printer as PrinterIcon,
  Settings,
  Shuffle,
  SlidersHorizontal,
  SquarePen,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { printerColors, printerIcons } from "@receipty/shared/printer-identity";
import { PageHeader } from "./page-frame";
import { ChatTranscriptSkeleton, IdentityPlaceholder, TextPlaceholder } from "./placeholders";
import boothStyles from "./booth.module.css";

// Each page's skeleton: the page's own containers, headings, fixed labels and disabled controls,
// with plain --paper-deep blocks strictly for unknown dynamic data (names, counts, saved field
// values, identities and slips) so the page fills in without moving: docs/design.md, "Loading".
// Content is inert, so nothing in it takes focus or reads aloud before the page arrives.

const blankField = { disabled: true, "data-skeleton": "" } as const;

/** `option` is hidden text as wide as the choice usually shown, so the block is the select's width. */
function SelectBlock({ label, option }: { label: string; option: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <NativeSelect {...blankField}>
        <option>{option}</option>
      </NativeSelect>
    </label>
  );
}

/** A closed Disclosure. */
function DisclosureBlock({ title, className = "" }: { title: ReactNode; className?: string }) {
  return (
    <details className={"disclosure " + className}>
      <summary>
        <span>{title}</span>
        <ChevronDown aria-hidden="true" />
      </summary>
    </details>
  );
}

/** A slip still on its way: a block as wide as the slip and as tall as a short one. */
function SlipBlock() {
  return <span className="placeholder slip-placeholder" />;
}

function PhotoPickerBlock({ label, photo }: { label: string; photo: ReactNode }) {
  return (
    <span className="photo-picker">
      <span className="photo-preview">
        {photo}
        <span className="photo-camera">
          <Camera aria-hidden="true" />
        </span>
      </span>
      <span>{label}</span>
    </span>
  );
}

/** The message composer's dock, as the group feed and a person's slips show it. */
function ComposerBlock() {
  return (
    <div className="composer-dock" inert>
      <div>
        <div className="composer">
          <Button variant="ghost" size="icon" disabled aria-label="Add">
            <Plus aria-hidden="true" />
          </Button>
          <Textarea rows={1} disabled placeholder="Write a receipt…" />
          <Button variant="ghost" size="icon" disabled aria-label="Receipt options">
            <SlidersHorizontal aria-hidden="true" />
          </Button>
          <Button size="icon" disabled aria-label="Print">
            <PrinterIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A printer chat's transcript and disabled composer while the thread loads behind the real header. */
export function PrinterChatBodySkeleton() {
  return (
    <div className="agent-workspace" inert>
      <div className="agent-transcript">
        <div className="agent-viewport">
          <div className="agent-messages">
            <ChatTranscriptSkeleton />
          </div>
        </div>
      </div>
      <div className="agent-composer">
        <InputGroup className="agent-input">
          <InputGroupTextarea rows={1} disabled />
          <div className="agent-input-actions">
            <Button variant="ghost" size="icon" disabled aria-label="Add">
              <Plus aria-hidden="true" />
            </Button>
            <Button size="icon" disabled aria-label="Send">
              <ArrowUp aria-hidden="true" />
            </Button>
          </div>
        </InputGroup>
      </div>
    </div>
  );
}

/** A printer's chat: its tile and name, the allowance, Chats, New chat and the prompt. */
export function PrinterChatSkeleton() {
  return (
    <>
      <PageHeader
        icon={<IdentityPlaceholder kind="printer-tile" size={40} />}
        title={
          <span className="font-printer">
            <TextPlaceholder width="5em" />
          </span>
        }
        action={
          <>
            <Button variant="ghost" className="allowance-trigger" disabled aria-label="Monthly allowance">
              <span className="token-amount">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="6" stroke="var(--rule)" strokeWidth="2.5" />
                </svg>
                <TextPlaceholder width="2.5em" />
              </span>
            </Button>
            <Button variant="ghost" size="icon" disabled aria-label="Chats">
              <History aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" disabled aria-label="New chat">
              <SquarePen aria-hidden="true" />
            </Button>
          </>
        }
      />
      <PrinterChatBodySkeleton />
    </>
  );
}

/** A group's feed, or the slips between the reader and one person, with the composer. */
export function FeedSkeleton({ of }: { of: "group" | "person" }) {
  return (
    <>
      <PageHeader
        icon={<IdentityPlaceholder kind={of === "group" ? "mosaic" : "avatar"} />}
        title={<TextPlaceholder width="7em" />}
        action={
          of === "group" && (
            <Button variant="ghost" className="group-settings-link" disabled>
              <Settings aria-hidden="true" />
              <span>Group settings</span>
            </Button>
          )
        }
      />
      <div className="feed-workspace" data-has-slips="true" inert>
        <section className="history-index">
          <div className="history-index-inner">
            <h2>Print history</h2>
            <div>
              {["8em", "11em", "9em"].map((width, index) => (
                // The newest slip sits at the bottom and starts selected.
                <div className="history-row" key={width} data-selected={index === 2 || undefined}>
                  <IdentityPlaceholder kind="avatar" />
                  <span className="history-excerpt">
                    <strong>
                      <TextPlaceholder width="3.5em" />
                    </strong>
                    <span>
                      <TextPlaceholder width={width} />
                    </span>
                  </span>
                  <small>
                    <TextPlaceholder width="3em" />
                  </small>
                </div>
              ))}
            </div>
          </div>
        </section>
        <div className="content feed-history">
          <div className="feed-history-inner">
            {[false, true].map((selected) => (
              <article className="feed-item" data-selected={selected} key={String(selected)}>
                <SlipBlock />
                <div className="feed-caption">
                  <p className="text-meta">
                    <TextPlaceholder width="13em" />
                  </p>
                  <DisclosureBlock className="delivery-details" title={<TextPlaceholder width="5em" />} />
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
      <ComposerBlock />
    </>
  );
}

/** The to-do index: a section of lists, then New list. */
export function TodoIndexSkeleton() {
  return (
    <div className="content todo-content list-index" inert>
      <section>
        <h2>
          <TextPlaceholder width="4.5em" />
        </h2>
        {["11em", "8em"].map((width) => (
          <span className="todo-list-link" key={width}>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="list-progress">
              <circle cx="14" cy="14" r="10" stroke="var(--rule)" strokeWidth="3" />
            </svg>
            <span className="list-preview">
              <strong>
                <TextPlaceholder width="7em" />
              </strong>
              <small>
                <TextPlaceholder width={width} />
              </small>
            </span>
            <span className="open-count">
              <TextPlaceholder width="0.75em" />
            </span>
            <ChevronRight aria-hidden="true" />
          </span>
        ))}
      </section>
      <Button className="new-list-button" disabled>
        <Plus aria-hidden="true" />
        New list
      </Button>
    </div>
  );
}

/** One list: its tools, three tasks and the box that adds them. */
export function TodoListSkeleton() {
  return (
    <>
      <PageHeader
        title={<TextPlaceholder width="7em" />}
        back={{ display: "label", to: { href: "/todo", parent: "To-do" } }}
        action={
          <Button variant="ghost" size="icon" disabled aria-label="List options">
            <Ellipsis aria-hidden="true" />
          </Button>
        }
      />
      <div className="content todo-content task-scroll" inert>
        <div className="list-tools">
          <span className="list-scope">
            <TextPlaceholder width="6em" />
          </span>
          <Button variant="outline" disabled>
            <PrinterIcon aria-hidden="true" />
            Print list
          </Button>
        </div>
        <section>
          <div className="task-summary">
            <h2>
              <TextPlaceholder width="3.5em" />
            </h2>
          </div>
          <ul className="task-list">
            {["10em", "7em", "12em"].map((width) => (
              <li className="task-row" key={width}>
                <span className="task-check">
                  <span />
                </span>
                <span className="task-title">
                  <span>
                    <TextPlaceholder width={width} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="composer-dock task-dock" inert>
        <div className="composer task-composer">
          <Textarea rows={1} disabled placeholder="Add a task…" />
          <Button size="icon" disabled aria-label="Add task">
            <ArrowUp aria-hidden="true" />
          </Button>
        </div>
        <p className="capture-hint">One task per line · #tag optional</p>
      </div>
    </>
  );
}

export function NotesIndexSkeleton() {
  return (
    <div className="content note-content list-index" inert>
      <section>
        <h2>
          <TextPlaceholder width="4.5em" />
        </h2>
        {["12em", "9em"].map((width) => (
          <span className="todo-list-link note-list-link" key={width}>
            <StickyNote size={22} aria-hidden="true" className="note-row-icon" />
            <span className="list-preview">
              <strong>
                <TextPlaceholder width="7em" />
              </strong>
              <small>
                <TextPlaceholder width={width} />
              </small>
            </span>
            <span className="text-meta note-updated">
              <TextPlaceholder width="3.5em" />
            </span>
            <ChevronRight aria-hidden="true" />
          </span>
        ))}
      </section>
      <Button className="new-list-button" disabled>
        <Plus aria-hidden="true" />
        New note
      </Button>
    </div>
  );
}

export function NoteDetailSkeleton() {
  return (
    <>
      <PageHeader
        title="Note"
        back={{ display: "label", to: { href: "/notes", parent: "Notes" } }}
        action={
          <Button variant="ghost" size="icon" disabled aria-label="Note options">
            <Ellipsis aria-hidden="true" />
          </Button>
        }
      />
      <div className="content note-content note-scroll" inert>
        <div className="list-tools">
          <span className="list-scope">
            <TextPlaceholder width="6em" />
          </span>
          <Button variant="outline" disabled>
            <PrinterIcon aria-hidden="true" />
            Print note
          </Button>
        </div>
        <div className="note-editor">
          <Input className="note-title-input" {...blankField} />
          <Textarea className="note-body-input" rows={12} {...blankField} />
          <div className="note-meta-bar">
            <span className="text-meta">
              <TextPlaceholder width="3.5em" />
            </span>
            <span className="text-meta note-char-count">
              <TextPlaceholder width="4.5em" />
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

/** The name, color, icon and voice form that printer settings and the welcome step share. */
function IdentityFormBlock({ welcome, fullMode }: { welcome: boolean; fullMode: boolean }) {
  return (
    <div className={welcome ? "identity-form printer-accent" : "identity-form"}>
      {welcome && (
        <div className="printer-hero">
          <IdentityPlaceholder kind="printer-tile" size={96} />
          <span className="font-printer">
            <TextPlaceholder width="5em" />
          </span>
        </div>
      )}
      <div className="identity-editor">
        {!welcome && <IdentityPlaceholder kind="printer-tile" size={40} />}
        <div className="identity-name">
          <label>{fullMode ? "Printer and agent name" : "Printer name"}</label>
          <div className="name-input">
            <Input {...blankField} />
            <Button variant="ghost" className="shuffle-name" disabled>
              <Shuffle aria-hidden="true" />
              Shuffle
            </Button>
          </div>
        </div>
      </div>
      <div className="identity-fields">
        <fieldset className="identity-choices">
          <legend>Printer color</legend>
          <div className="palette">
            {printerColors.map((color) => (
              <label key={color}>
                <span className="color-swatch" data-color={color} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="identity-choices">
          <legend>Pixel icon</legend>
          <div className="palette">
            {printerIcons.map((icon) => (
              <label key={icon}>
                <IdentityPlaceholder kind="printer-tile" size={28} />
              </label>
            ))}
          </div>
        </fieldset>
        {fullMode && (
          <label className="field">
            Agent voice
            <Textarea {...blankField} />
          </label>
        )}
      </div>
      <div className="actions">
        <Button disabled>{welcome ? "Save and continue" : "Save changes"}</Button>
        {welcome && (
          <Button variant="link" disabled>
            Skip for now
          </Button>
        )}
      </div>
    </div>
  );
}

export function PrinterSettingsSkeleton({ fullMode }: { fullMode: boolean }) {
  return (
    <div className="content settings-content" inert>
      <IdentityFormBlock welcome={false} fullMode={fullMode} />
      <div className="printer-preferences workspace-aside">
        <DisclosureBlock
          title={
            <>
              Quiet hours{" "}
              <small>
                <TextPlaceholder width="2em" />
              </small>
            </>
          }
        />
        <DisclosureBlock
          title={
            <>
              People at this printer{" "}
              <small>
                <TextPlaceholder width="0.75em" />
              </small>
            </>
          }
        />
      </div>
    </div>
  );
}

export function PrinterWelcomeSkeleton({ fullMode }: { fullMode: boolean }) {
  return (
    <div className="content welcome-content" inert>
      <IdentityFormBlock welcome fullMode={fullMode} />
    </div>
  );
}

export function PrinterConsoleSkeleton() {
  return (
    <div className="content console-content" inert>
      <p className="text-meta">
        <span className="font-printer">
          <TextPlaceholder width="4.5em" />
        </span>{" "}
        · <TextPlaceholder width="10em" />
      </p>
      <section className="console-jobs">
        <h2>Recent receipts</h2>
        <ul>
          {["9em", "12em", "7em"].map((width) => (
            <li className="job-row" key={width}>
              <span>
                <TextPlaceholder width={width} />
              </span>
              <span className="text-meta">
                <TextPlaceholder width="4.5em" />
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="console-connections workspace-aside">
        <h2>Connected agents</h2>
        {/* A printer starts with no agents, so this holds the line that says so. */}
        <p className="text-meta">
          <TextPlaceholder width="9em" />
        </p>
        <span className="manage-connections">
          Manage connections <ChevronRight aria-hidden="true" />
        </span>
      </section>
    </div>
  );
}

export function ConnectSkeleton() {
  return (
    <div className="content detail-content connection-settings" inert>
      <p className="row connection-printer">
        <IdentityPlaceholder kind="printer-tile" size={24} />
        <span className="font-printer">
          <TextPlaceholder width="4.5em" />
        </span>
      </p>
      <section className="stack">
        <h2>Connect with MCP</h2>
        <p className="text-meta">Choose which printer an agent uses when you authorize it.</p>
        {/* The command shows at once. A build outside Vercel has no service address, so a block as wide as
            the production address holds its place, and the command wraps where it will. */}
        <code translate="no">
          claude mcp add --transport http receipty <TextPlaceholder width="23ch" />
        </code>
        <div className="actions">
          <Button variant="outline" disabled>
            <Copy aria-hidden="true" />
            Copy
          </Button>
        </div>
        <div className="stack compact">
          <span className="text-meta">MCP server URL</span>
          <code translate="no">
            <TextPlaceholder width="23ch" />
          </code>
          <div className="actions">
            <Button variant="outline" disabled>
              <Copy aria-hidden="true" />
              Copy
            </Button>
          </div>
        </div>
      </section>
      <section className="stack">
        <h2>Connections</h2>
        {/* A printer starts with no connections, so this holds the line that says so. */}
        <p>
          <TextPlaceholder width="10em" />
        </p>
      </section>
      {/* A form, like the token form it stands in for, so the page's form spacing applies. */}
      <form className="stack">
        <h2>Script token</h2>
        <label className="field">
          Token name
          <Input disabled />
        </label>
        <div>
          <Button disabled>
            <KeyRound aria-hidden="true" />
            Create token
          </Button>
        </div>
        <DisclosureBlock title="Print with a token" />
      </form>
    </div>
  );
}

export function AccountSkeleton({
  fullMode,
  notificationsEnabled,
}: {
  fullMode: boolean;
  notificationsEnabled: boolean;
}) {
  return (
    <div className="content account-content" inert>
      <div className="profile-form">
        {fullMode && (
          <PhotoPickerBlock label="Change profile photo" photo={<IdentityPlaceholder kind="avatar" />} />
        )}
        <label className="field">
          Your name
          <Input {...blankField} />
        </label>
        <Button disabled>Save profile</Button>
      </div>
      <div className="workspace-aside settings-sections">
        <section className="account-section">
          <h2>Passkeys</h2>
          <div className="row">
            <KeyRound size={18} aria-hidden="true" />
            <span>
              <TextPlaceholder width="10em" />
            </span>
          </div>
          <div>
            <Button variant="outline" disabled>
              <Plus aria-hidden="true" />
              Add passkey
            </Button>
          </div>
        </section>
        {notificationsEnabled && (
          <section className="account-section">
            <h2>Notifications</h2>
            <p>Get a notification on this device when someone sends you a receipt.</p>
            <div>
              <Button variant="outline" disabled>
                <Bell aria-hidden="true" />
                Turn on notifications
              </Button>
            </div>
          </section>
        )}
        <section className="account-section">
          <h2>Your printers</h2>
          <span className="settings-link">
            <IdentityPlaceholder kind="printer-tile" />
            <span className="font-printer">
              <TextPlaceholder width="4.5em" />
            </span>
            <ChevronRight aria-hidden="true" />
          </span>
        </section>
      </div>
      <div className="account-exit">
        <Button variant="outline" disabled>
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function GroupSettingsSkeleton() {
  return (
    <div className="content detail-content group-settings-content" inert>
      <div className="profile-form">
        <PhotoPickerBlock label="Change group photo" photo={<IdentityPlaceholder kind="mosaic" />} />
        <label className="field">
          Group name
          <Input {...blankField} />
        </label>
        <Button variant="outline" disabled>
          Save changes
        </Button>
      </div>
      <div className="workspace-aside settings-sections">
        <section>
          <h2>Member printers</h2>
          <div>
            {/* Names as long as usual ones, in the printer font and then in the button's. */}
            {[
              ["4.5em", "3.5em"],
              ["4em", "3em"],
            ].map(([nameWidth, buttonNameWidth]) => (
              <div className="list-row" key={nameWidth}>
                <span className="row">
                  <IdentityPlaceholder kind="printer-tile" />
                  <span className="font-printer">
                    <TextPlaceholder width={nameWidth} />
                  </span>
                </span>
                <Button variant="outline" disabled>
                  Remove <TextPlaceholder width={buttonNameWidth} />
                </Button>
              </div>
            ))}
          </div>
        </section>
        <section className="stack">
          <h2>Group invitation</h2>
          <div className="stack">
            <SelectBlock label="Invite lifetime" option="60 days" />
            <Button disabled>Print invite</Button>
            <DisclosureBlock title="Preview group invite" />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Create or join a group, open on Create as the page opens. */
export function GroupEntrySkeleton() {
  return (
    <div className="content group-entry" inert>
      <Tabs defaultValue="create">
        <TabsList aria-label="Group action">
          <TabsTrigger value="create">Create</TabsTrigger>
          <TabsTrigger value="join">Join</TabsTrigger>
        </TabsList>
        <TabsContent value="create" keepMounted>
          <div className="group-form">
            <PhotoPickerBlock label="Add group photo" photo={<ImagePlus aria-hidden="true" />} />
            <label className="field">
              Group name
              <Input disabled />
            </label>
            <p className="starting-printer">
              Starting printer{" "}
              <span>
                <IdentityPlaceholder kind="printer-tile" size={20} />
                <span className="font-printer">
                  <TextPlaceholder width="4.5em" />
                </span>
              </span>
            </p>
            <Button disabled>Create group</Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** An earlier chat while its turns load: the transcript skeleton and Continue. */
export function EarlierChatSkeleton() {
  return (
    <div className="agent-workspace" inert>
      <div className="agent-transcript">
        <div className="agent-viewport">
          <div className="agent-messages">
            <ChatTranscriptSkeleton />
          </div>
        </div>
      </div>
      <div className="agent-composer">
        <div className="earlier-chat-actions">
          <Button disabled>Continue this chat</Button>
        </div>
      </div>
    </div>
  );
}

/** The camera before it starts: its 3:4 viewfinder, Choose a photo, Enable camera and its print options. */
export function CameraSkeleton({ of }: { of: "group" | "standalone" }) {
  return (
    <div className="content" inert>
      <div className="camera">
        <div className="camera-frame">
          <div>
            <Camera size={36} aria-hidden="true" />
          </div>
        </div>
        <div className="camera-bar">
          <div className="camera-bar-left">
            <Button variant="outline" size="icon-lg" disabled aria-label="Choose a photo">
              <ImagePlus aria-hidden="true" />
            </Button>
          </div>
          <Button size="lg" disabled>
            Enable camera
          </Button>
          <div>
            {of === "group" && (
              <Button variant="outline" size="icon-lg" disabled aria-label="Print options">
                <SlidersHorizontal aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        <p className="text-meta camera-destination">
          <TextPlaceholder width="9em" />
        </p>
      </div>
    </div>
  );
}

/** The booth as it opens, asking for the camera: its choices, the card and the shutter. */
export function BoothSkeleton() {
  return (
    <div className="content stack" inert>
      <section className={boothStyles.booth}>
        <div className={boothStyles.choices}>
          <fieldset className={boothStyles.segment}>
            <legend className="sr-only">Caption mood</legend>
            <div className={boothStyles.segmentTrack}>
              <button type="button" disabled>
                <Flame aria-hidden="true" />
                Roast
              </button>
              <button type="button" disabled>
                <Heart aria-hidden="true" />
                Compliment
              </button>
            </div>
          </fieldset>
          <fieldset className={boothStyles.segment}>
            <legend className="sr-only">Photo style</legend>
            <div className={boothStyles.segmentTrack}>
              <button type="button" disabled>
                Nice
              </button>
              <button type="button" disabled>
                Silly
              </button>
            </div>
          </fieldset>
        </div>
        <div className={boothStyles.stage}>
          <div className={boothStyles.window}>
            <div className={boothStyles.placeholder}>
              <Aperture size={46} strokeWidth={1.2} aria-hidden="true" />
              <p>Come as you are.</p>
              <span>Allow your camera to join.</span>
              <div className={boothStyles.recovery}>
                <Button variant="ghost" disabled>
                  Use sample frames
                </Button>
              </div>
            </div>
          </div>
        </div>
        <div className={boothStyles.controls}>
          <div />
          <button type="button" className="shutter" disabled aria-label="Start photo booth" />
          <div>
            <Button variant="outline" size="icon-lg" disabled aria-label="Print options">
              <SlidersHorizontal aria-hidden="true" />
            </Button>
          </div>
        </div>
        <p className={boothStyles.hint}>
          <TextPlaceholder width="10em" />
        </p>
      </section>
    </div>
  );
}

/** The keepsake while it opens: the download, the captioned strip with its photos as blocks, and its note. */
export function KeepsakeSkeleton() {
  return (
    <div className={boothStyles.keepsake} inert>
      <div className={boothStyles.tools}>
        <Button variant="outline" disabled>
          <Download aria-hidden="true" />
          Download photos
        </Button>
      </div>
      <div className={boothStyles.keepsakeStrip}>
        {["8em", "6em", "9em"].map((width) => (
          <figure key={width}>
            <div className={boothStyles.moment}>
              <span className="placeholder" />
            </div>
            <figcaption>
              <TextPlaceholder width={width} />
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="text-meta">
        <TextPlaceholder width="14em" />
      </p>
    </div>
  );
}

/** A printed slip's web page: its printer and time, and the full-size photo or secret it carries. */
export function SlipPageSkeleton() {
  return (
    <div className="content stack" inert>
      <p className="text-meta">
        Printed on <TextPlaceholder width="5em" /> · <TextPlaceholder width="4em" />
      </p>
      <section className="stack">
        <h2>
          <TextPlaceholder width="9em" />
        </h2>
        <p className="hidden-message">
          <TextPlaceholder width="14em" />
        </p>
      </section>
    </div>
  );
}

export function ReplySkeleton() {
  return (
    <div className="content stack" inert>
      <p className="text-meta">
        From <TextPlaceholder width="4em" /> · Replies until <TextPlaceholder width="4em" />
      </p>
      <DisclosureBlock title="Original receipt" />
      <div className="stack">
        <label className="field">
          Your reply
          <Textarea disabled />
        </label>
        <p className="text-meta">
          You can reply once. Your reply prints with your name on <TextPlaceholder width="4em" />’s printer when
          replies close, and <TextPlaceholder width="4em" /> may share it with <TextPlaceholder width="6em" />.
        </p>
        <Button disabled>Send reply</Button>
      </div>
    </div>
  );
}

export function DigestSkeleton() {
  return (
    <div className="content stack" inert>
      <SlipBlock />
      <div className="stack">
        <p className="text-meta">
          Sharing prints one copy at each printer in <TextPlaceholder width="6em" />.
        </p>
        <Button disabled>
          Share with <TextPlaceholder width="6em" />
        </Button>
      </div>
    </div>
  );
}

/** Claiming a printer from its slip, or joining one from a member invite. */
export function ClaimSkeleton({ invitation }: { invitation: boolean }) {
  return (
    <div className="content stack claim-content" inert>
      {invitation ? (
        <>
          <h2>
            Join <TextPlaceholder width="5em" />?
          </h2>
          <p>
            <TextPlaceholder width="100%" />
            <TextPlaceholder width="70%" />
          </p>
        </>
      ) : (
        <>
          <div className="printer-hero">
            <IdentityPlaceholder kind="printer-tile" size={96} />
            <span className="font-printer">
              <TextPlaceholder width="5em" />
            </span>
          </div>
          <div className="stack compact">
            <p>
              <TextPlaceholder width="100%" />
              <TextPlaceholder width="40%" />
            </p>
            <p className="text-meta">Your phone saves a passkey, so there’s no password.</p>
          </div>
        </>
      )}
      <div className="stack">
        <label className="field">
          Your name
          <Input disabled />
          <span>How you appear to people you share printers with</span>
        </label>
        <Button disabled>
          <KeyRound aria-hidden="true" />
          {invitation ? "Create passkey and join" : "Create passkey and claim"}
        </Button>
        <Button variant="link" disabled>
          Use an existing account
        </Button>
      </div>
    </div>
  );
}

/** A printed group invite: the group's name, the printer to join with, and Join. */
export function GroupInviteSkeleton() {
  return (
    <>
      <PageHeader title={<TextPlaceholder width="7em" />} />
      <div className="content stack" inert>
        <div className="stack">
          <SelectBlock label="Printer to join" option="Kitchen" />
          <p>
            <TextPlaceholder width="16em" />
          </p>
          <Button disabled>
            Join <TextPlaceholder width="5em" />
          </Button>
        </div>
      </div>
    </>
  );
}

/** An agent asking to connect: what it says it is, the printer to allow, and the choice. */
export function ConsentSkeleton() {
  return (
    <>
      <PageHeader title={<TextPlaceholder width="9em" />} />
      <div className="content stack" inert>
        <p className="text-meta">
          <TextPlaceholder width="100%" />
          <TextPlaceholder width="55%" />
        </p>
        <div className="stack">
          <SelectBlock label="Printer" option="Kitchen" />
          <p>
            <TextPlaceholder width="100%" />
            <TextPlaceholder width="35%" />
          </p>
          <div className="actions">
            <Button disabled>Allow access</Button>
            <Button variant="outline" disabled>
              Deny
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
