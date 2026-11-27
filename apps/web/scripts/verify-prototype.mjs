import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const origin = new URL(process.env.PRINTSWARM_REVIEW_URL ?? "http://localhost:3000").origin;
let browser;
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRINTSWARM_BROWSER_CHANNEL,
  });
});
after(async () => {
  await browser?.close();
});

async function walkthrough(run, activeBrowser = browser) {
  const page = await activeBrowser.newPage({
    viewport: { width: 1360, height: 900 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const preview = new URL(origin);
  if (
    preview.protocol === "https:" &&
    /^printswarm-[a-z0-9-]+-37l\.vercel\.app$/.test(preview.hostname) &&
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  ) {
    await page.route(origin + "/**", (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
        },
      }),
    );
  }
  const go = async (path) => {
    const response = await page.goto(origin + path);
    assert.equal(response.status(), 200, path);
    await page.locator("h1").waitFor();
  };
  const btn = (name) => page.getByRole("button", { name, exact: true });
  async function openNavigation() {
    if (!(await page.getByRole("navigation", { name: "Workspace" }).isVisible())) {
      await btn("Open navigation").click();
    }
  }
  async function select(name, value) {
    if (["Viewing as", "Scenario", "Mode"].includes(name)) {
      await openNavigation();
      const nav = page.getByRole("navigation", { name: "Workspace" });
      if (!(await nav.getByRole("combobox", { name, exact: true }).isVisible()))
        await nav.getByText("Review tools", { exact: true }).click();
    }
    await page.getByRole("combobox", { name, exact: true }).selectOption(value);
  }
  async function chooseRecipients(names) {
    await btn("Print settings").click();
    await select("Recipients", "printers");
    for (const name of names) await page.getByRole("checkbox", { name, exact: true }).check();
    await btn("Done").click();
  }
  try {
    await run({ go, page, btn, select, chooseRecipients, openNavigation });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      "horizontal overflow",
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

test("the public welcome opens the returning viewer’s workspace and keeps hardware setup available", () =>
  walkthrough(async ({ go, page, btn }) => {
    await go("/?viewer=jo");
    await page.getByRole("heading", { name: "Welcome to Printswarm" }).waitFor();
    assert.equal(await page.getByRole("navigation").count(), 0);
    const projectLink = page.getByRole("link", { name: "Read more on GitHub", exact: true });
    assert.equal(
      await projectLink.getAttribute("href"),
      "https://github.com/ah100101/printswarm#readme",
    );
    assert.equal(await page.locator("main a, main button").count(), 2);
    await btn("Sign in with a passkey").click();
    await page.getByRole("textbox", { name: "Message biscuit" }).waitFor();
    await go("/account?scenario=guest&viewer=jo");
    await page.getByRole("heading", { name: "Welcome to Printswarm" }).waitFor();
    await btn("Sign in with a passkey").click();
    await page.getByRole("textbox", { name: "Message biscuit" }).waitFor();
    await go("/?scenario=no-printer");
    await btn("Sign in with a passkey").click();
    await page.getByRole("heading", { name: "Account", exact: true }).waitFor();
    await go("/?mode=service");
    await page.getByRole("heading", { name: "Set up your printer" }).waitFor();
    await page.getByRole("link", { name: "Open printer console" }).click();
    await page.getByRole("heading", { name: "Printer console" }).waitFor();
  }));

test("review context and mobile navigation", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/review/slips?viewer=jo");
    assert.equal(await page.getByRole("combobox", { name: "Viewing as" }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await btn("Open navigation").click();
    await page.getByRole("dialog").waitFor();
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByText("Review tools", { exact: true })
      .click();
    assert.equal(await page.getByRole("combobox", { name: "Viewing as" }).inputValue(), "jo");
    await page.keyboard.press("Escape");
    await go("/groups/friday-friends");
    assert.equal(await page.getByText("Printswarm", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Camera", exact: true }).count(), 0);
    await btn("Add media").click();
    await page.getByRole("menu").waitFor();
    assert.equal(await page.getByRole("menuitem").count(), 3);
    for (const label of ["Attach photo", "Camera", "Photo Booth"]) {
      const item = page.getByRole("menuitem", { name: label, exact: true });
      assert.equal(await item.locator("svg[aria-hidden=true]").count(), 1);
    }
    await page.keyboard.press("Escape");
  }));

test("desktop history, sidebar and mobile drawer share one workspace and preserve the draft on resize", () =>
  walkthrough(async ({ go, page, btn }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await go("/groups/friday-friends");
    const sidebar = page.getByRole("navigation", { name: "Workspace" });
    const history = page.getByRole("group", { name: "Select a slip to read" });
    const reader = page.locator("#slip-reading-pane");
    await sidebar.getByRole("link", { name: "Friday Friends", exact: true }).waitFor();
    assert.equal(await btn("Open navigation").count(), 0);
    const [navBox, indexBox, readerBox] = await Promise.all([
      sidebar.boundingBox(),
      history.boundingBox(),
      reader.boundingBox(),
    ]);
    assert.ok(navBox.x + navBox.width <= indexBox.x && indexBox.x + indexBox.width <= readerBox.x);
    assert.equal(await reader.locator(".feed-item:visible").count(), 1);
    const input = page.getByRole("textbox", { name: "Slip text" });
    await input.fill("Save this draft through resize");
    const slips = history.getByRole("radio");
    await slips.first().focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await slips.nth(1).isChecked(), true);
    await reader
      .locator(".feed-item:visible .slip header")
      .getByText("Photo Booth", { exact: true })
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await btn("Open navigation").waitFor();
    assert.equal(await sidebar.count(), 0);
    assert.ok((await reader.locator(".feed-item:visible").count()) > 1);
    await btn("Open navigation").click();
    await page.getByRole("dialog").waitFor();
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await sidebar.count(), 1);
    assert.equal(await slips.nth(1).isChecked(), true);
    assert.equal(await input.inputValue(), "Save this draft through resize");
    await page.getByRole("link", { name: "Group settings", exact: true }).click();
    await page.getByRole("heading", { name: "Group settings", exact: true }).waitFor();
    assert.equal(
      await sidebar.getByRole("link", { name: "Friday Friends", exact: true }).getAttribute("aria-current"),
      "location",
    );
    await sidebar.getByRole("link", { name: "To-do", exact: true }).click();
    const personal = await page
      .getByRole("heading", { name: "Personal", exact: true })
      .boundingBox();
    const shared = await page.getByRole("heading", { name: "Shared", exact: true }).boundingBox();
    assert.ok(personal.y === shared.y && personal.x < shared.x);
  }));

test("printer navigation stays in place through settings, console and connections", () =>
  walkthrough(async ({ go, page, btn, openNavigation }) => {
    await go("/printers/pip?viewer=morgan");
    const nav = page.getByRole("navigation", { name: "Workspace" });
    const link = (name) => nav.getByRole("link", { name, exact: true });
    const printerLinks = nav
      .locator(".nav-destination")
      .filter({ has: page.getByRole("link", { name: "pip", exact: true }) })
      .getByRole("link");
    const expected = ["pip", "Printer settings", "Printer console"];
    for (const current of ["pip", "Printer settings", "Printer console"]) {
      const href = await link(current).getAttribute("href");
      await link(current).click();
      await page.waitForURL(new URL(href, origin).href);
      await nav.locator('a[aria-current="page"]').filter({ hasText: current }).waitFor();
      assert.deepEqual(await printerLinks.allInnerTexts(), expected);
      assert.equal(await link(current).getAttribute("aria-current"), "page");
    }
    await page.getByRole("link", { name: "Manage connections", exact: true }).click();
    await page.getByRole("heading", { name: "Manage connections" }).waitFor();
    assert.deepEqual(await printerLinks.allInnerTexts(), expected);
    assert.equal(await link("Printer console").getAttribute("aria-current"), "location");
    await page.getByRole("link", { name: "Review consent" }).click();
    await page.getByRole("heading", { name: "Connect Claude Code" }).waitFor();
    assert.deepEqual(await printerLinks.allInnerTexts(), expected);
    await page.getByRole("combobox", { name: "Printer" }).selectOption("lantern");
    await page.waitForURL("**/connect/consent?**printer=lantern**");
    await nav.locator('a[href^="/printers/lantern/settings"]').waitFor();
    await link("Printer settings").click();
    await page.getByRole("heading", { name: "Printer settings" }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await openNavigation();
    assert.equal(await link("Printer settings").getAttribute("aria-current"), "page");
    await link("Printer console").click();
    await page.getByRole("heading", { name: "Printer console" }).waitFor();
    await openNavigation();
    assert.equal(await link("Printer console").getAttribute("aria-current"), "page");
    await link("To-do").click();
    await page.getByRole("heading", { name: "To-do", exact: true }).waitFor();
    await openNavigation();
    await page.getByRole("dialog").waitFor();
    assert.equal(await link("Printer settings").count(), 0);
    assert.equal(await link("Printer console").count(), 0);
    await page.keyboard.press("Escape");
    assert.equal(await btn("Open navigation").isVisible(), true);
  }));

test("the sidebar toggle stays inside an accessible icon rail and remembers the preference", () =>
  walkthrough(async ({ go, page, btn }) => {
    await go("/groups/friday-friends");
    const draft = page.getByLabel("Slip text");
    await draft.fill("Leave this on my desk");
    const before = await page.locator("main").boundingBox();
    const sidebar = page.getByRole("navigation", { name: "Workspace" });
    const collapse = sidebar.getByRole("button", { name: "Collapse sidebar" });
    await collapse.focus();
    await page.keyboard.press("Enter");
    const expand = sidebar.getByRole("button", { name: "Expand sidebar" });
    assert.equal(await expand.getAttribute("aria-expanded"), "false");
    const after = await page.locator("main").boundingBox();
    const rail = await sidebar.boundingBox();
    const toggleBox = await expand.boundingBox();
    assert.ok(after.width > before.width && after.x === rail.width && rail.width <= 80);
    assert.ok(toggleBox.x >= rail.x && toggleBox.x + toggleBox.width <= after.x);
    assert.equal(await draft.inputValue(), "Leave this on my desk");
    assert.equal(await sidebar.locator(".nav-text:visible").count(), 0);
    const book = sidebar.getByRole("link", { name: "Book club", exact: true });
    await book.hover();
    await page.getByRole("tooltip", { name: "Book club" }).waitFor();
    await book.click();
    await page.getByRole("heading", { name: "Book club", exact: true }).waitFor();
    assert.equal(await sidebar.getByRole("link", { name: "Group settings" }).count(), 0);
    await page.locator(".page-header").getByRole("link", { name: "Group settings" }).click();
    await page.getByRole("heading", { name: "Group settings" }).waitFor();
    assert.equal((await page.locator(".page-header").innerText()).trim(), "Group settings");
    await sidebar.getByRole("link", { name: "Morgan", exact: true }).click();
    await page.getByRole("heading", { name: "Morgan", exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Group settings" }).count(), 0);
    await page.reload();
    await expand.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "To-do", exact: true }).click();
    await page.getByRole("heading", { name: "To-do", exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await btn("Expand sidebar").click();
    await page.reload();
    await btn("Collapse sidebar").click();
    const reviewTools = sidebar.locator('summary[aria-label="Review tools"]');
    await reviewTools.press("Enter");
    await sidebar.getByRole("combobox", { name: "Mode" }).waitFor();
    assert.equal(await btn("Collapse sidebar").isVisible(), true);
    assert.equal(await page.getByRole("navigation", { name: "Workspace" }).count(), 1);
  }));

test("service console, revocation and consent", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/printers/pip/console?mode=service");
    await page.getByRole("heading", { name: "Recent jobs" }).waitFor();
    for (const text of [
      "Waiting to print",
      "Napping, prints at 6:00 PM",
      "Offline, will print when back",
      "Printed 12:02 PM",
      "Didn’t print the first time",
      "Expired after 7 days",
    ])
      await page.getByText(text, { exact: true }).first().waitFor();
    await page.getByRole("link", { name: "Manage connections", exact: true }).first().click();
    await btn("Revoke Claude Code").click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke connection" }).click();
    await page.getByText("Claude Code", { exact: true }).waitFor({ state: "detached" });
    await go("/connect/consent?viewer=morgan&mode=service");
    await select("Printer", "lantern");
    await btn("Deny").click();
    await page.getByText("Connection denied", { exact: true }).waitFor();
  }));

test("group sends, named destinations and removal", () =>
  walkthrough(async ({ go, page, btn, openNavigation, chooseRecipients }) => {
    await go("/groups/friday-friends?viewer=alex&scenario=quiet");
    await page.getByRole("textbox", { name: "Slip text" }).fill("Save me a seat at lunch");
    await btn("Print 4 slips").click();
    await btn("Print now").click();
    await page
      .locator(".feed-item[data-selected=true]")
      .getByText("Save me a seat at lunch", { exact: true })
      .waitFor();
    await chooseRecipients(["pip", "fig"]);
    await page.getByRole("textbox", { name: "Slip text" }).fill("Just two copies");
    await btn("Print 2 slips").click();
    await btn("Print now").click();
    await openNavigation();
    await page.getByRole("link", { name: "Morgan", exact: true }).click();
    await page.waitForURL("**/people/morgan**");
    await page.getByRole("textbox", { name: "Slip text" }).fill("A book for Morgan");
    await btn("Print 2 slips").click();
    await btn("Print now").click();
    await page
      .locator(".feed-item[data-selected=true]")
      .getByText("A book for Morgan", { exact: true })
      .waitFor();
    await openNavigation();
    await page.getByRole("link", { name: "Friday Friends", exact: true }).click();
    await page.waitForURL("**/groups/friday-friends?**");
    await page.locator(".page-header").getByRole("link", { name: "Group settings", exact: true }).click();
    await btn("Remove fig").click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove fig", exact: true }).click();
    assert.equal(await btn("Remove fig").count(), 0);
  }));

test("booth copies, stopping, retakes and kept photos", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await go("/groups/friday-friends/booth");
    await btn("Use sample frames").click();
    await btn("Take 3 shots").click();
    await btn("Pause").click();
    await page.getByText("4 slips", { exact: true }).first().waitFor();
    assert.equal(
      await page.getByRole("group", { name: "Your three photos" }).locator("img").count(),
      3,
    );
    assert.equal(await page.locator(".countdown .paper-caption").count(), 0);
    await btn("Print settings").click();
    await select("We’re at this printer", "biscuit");
    await btn("Compliment").click();
    await btn("Done").click();
    await page.getByText("6 slips · 3 strips at biscuit", { exact: true }).first().waitFor();
    await btn("Stop").click();
    await btn("Retake").click();
    await btn("Take 3 shots").click();
    await btn("Print now").click();
    await page.waitForURL("**/groups/friday-friends");
    await page.locator(".delivery-details > summary").first().click();
    await page.getByText("3 strips", { exact: false }).first().waitFor();
    await go("/groups/friday-friends/camera");
    await btn("Enable camera").click();
    await btn("Take photo").click();
    await btn("Retake").click();
    await btn("Take photo").click();
    await btn("Keep without printing").click();
    await page.waitForURL("**/groups/friday-friends");
    await btn("Add media").click();
    await page.getByRole("menuitem", { name: "Camera", exact: true }).click();
    await page.getByText("Last kept capture").waitFor();
  }));

test("private chat and shared approval", () =>
  walkthrough(async ({ go, page, btn, openNavigation, select }) => {
    await go("/printers/pip");
    const prompt = page.getByLabel("Message pip");
    await prompt.fill("hi");
    await prompt.press("Enter");
    await page.getByText("Hi Alex! What’s on your mind?").waitFor();
    assert.equal(await btn("Print now").count(), 0);
    assert.equal(await page.getByRole("complementary", { name: "Slip preview" }).count(), 0);
    await prompt.fill("Suggest a quick lunch");
    await prompt.press("Enter");
    await page.getByText(/I’d make tomato toast/).waitFor();
    assert.equal(await btn("Print now").count(), 0);
    await page.getByLabel("Message pip").fill("Print that");
    await btn("Send").click();
    const preview = page.getByRole("complementary", { name: "Slip preview" });
    await preview.getByText(/I’d make tomato toast/).waitFor();
    assert.equal(await prompt.isEditable(), true);
    await btn("Print now").click();
    await page.getByText(/Waiting to print|Printed 12:05 PM/).first().waitFor();
    await page.getByLabel("Message pip").fill("Send Friday Friends: Lunch at noon");
    await btn("Send").click();
    await btn("Print to 4 printers").waitFor();
    await openNavigation();
    const nav = page.getByRole("navigation", { name: "Workspace" });
    assert.equal(await nav.locator("summary").filter({ hasText: "Last print" }).count(), 0);
    assert.equal(await nav.getByRole("link", { name: /approval/i }).count(), 0);
    await page.keyboard.press("Escape");
    await select("Viewing as", "morgan");
    await page.waitForURL("**viewer=morgan");
    await page.getByRole("link", { name: /From Alex.*Review slip/ }).click();
    await btn("Print to 4 printers").click();
    await page.getByRole("heading", { name: "Approved by Morgan" }).waitFor();
    assert.equal(await page.getByText("Here’s the slip for your printer.").count(), 0);
    await go("/printers/pip/approvals/friday");
    await btn("Don’t send").click();
    await page.getByRole("heading", { name: "Not sent" }).waitFor();
    await go("/printers/pip?scenario=budget");
    await page.getByLabel("Message pip").fill("Just ordinary paper");
    await btn("Print my words").click();
    await btn("Print now").click();
  }));

test("an agent print tool keeps the receipt, draft and composer usable across viewport changes", () =>
  walkthrough(async ({ go, page, btn }) => {
    await go("/printers/pip");
    const prompt = page.getByLabel("Message pip");
    await btn("Draft a note").click();
    await page.getByText("Who’s the note for, and what would you like it to say?").waitFor();
    await prompt.fill("Jane: Meet at 10:30");
    await prompt.press("Enter");
    await page.locator(".agent-answer").filter({ hasText: "Hi Jane," }).waitFor();
    assert.equal(await btn("Print a slip").count(), 0);
    await prompt.fill("Print: Meet at 10:30");
    await prompt.press("Enter");
    await btn("Pause").click();
    await prompt.fill("What’s next?");
    const receipt = page.locator("#agent-slip-preview");
    await receipt.getByText("Meet at 10:30", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".print-tool #agent-slip-preview").waitFor();
    await page.getByRole("status").filter({ hasText: "Paused" }).waitFor();
    assert.equal(await prompt.inputValue(), "What’s next?");
    await btn("Stop").click();
    await page.getByText("Print stopped", { exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await btn("Close slip preview").click();
    assert.equal(await receipt.count(), 0);
    await page.keyboard.press("Enter");
    await btn("Print draft").click();
    await btn("Print now").click();
    await page.getByText(/Waiting to print|Printed 12:05 PM/).first().waitFor();
    assert.equal(await btn("Print a slip").count(), 1);
    assert.equal(await btn("Print draft").count(), 0);
    assert.equal(await prompt.inputValue(), "What’s next?");
  }));

test("a long agent transcript follows new replies and can jump back to the latest message", () =>
  walkthrough(async ({ go, page, btn }) => {
    await go("/printers/pip");
    const prompt = page.getByLabel("Message pip");
    const transcript = page.getByRole("region", { name: "Private conversation" });
    const atLatest = () =>
      page.waitForFunction(() => {
        const log = document.querySelector('[aria-label="Private conversation"]');
        return (
          log &&
          log.scrollHeight > log.clientHeight &&
          log.scrollHeight - log.clientHeight - log.scrollTop < 3
        );
      });
    for (let index = 0; index < 12; index++) {
      await prompt.fill("Suggest a quick lunch");
      await prompt.press("Enter");
    }
    await atLatest();
    await transcript.hover();
    await page.mouse.wheel(0, -900);
    await btn("Scroll to latest message").click();
    await atLatest();
  }));

test("claim, paper reply permissions and keepsake download", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/claim/kitchen?viewer=jo");
    await page.getByRole("link", { name: "Claim this printer" }).click();
    await select("Account", "new");
    await btn("Create passkey and claim").click();
    await page.getByLabel("Printer and agent name").fill("poppy");
    await btn("Save and continue").click();
    await page.waitForURL("**/printers/pebble**");
    await go("/printers/pip/member-invites/household?viewer=jo");
    await btn("Join as Jo").click();
    await page.waitForURL("**/printers/pip**");
    await go("/reply/book");
    await page.getByText("This message is for Morgan. Only Morgan can reply.").waitFor();
    await select("Viewing as", "morgan");
    await page.getByLabel("Your reply").fill("Bring the book");
    await btn("Send reply").click();
    await page.getByText("You’ve already replied to this print.").waitFor();
    await go("/reply/market?viewer=jo");
    await page.getByLabel("Your reply").fill("Bread");
    await btn("Send reply").click();
    await page.getByText("You’ve already replied to this print.").waitFor();
    await select("Viewing as", "sam");
    await page.getByLabel("Your reply").fill("Jam");
    await btn("Send reply").click();
    await page.getByText("You’ve already replied to this print.").waitFor();
    await go("/digest/supper?viewer=sam");
    await btn("Share with Friday Friends").click();
    await page.getByText("Shared with Friday Friends").waitFor();
    await go("/keepsake/kitchen?scenario=guest");
    const download = page.waitForEvent("download");
    await btn("Download photos").click();
    assert.equal((await download).suggestedFilename(), "printswarm-keepsake.png");
  }));

test("shared lists, leaving, passkeys and slip gallery", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/printers/pip/todo/kitchen");
    await page.getByLabel("Task name").fill("Buy lemons #Morgan");
    await btn("Add task").click();
    await page.getByRole("checkbox", { name: "Buy lemons" }).click();
    await select("Viewing as", "morgan");
    await page.waitForURL("**viewer=morgan");
    await page.getByRole("button", { name: /^Completed/ }).click();
    assert.equal(await page.getByRole("checkbox", { name: "Buy lemons" }).isChecked(), true);
    await go("/printers/pip/settings");
    await page.locator("summary").filter({ hasText: "People at this printer" }).click();
    await btn("Leave printer").click();
    await page.getByRole("dialog").getByRole("button", { name: "Leave pip" }).click();
    await page.getByText("You left pip.").waitFor();
    await go("/account");
    await btn("Add passkey").click();
    await page.getByText("Second passkey", { exact: true }).waitFor();
    await go("/review/slips");
    assert.equal(await page.locator(".gallery .slip").count(), 13);
  }));

test("subset history and private lists remain scoped after switching viewer", () =>
  walkthrough(async ({ go, page, btn, select, chooseRecipients }) => {
    await go("/groups/friday-friends");
    await chooseRecipients(["pip"]);
    await page.getByLabel("Slip text").fill("Only the blue printer");
    await btn("Print 1 slip").click();
    await btn("Print now").click();
    await page.getByText("Only the blue printer", { exact: true }).first().waitFor();
    await select("Viewing as", "jo");
    await page.waitForURL("**viewer=jo");
    await page.getByText("Only the blue printer", { exact: true }).waitFor({ state: "detached" });
    await go("/printers/pip/todo/personal-alex?viewer=morgan");
    await page.getByRole("heading", { name: "Access unavailable" }).waitFor();
    await go("/printers/pip/approvals/friday?scenario=lost-access");
    await page.getByRole("heading", { name: "Requester lost access" }).waitFor();
    assert.equal(await btn("Print to 4 printers").count(), 0);
    await go("/printers/pip/approvals/friday?scenario=approval-expired");
    await page.getByRole("heading", { name: "Approval deadline passed" }).waitFor();
  }));

test("a permitted camera captures real pixels, prints on timeout and releases the track", async () => {
  const cameraBrowser = await chromium.launch({
    channel: process.env.PRINTSWARM_BROWSER_CHANNEL,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  try {
    await walkthrough(async ({ go, page, btn }) => {
      await go("/groups/friday-friends/camera");
      await btn("Enable camera").click();
      await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
      const track = await page.evaluateHandle(
        () => document.querySelector("video").srcObject.getVideoTracks()[0],
      );
      await btn("Take photo").click();
      await btn("Print 4 slips").click();
      await page.waitForURL("**/groups/friday-friends");
      await page.locator(".feed-item").first().getByRole("img", { name: "Camera photo" }).waitFor();
      assert.equal(await track.evaluate((track) => track.readyState), "ended");
    }, cameraBrowser);
  } finally {
    await cameraBrowser.close();
  }
});

test("booth camera switches devices, captures square poses and keeps motion with the matching photo", async () => {
  const boothBrowser = await chromium.launch({
    channel: process.env.PRINTSWARM_BROWSER_CHANNEL,
    args: ["--use-fake-device-for-media-stream=device-count=2", "--use-fake-ui-for-media-stream"],
  });
  try {
    await walkthrough(async ({ go, page, btn }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const assets = [];
      page.on("request", (request) => {
        if (/\/booth\/(runtime\/|face_landmarker)/.test(request.url())) assets.push(request.url());
      });
      await go("/printers/pip/booth?scenario=budget");
      await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
      assert.equal(await btn("Roast").count(), 0);
      assert.equal(assets.length, 0);
      const original = await page.evaluateHandle(
        () => document.querySelector("video").srcObject.getVideoTracks()[0],
      );
      const firstId = await original.evaluate((track) => track.getSettings().deviceId);
      await btn("Switch camera").click();
      await page.waitForFunction((firstId) => {
        const video = document.querySelector("video");
        return (
          video?.videoWidth &&
          video.srcObject?.getVideoTracks()[0]?.getSettings().deviceId !== firstId
        );
      }, firstId);
      assert.equal(await original.evaluate((track) => track.readyState), "ended");
      await btn("Silly").click();
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="Take 3 shots"]:enabled') &&
          document.querySelector("canvas") &&
          document.querySelector("button[aria-pressed=true]")?.textContent?.includes("Silly"),
      );
      assert.ok(assets.length >= 2);
      const track = await page.evaluateHandle(
        () => document.querySelector("video").srcObject.getVideoTracks()[0],
      );
      await btn("Take 3 shots").click();
      await page.getByText("Pose 1 of 3 in 3", { exact: true }).waitFor({ state: "attached" });
      await page.getByRole("group", { name: "Your three photos" }).waitFor();
      await btn("Print settings").click();
      await btn("Done").click();
      await page.getByRole("status").filter({ hasText: "Paused" }).waitFor();
      const photos = page.getByRole("group", { name: "Your three photos" }).locator("img");
      assert.equal(await photos.count(), 3);
      const originals = await photos.evaluateAll((images) =>
        images.map((image) => {
          if (image.naturalWidth !== 720 || image.naturalHeight !== 720)
            throw new Error("Expected a square booth photo");
          return image.src;
        }),
      );
      assert.equal(new Set(originals).size, 3);
      assert.equal(await track.evaluate((track) => track.readyState), "ended");
      await btn("Stop").click();
      await btn("Keep without printing").click();
      await page.waitForURL("**/keepsake/**");
      assert.equal(await page.locator("figcaption").count(), 0);
      assert.equal(await page.locator("video").count(), 0, "reduced motion starts on photos");
      await btn("Motion").click();
      await page.waitForFunction(
        () => [...document.querySelectorAll("video")].filter((v) => v.readyState >= 2).length === 3,
      );
      assert.deepEqual(
        await page.locator("video").evaluateAll((videos) => videos.map((v) => v.poster)),
        originals,
      );
    }, boothBrowser);
  } finally {
    await boothBrowser.close();
  }
});

test("a phone author can preview an addressed slip, change its audience and keep the draft", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go("/groups/friday-friends");
    await page.getByLabel("Slip text").fill("Coffee on Saturday?");
    await btn("Print settings").click();
    const recipients = page.getByRole("combobox", { name: "Recipients" });
    await recipients.click();
    await select("Recipients", "morgan");
    assert.equal(await recipients.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
    await page.keyboard.press("Tab");
    await page.waitForFunction(() =>
      document.activeElement?.matches('select[aria-label="Reply window"]:focus-visible'),
    );
    await select("Reply window", "4");
    await page.getByText("Preview slip", { exact: true }).click();
    const preview = page.getByRole("dialog");
    await preview.getByText("For Morgan · From Alex", { exact: true }).waitFor();
    await preview.getByText("Coffee on Saturday?", { exact: true }).waitFor();
    await preview.getByText(/^Replies until /).waitFor();
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Print settings",
    );
    await btn("Print 2 slips").click();
    await btn("Print settings").click();
    await select("Recipients", "everyone");
    await btn("Done").click();
    await page.getByRole("status").filter({ hasText: "Paused" }).waitFor();
    await btn("Stop").click();
    assert.equal(await page.getByLabel("Slip text").inputValue(), "Coffee on Saturday?");
    await btn("Print 4 slips").waitFor();
  }));

test("mobile group setup keeps both tabs above the form and carries the chosen printer", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await go("/groups/new?viewer=morgan");
    const tabs = page.getByRole("tablist");
    const groupName = page.getByLabel("Group name");
    const tabBox = await tabs.boundingBox();
    const nameBox = await groupName.boundingBox();
    assert.ok(nameBox.y >= tabBox.y + tabBox.height && nameBox.width >= 270);
    await groupName.fill("Sunday table");
    await select("Starting printer", "lantern");
    await page.getByRole("tab", { name: "Join", exact: true }).click();
    await page.getByRole("link", { name: "Open sample invite" }).waitFor();
    await page.getByRole("tab", { name: "Create", exact: true }).click();
    assert.equal(await groupName.inputValue(), "Sunday table");
    await btn("Create group").click();
    await page.getByRole("heading", { name: "Sunday table" }).waitFor();
    await btn("Print settings").click();
    await select("Recipients", "printers");
    await page.getByRole("checkbox", { name: "lantern" }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: "pip" }).count(), 0);
  }));

test("To-do opens from navigation and respects printer membership in both modes", () =>
  walkthrough(async ({ go, page, btn, openNavigation, select }) => {
    await go("/printers/pip?viewer=morgan");
    await btn("Add media").click();
    await page.getByRole("menu").waitFor();
    assert.equal(await page.getByRole("menuitem").count(), 2);
    await page.keyboard.press("Escape");
    await openNavigation();
    await page.getByRole("link", { name: "To-do", exact: true }).click();
    await page.waitForURL("**/todo?viewer=morgan");
    await page.getByText("New list", { exact: true }).click();
    await page.getByLabel("List name").fill("Weekend baking");
    await select("Printer", "lantern");
    await btn("Create list").click();
    await page.waitForURL("**/printers/lantern/todo/**");
    await go("/todo?mode=service");
    await page.waitForURL("**/printers/pip/console**");
    await openNavigation();
    assert.equal(await page.getByRole("link", { name: "To-do", exact: true }).count(), 0);
  }));

test("a printer's shared name, icon and quiet range follow it across screens", () =>
  walkthrough(async ({ go, page, btn }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go("/printers/pip/settings");
    await btn("Shuffle name").click();
    const first = await page.getByLabel("Printer and agent name").inputValue();
    assert.notEqual(first, "pip");
    await btn("Shuffle name").click();
    assert.notEqual(await page.getByLabel("Printer and agent name").inputValue(), first);
    await page.getByLabel("Printer and agent name").fill("sprig");
    await page.getByRole("radio", { name: "teal", exact: true }).check();
    await page.getByRole("radio", { name: "leaf", exact: true }).check();
    await btn("Save changes").click();
    const quiet = page.locator("summary").filter({ hasText: "Quiet hours" });
    await quiet.click();
    await page.getByLabel("From", { exact: true }).fill("18:00");
    await page.getByLabel("Until", { exact: true }).fill("18:00");
    await btn("Save quiet hours").click();
    await page.getByRole("alert").filter({ hasText: "Choose a different end time" }).waitFor();
    await page.getByLabel("Until", { exact: true }).fill("12:45");
    await btn("Save quiet hours").click();
    await quiet.filter({ hasText: "6:00 PM – 12:45 PM" }).waitFor();
    await page.getByRole("link", { name: "Back to sprig" }).click();
    await page.getByRole("heading", { name: "sprig" }).waitFor();
    await page.getByLabel("Message sprig").fill("Print: Tea at three");
    await btn("Send").click();
    await btn("Print now").click();
    await page.getByText("Napping, prints at 12:45 PM", { exact: true }).waitFor();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Printer console", exact: true }).click();
    await page.getByRole("heading", { name: "Printer console", exact: true }).waitFor();
    await page
      .getByText(/Napping, prints at 12:45 PM/)
      .first()
      .waitFor();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Printer settings", exact: true }).click();
    await quiet.click();
    await page.getByLabel("Until", { exact: true }).fill("12:05");
    await btn("Save quiet hours").click();
    await quiet.filter({ hasText: "12:05 PM" }).waitFor();
    await page.getByRole("link", { name: "Back to sprig" }).click();
    await page.getByText("Printed 12:05 PM", { exact: true }).waitFor();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Printer settings", exact: true }).click();
    await quiet.click();
    await btn("Clear schedule").click();
    await quiet.filter({ hasText: "Off" }).waitFor();
  }));

test("a list can capture multiple tasks, undo edits and print the filtered checklist", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await go("/printers/pip/todo/kitchen");
    await page
      .getByRole("textbox", { name: "Task name" })
      .fill("Buy lemons #Market\nBuy thyme #Market\nPost letter");
    await btn("Add 3 tasks").click();
    await select("Filter by tag", "Market");
    const lemons = page.getByRole("checkbox", {
      name: "Buy lemons",
      exact: true,
    });
    await lemons.click();
    await btn("Undo").click();
    assert.equal(await lemons.isChecked(), false);
    await btn("Edit Buy thyme").click();
    await btn("Delete task").click();
    await btn("Undo").click();
    await btn("Edit Buy thyme").click();
    await page.getByRole("textbox", { name: "Task", exact: true }).fill("Buy mint");
    await btn("Save task").click();
    await btn("Print list").click();
    const slip = page.locator(".countdown .slip");
    await slip.getByText("[ ] Buy mint · Market", { exact: true }).waitFor();
    assert.doesNotMatch(await slip.innerText(), /Post letter|Soak the beans/);
    await btn("Stop").click();
    await select("Filter by tag", "");
    await page.getByRole("checkbox", { name: "Post letter" }).waitFor();
  }));

test("the account photo updates, sign out works, and a named token can be created", () =>
  walkthrough(async ({ go, page, btn }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go("/account");
    await page.getByRole("link", { name: "pip", exact: true }).waitFor();
    await page.getByLabel("Change profile photo").setInputFiles({
      name: "portrait.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S9sAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await page.getByLabel("Display name").fill("Alex Green");
    await btn("Save profile").click();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Alex Green" }).locator("img").waitFor();
    await page.keyboard.press("Escape");
    await btn("Sign out").click();
    await page.getByRole("heading", { name: "Welcome to Printswarm" }).waitFor();
    await btn("Sign in with a passkey").click();
    await page.getByRole("textbox", { name: "Message pip" }).waitFor();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Alex Green" }).locator("img").waitFor();
    await page.keyboard.press("Escape");
    await go("/printers/pip/connect");
    await page.getByLabel("Token name").fill("Kitchen calendar");
    await btn("Create token").click();
    await page
      .locator("code")
      .filter({ hasText: /^prototype_/ })
      .waitFor();
    await page.getByRole("link", { name: "Back to Printer console" }).click();
    await page.getByRole("heading", { name: "Printer console" }).waitFor();
    await go("/groups/friday-friends/people/morgan");
    assert.equal(await page.locator(".page-header .header-back").count(), 0);
    assert.equal(await page.getByRole("button", { name: /monthly token allowance/i }).count(), 0);
  }));

test("the agent header opens monthly allowance details without disturbing the draft", () =>
  walkthrough(async ({ go, page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [scenario, used, remaining] of [
      ["normal", "1.25", "3.75"],
      ["empty", "0", "5"],
      ["budget", "5", "0"],
    ]) {
      await go("/printers/pip?scenario=" + scenario);
      const prompt = page.getByRole("textbox", { name: "Message pip" });
      await prompt.fill("Keep this draft");
      const header = page.locator(".page-header");
      const trigger = header.getByRole("button", {
        name: "Monthly token allowance, 5 tokens",
        exact: true,
      });
      assert.equal(await trigger.innerText(), "5");
      const menu = header.getByRole("button", { name: "Open navigation" });
      const [triggerBox, menuBox] = await Promise.all([trigger.boundingBox(), menu.boundingBox()]);
      assert.ok(triggerBox.width >= 44 && triggerBox.height >= 44);
      assert.ok(triggerBox.x + triggerBox.width <= menuBox.x && triggerBox.y === menuBox.y);
      await trigger.focus();
      await page.keyboard.press("Enter");
      const details = page.getByRole("dialog", { name: "Monthly token allowance", exact: true });
      await details.getByText(used + " of 5 used", { exact: true }).waitFor();
      await details.getByText(remaining + " remaining", { exact: true }).waitFor();
      assert.ok(!(await details.innerText()).includes("$"));
      await details.getByText("Renews December 1", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await details.waitFor({ state: "hidden" });
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("allowance-trigger"),
      );
      assert.equal(await prompt.inputValue(), "Keep this draft");
    }
  }));

test("Today prints across lists, keeps selections private, and completes the original task", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go("/todo");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await btn("Choose tasks").click();
    await page.getByRole("checkbox", { name: "Return the library book" }).check();
    await page.getByRole("checkbox", { name: "Pick up sourdough" }).check();
    await btn("Done").click();
    await btn("Print my day").click();
    const slip = page.locator(".countdown .slip");
    await slip.getByText("My errands", { exact: true }).waitFor();
    await slip.getByText("Kitchen list", { exact: true }).waitFor();
    await slip.getByText("Open my day", { exact: true }).waitFor();
    await btn("Print now").click();
    await page.getByRole("checkbox", { name: "Pick up sourdough" }).click();
    await page.getByRole("link", { name: "Back to To-do" }).click();
    await page.getByRole("link", { name: /Kitchen list/ }).click();
    await page.getByRole("button", { name: /^Completed/ }).click();
    assert.equal(await page.getByRole("checkbox", { name: "Pick up sourdough" }).isChecked(), true);
    await page.getByRole("link", { name: "Back to To-do" }).click();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await page.getByRole("heading", { name: "Today", exact: true }).waitFor();
    await select("Viewing as", "morgan");
    await page.waitForURL((url) => url.searchParams.get("viewer") === "morgan");
    await btn("Choose tasks").waitFor();
    assert.equal(await page.getByRole("checkbox").count(), 0);
    await go("/todo/today?plan=alex%2F2026-11-26&viewer=morgan");
    await page.getByRole("heading", { name: "Access unavailable" }).waitFor();
  }));
