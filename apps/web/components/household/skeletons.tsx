import type { ReactNode } from "react";
import {
  Aperture,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Flame,
  Heart,
  ImagePlus,
  KeyRound,
  LogOut,
  Plus,
  Printer as PrinterIcon,
  Settings,
  Shuffle,
  SlidersHorizontal,
  SquarePen,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { fullModeEnabled } from "@/lib/environment";
import { printerColors, printerIcons } from "@/lib/household/printer-identity";
import { PageHeader } from "./page-frame";
import { IdentityPlaceholder, TextPlaceholder } from "./placeholders";
import boothStyles from "./booth.module.css";

// Each page's skeleton: the page's own containers, headings and fixed words, with plain blocks where
// its data and controls go, so the page fills in without moving: docs/design.md, "Loading". A control
// is the control itself, blank and inert, so its block is exactly its size. Content is inert, so
// nothing in it takes focus or reads aloud before the page arrives.

const blankControl = { disabled: true, inert: true, "data-skeleton": "" } as const;

/** `option` is hidden text as wide as the choice usually shown, so the block is the select's width. */
function SelectBlock({ label, option }: { label: string; option: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <NativeSelect {...blankControl}>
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
        <div className="composer" data-skeleton="">
          <Button variant="ghost" size="icon" {...blankControl}>
            <Plus />
          </Button>
          <Textarea rows={1} {...blankControl} />
          <Button variant="ghost" size="icon" {...blankControl}>
            <SlidersHorizontal />
          </Button>
          <Button size="icon" {...blankControl}>
            <PrinterIcon />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A printer's chat: its tile and name, the allowance, New chat and the prompt. */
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
            <Button variant="ghost" className="allowance-trigger" {...blankControl}>
              <span className="token-amount">
                <svg width="16" height="16" aria-hidden="true" />
                <TextPlaceholder width="2.5em" />
              </span>
            </Button>
            <Button variant="ghost" size="icon" {...blankControl}>
              <SquarePen />
            </Button>
          </>
        }
      />
      <div className="agent-workspace" inert>
        <div className="agent-transcript" />
        <div className="agent-composer">
          <InputGroup className="agent-input" data-skeleton="">
            <InputGroupTextarea rows={1} {...blankControl} />
            <div className="agent-input-actions">
              <Button variant="ghost" size="icon" {...blankControl}>
                <Plus />
              </Button>
              <Button size="icon" {...blankControl}>
                <ArrowUp />
              </Button>
            </div>
          </InputGroup>
        </div>
      </div>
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
            <span
              className={buttonVariants({ variant: "ghost", className: "group-settings-link" })}
              data-skeleton=""
              aria-hidden="true"
            >
              <Settings />
              <span>Group settings</span>
            </span>
          )
        }
      />
      <div className="feed-workspace" data-has-slips="true" inert>
        <section className="history-index">
          <h2>Print history</h2>
          <div>
            {["8em", "11em", "9em"].map((width, index) => (
              // The newest slip starts selected, so the first row looks selected.
              <div className="history-row" key={width} data-selected={index === 0 || undefined}>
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
        </section>
        <div className="content feed-history">
          {[true, false].map((selected) => (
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
      <Button className="new-list-button" {...blankControl}>
        <Plus />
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
          <Button variant="ghost" size="icon" {...blankControl}>
            <Ellipsis />
          </Button>
        }
      />
      <div className="content todo-content task-scroll" inert>
        <div className="list-tools">
          <span className="list-scope">
            <TextPlaceholder width="6em" />
          </span>
          <Button variant="outline" {...blankControl}>
            <PrinterIcon />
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
        <div className="composer task-composer" data-skeleton="">
          <Textarea rows={1} {...blankControl} />
          <Button size="icon" {...blankControl}>
            <ArrowUp />
          </Button>
        </div>
        <p className="capture-hint">One task per line · #tag optional</p>
      </div>
    </>
  );
}

/** The name, colour, icon and voice form that printer settings and the welcome step share. */
function IdentityFormBlock({ welcome }: { welcome: boolean }) {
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
          <label>{fullModeEnabled() ? "Printer and agent name" : "Printer name"}</label>
          <div className="name-input">
            <Input {...blankControl} />
            <Button variant="ghost" className="shuffle-name" {...blankControl}>
              <Shuffle />
              Shuffle
            </Button>
          </div>
        </div>
      </div>
      <div className="identity-fields">
        <fieldset className="identity-choices">
          <legend>Printer colour</legend>
          <div className="palette">
            {printerColors.map((color) => (
              <label key={color}>
                <span className="color-swatch placeholder" />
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
        {fullModeEnabled() && (
          <label className="field">
            Agent voice
            <Textarea {...blankControl} />
          </label>
        )}
      </div>
      <div className="actions">
        <Button {...blankControl}>{welcome ? "Save and continue" : "Save changes"}</Button>
        {welcome && (
          <Button variant="link" {...blankControl}>
            Skip for now
          </Button>
        )}
      </div>
    </div>
  );
}

export function PrinterSettingsSkeleton() {
  return (
    <div className="content settings-content" inert>
      <IdentityFormBlock welcome={false} />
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

export function PrinterWelcomeSkeleton() {
  return (
    <div className="content welcome-content" inert>
      <IdentityFormBlock welcome />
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
        · <TextPlaceholder width="4em" />
      </p>
      <section className="console-jobs">
        <h2>Recent jobs</h2>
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
      <section className="stack">
        <h2>Connect with MCP</h2>
        {/* The command shows at once. A build outside Vercel has no service address, so a block as wide as
            the production address holds its place, and the command wraps where it will. */}
        <code>
          claude mcp add --transport http receipty <TextPlaceholder width="23ch" />
        </code>
        <div className="actions">
          <Button variant="outline" {...blankControl}>
            <Copy />
            Copy
          </Button>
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
          <Input {...blankControl} />
        </label>
        <div>
          <Button {...blankControl}>
            <KeyRound />
            Create token
          </Button>
        </div>
        <DisclosureBlock title="Print with a token" />
      </form>
    </div>
  );
}

export function AccountSkeleton() {
  return (
    <div className="content account-content" inert>
      <div className="profile-form">
        {fullModeEnabled() && (
          <PhotoPickerBlock label="Change profile photo" photo={<IdentityPlaceholder kind="avatar" />} />
        )}
        <label className="field">
          Your name
          <Input {...blankControl} />
        </label>
        <Button {...blankControl}>Save profile</Button>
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
            <Button variant="outline" {...blankControl}>
              <Plus />
              Add passkey
            </Button>
          </div>
        </section>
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
        <Button variant="outline" {...blankControl}>
          <LogOut />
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
          <Input {...blankControl} />
        </label>
        <Button variant="outline" {...blankControl}>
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
                <Button variant="outline" {...blankControl}>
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
            <Button {...blankControl}>Print invite</Button>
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
              <Input {...blankControl} />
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
            <Button {...blankControl}>Create group</Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** The camera before it starts: its viewfinder, Enable camera and, for a group, its print options. */
export function CameraSkeleton({ of }: { of: "group" | "printer" }) {
  return (
    <div className="content" inert>
      <div className="viewfinder">
        <div>
          <Camera size={36} aria-hidden="true" />
        </div>
      </div>
      <div className="camera-controls">
        <div className="actions">
          <Button {...blankControl}>Enable camera</Button>
        </div>
        {of === "group" && (
          <DisclosureBlock
            title={
              <>
                Print options{" "}
                <small>
                  <TextPlaceholder width="6em" />
                </small>
              </>
            }
          />
        )}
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
            <button type="button" {...blankControl}>
              <Flame />
              Roast
            </button>
            <button type="button" {...blankControl}>
              <Heart />
              Compliment
            </button>
          </fieldset>
          <fieldset className={boothStyles.segment}>
            <legend className="sr-only">Photo style</legend>
            <button type="button" {...blankControl}>Nice</button>
            <button type="button" {...blankControl}>
              Silly <span>✳</span>
            </button>
          </fieldset>
        </div>
        <div className={boothStyles.stage}>
          <span className={boothStyles.spark} aria-hidden="true">
            ✳
          </span>
          <span className={boothStyles.star} aria-hidden="true">
            ✦
          </span>
          <div className={boothStyles.card}>
            <span className={boothStyles.tape} aria-hidden="true" />
            <div className={boothStyles.window}>
              <div className={boothStyles.placeholder}>
                <Aperture size={46} strokeWidth={1.2} aria-hidden="true" />
                <p>Come as you are.</p>
                <span>Allow your camera to join.</span>
                <div className={boothStyles.recovery}>
                  <button type="button" {...blankControl}>
                    Use sample frames
                  </button>
                </div>
              </div>
            </div>
            <div className={boothStyles.flowers} aria-hidden="true">
              ✿ ✿
            </div>
          </div>
        </div>
        <div className={boothStyles.controls}>
          <div>
            <Button variant="ghost" size="icon" {...blankControl}>
              <SlidersHorizontal />
            </Button>
          </div>
          <button type="button" className={boothStyles.shutter} {...blankControl}>
            <Camera size={26} aria-hidden="true" />
          </button>
          <div />
        </div>
        <p className={boothStyles.hint}>
          <TextPlaceholder width="10em" />
        </p>
      </section>
    </div>
  );
}

/** A slip that takes replies: where it came from, the original, and the reply form. */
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
      <DisclosureBlock title="Original slip" />
      <div className="stack">
        <label className="field">
          Your reply
          <Textarea {...blankControl} />
        </label>
        <p className="text-meta">
          You can reply once. Your reply prints with your name on <TextPlaceholder width="4em" />’s printer when
          replies close, and <TextPlaceholder width="4em" /> may share it with <TextPlaceholder width="6em" />.
        </p>
        <Button {...blankControl}>Send reply</Button>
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
        <Button {...blankControl}>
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
          <Input {...blankControl} />
          <span>How you appear to people you share printers with</span>
        </label>
        <Button {...blankControl}>
          <KeyRound />
          {invitation ? "Create passkey and join" : "Create passkey and claim"}
        </Button>
        <Button variant="link" {...blankControl}>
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
          <Button {...blankControl}>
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
            <Button {...blankControl}>Allow access</Button>
            <Button variant="outline" {...blankControl}>
              Deny
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
