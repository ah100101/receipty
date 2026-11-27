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
  async function select(name, value) {
    if (["Viewing as", "Scenario", "Mode"].includes(name)) {
      await btn("Open navigation").click();
      await page.getByText("Review tools", { exact: true }).click();
    }
    await page.getByRole("combobox", { name, exact: true }).selectOption(value);
  }
  async function chooseRecipients(names) {
    await btn("More print actions").click();
    await page.getByRole("menuitem", { name: "Recipients", exact: true }).click();
    for (const name of names) await btn(name).click();
    await btn("Done").click();
  }
  try {
    await run({ go, page, btn, select, chooseRecipients });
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

test("review context and mobile navigation", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/review/slips?viewer=jo");
    assert.equal(await page.getByRole("combobox", { name: "Viewing as" }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await btn("Open navigation").click();
    await page.getByRole("dialog").waitFor();
    await page.getByText("Review tools", { exact: true }).click();
    assert.equal(await page.getByRole("combobox", { name: "Viewing as" }).inputValue(), "jo");
    await page.keyboard.press("Escape");
    await go("/groups/friday-friends");
    assert.equal(await page.getByText("Printswarm", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Camera", exact: true }).count(), 0);
    await btn("More print actions").click();
    await page.getByRole("menu").waitFor();
    for (const label of ["Camera", "Photo Booth", "To-do"]) {
      assert.equal(await page.getByRole("menuitem", { name: label, exact: true }).count(), 1);
    }
    await page.keyboard.press("Escape");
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
  walkthrough(async ({ go, page, btn, chooseRecipients }) => {
    await go("/groups/friday-friends?viewer=alex&scenario=quiet");
    await page.getByRole("textbox", { name: "Slip text" }).fill("Save me a seat at lunch");
    await btn("Print 4 slips").click();
    await btn("Print now").click();
    await page.getByText("Save me a seat at lunch", { exact: true }).first().waitFor();
    await chooseRecipients(["pip", "fig"]);
    await page.getByRole("textbox", { name: "Slip text" }).fill("Just two copies");
    await btn("Print 2 slips").click();
    await btn("Print now").click();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Morgan", exact: true }).click();
    await page.waitForURL("**/people/morgan**");
    await page.getByRole("textbox", { name: "Slip text" }).fill("A book for Morgan");
    await btn("Print 2 slips").click();
    await btn("Print now").click();
    await page.getByText("A book for Morgan", { exact: true }).first().waitFor();
    await btn("Open navigation").click();
    await page.getByRole("link", { name: "Friday Friends", exact: true }).click();
    await page.waitForURL("**/groups/friday-friends?**");
    await page.getByRole("link", { name: "Group settings", exact: true }).first().click();
    await btn("Remove fig").click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove fig", exact: true }).click();
    assert.equal(await btn("Remove fig").count(), 0);
  }));

test("booth copies, stopping, retakes and kept photos", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/groups/friday-friends/booth");
    await page.getByText("Print options", { exact: true }).click();
    await btn("Use sample frames").click();
    await btn("Take 3 shots").click();
    await btn("Pause").click();
    await page.getByText("4 slips", { exact: true }).first().waitFor();
    await page.getByText("Print options", { exact: true }).click();
    await select("We’re at this printer", "biscuit");
    await btn("Compliment").click();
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
    await btn("More print actions").click();
    await page.getByRole("menuitem", { name: "Camera", exact: true }).click();
    await page.getByText("Last kept capture").waitFor();
  }));

test("private chat and shared approval", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/printers/pip");
    await page.getByLabel("Message Eve").fill("Print a tomato toast recipe");
    await btn("Send").click();
    await btn("Print now").click();
    await page.getByText("Sent to the print queue.").waitFor();
    await page.getByLabel("Message Eve").fill("Send Friday Friends: Lunch at noon");
    await btn("Send").click();
    await page.getByRole("link", { name: "Open shared approval" }).click();
    await page.waitForURL("**/approvals/**");
    await select("Viewing as", "morgan");
    await page.waitForURL("**viewer=morgan");
    await btn("Print to 4 printers").click();
    await page.getByRole("heading", { name: "Approved by Morgan" }).waitFor();
    assert.equal(await page.getByText("Here’s the slip for your printer.").count(), 0);
    await go("/printers/pip/approvals/friday");
    await btn("Don’t send").click();
    await page.getByRole("heading", { name: "Not sent" }).waitFor();
    await go("/printers/pip?scenario=budget");
    await page.getByLabel("Message Eve").fill("Just ordinary paper");
    await btn("Print my words").click();
    await btn("Print now").click();
  }));

test("claim, paper reply permissions and keepsake download", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await go("/claim/kitchen?viewer=jo");
    await page.getByRole("link", { name: "Claim this printer" }).click();
    await select("Account", "new");
    await btn("Create passkey and claim").click();
    await page.getByLabel("Printer name").fill("poppy");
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
    await page.getByLabel("Task name").fill("Buy lemons");
    await page.getByLabel("Tag (optional)").fill("Morgan");
    await btn("Add task").click();
    await page.getByRole("checkbox", { name: "Buy lemons" }).click();
    await select("Viewing as", "morgan");
    await page.waitForURL("**viewer=morgan");
    assert.equal(
      await page.getByRole("checkbox", { name: "Buy lemons" }).getAttribute("aria-checked"),
      "true",
    );
    await go("/printers/pip/settings");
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

test("a phone author can preview an addressed slip, change its audience and keep the draft", () =>
  walkthrough(async ({ go, page, btn, select }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go("/groups/friday-friends");
    const more = btn("More print actions");
    async function openAction(name) {
      await more.click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    }
    await page.getByLabel("Slip text").fill("Coffee on Saturday?");
    await openAction("Recipients");
    await page.getByRole("combobox", { name: "Address someone" }).fill("Morgan");
    await page.getByRole("option", { name: "Morgan", exact: true }).click();
    await btn("Done").click();
    await openAction("Reply window");
    await select("Accept replies for", "4");
    await btn("Done").click();
    await openAction("Preview slip");
    const preview = page.getByRole("dialog");
    await preview.getByText("For Morgan · From Alex", { exact: true }).waitFor();
    await preview.getByText("Coffee on Saturday?", { exact: true }).waitFor();
    await preview.getByText(/^Replies until /).waitFor();
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "More print actions",
    );
    await btn("Print 2 slips").click();
    await btn("Change recipients").click();
    await btn("Everyone").click();
    await btn("Done").click();
    await page.getByRole("status").filter({ hasText: "Paused" }).waitFor();
    await btn("Stop").click();
    assert.equal(await page.getByLabel("Slip text").inputValue(), "Coffee on Saturday?");
    await btn("Print 4 slips").waitFor();
  }));
