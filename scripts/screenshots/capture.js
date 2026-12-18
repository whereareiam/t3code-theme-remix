import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withWorkspace, visited, unread } from "./workspace.js";
import { agents, ongoing, prompt, questionPrompt } from "./provider.js";

async function findSetting(page, name) {
  const search = page.locator('input[aria-label="Search settings"]');

  await search.fill(name);
  await page.getByRole("navigation", { name: "Settings sections" }).getByText(name, { exact: true }).click();
}
async function configure(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await findSetting(page, "Boring sidebar (group by project)");
  const toggle = page.getByRole("switch", { name: "Boring sidebar (group by project)" });
  await toggle.check();
  await findSetting(page, "Thread details");
  await page.locator('button[aria-label^="Thread details:"]').click();
  for (const [name, on] of Object.entries({
    "Open in editor": false,
    "Branch and pull request": false,
    "Usage limits": true,
    "Context window": true,
    Lineage: false,
  })) {
    const item = page.getByRole("menuitemcheckbox", { name, exact: true });
    if ((await item.getAttribute("aria-checked")) !== String(on)) await item.click();
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close", exact: true }).click();
}

async function checkQuestionComposer(page, sidebar) {
  await sidebar.getByRole("button", { name: "New thread in Echo", exact: true }).click();
  const input = page.locator(".composer-tiptap[contenteditable=true]");
  await input.fill(questionPrompt);
  await input.press("Enter");
  const drawer = page.locator("[data-chat-composer-top-drawer]");
  await drawer.getByText("FLAC", { exact: true }).waitFor();
  const panel = page.locator("[data-chat-composer-main-surface]");
  const submit = panel.getByRole("button", { name: "Submit", exact: true });
  await submit.waitFor();
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await page.locator(colorScheme === "dark" ? "html.dark" : "html:not(.dark)").waitFor();
    assert(
      await panel.evaluate((element) => {
        const style = getComputedStyle(element);
        const outline = getComputedStyle(element, "::after");
        return style.backgroundColor !== "rgba(0, 0, 0, 0)" && outline.display !== "none";
      }),
      "The question editor must retain T3’s panel background and outline",
    );
  }
  await input.fill("Keep the original format");
  await page
    .locator("[data-chat-composer-main-surface] button:enabled")
    .filter({ hasText: "Submit" })
    .waitFor();
}

async function checkGroupedThreads(page, sidebar) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Settings").click();
  for (const [name, enabled] of [
    ["Thread groups", true],
    ["Boring sidebar (group by project)", false],
  ]) {
    await findSetting(page, name);
    await page.getByRole("switch", { name, exact: true }).setChecked(enabled);
  }
  async function hideField(key) {
    await findSetting(page, "Sidebar thread rows");
    await button("Customize").click();
    const hidden = page.locator('[data-layout-line="hidden"]');
    const field = `[data-layout-key="${key}"]`;
    await page.locator(field).dragTo(hidden, { targetPosition: { x: 90, y: 16 }, steps: 20 });
    await hidden.locator(field).waitFor();
    await button("Done").click();
    await hidden.waitFor({ state: "detached" });
    await button("Close").click();
  }
  // With the environment hidden, only the provider badge remains.
  await hideField("environment");

  const rows = sidebar.locator("[data-sidebar-row]");
  const first = rows.filter({ hasText: "Playlist shortcuts" });
  const second = rows.filter({ hasText: "Audio export presets" });
  for (const row of [first, second]) await row.click({ modifiers: ["ControlOrMeta"] });
  await first.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Add to group/ }).click();
  await page.getByPlaceholder("Group name").fill("Audio refinements");
  await button("Create group").click();
  const grouped = sidebar.getByTestId("sidebar-row-outline");
  async function checkRows() {
    await grouped.nth(1).waitFor();
    for (const row of await grouped.all()) {
      await row.hover();
      const bounds = await row.boundingBox();
      assert(bounds.height <= 36, "Grouped threads should fit one line with at most one badge");
      await row.getByRole("button", { name: "Snooze thread" }).click({ trial: true });
    }
  }
  await checkRows();
  await button("Settings").click();
  await hideField("agents");
  await checkRows();
}

// Exercise T3's actual notice without putting the host under load.
async function checkMachineNotice(page) {
  await page.routeWebSocket("ws://127.0.0.1:*/**", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      if (typeof data !== "string" || !data.includes('"hostPressureUpdated"')) {
        socket.send(data);
        return;
      }
      const chunk = JSON.parse(data);
      for (const event of chunk.values) {
        if (event.type === "hostPressureUpdated") event.payload.disk = "severe";
      }
      socket.send(JSON.stringify(chunk));
    });
  });
  await page.reload();
  const notice = page.locator("[data-slot=sidebar-footer] [data-host-pressure]");
  await notice.waitFor();
  const dismiss = page.getByRole("button", { name: "Dismiss notice", exact: true });
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await notice.hover();
    await dismiss.click({ trial: true });
    const label = notice.locator(":scope > span");
    assert(
      await label.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight),
      "Machine warning is clipped",
    );
    const settled = await page.locator('[data-sidebar-row="shelf:settled"]').boundingBox();
    const warning = await notice.boundingBox();
    const menu = await page.locator("[data-slot=sidebar-footer] [data-slot=sidebar-menu]").boundingBox();
    const above = warning.y - (settled.y + settled.height);
    const below = menu.y - (warning.y + warning.height);
    assert(above > 0 && Math.abs(above - below) <= 1, "Keep even spacing around the machine notice");
    const text = await label.boundingBox();
    const close = await dismiss.boundingBox();
    assert(text.x + text.width <= close.x, "Machine warning overlaps dismiss button");
  }
}

async function render(url) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 910 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
      locale: "en-US",
    });
    page.setDefaultTimeout(10000);
    await page.goto(url);
    await configure(page);
    const sidebar = page.getByRole("navigation", { name: "Threads" });
    for (const title of visited) {
      await sidebar.getByText(title, { exact: true }).click();
      await sidebar
        .locator('[data-sidebar-row][aria-label*=", Done,"]')
        .filter({ hasText: title })
        .waitFor({ state: "detached" });
    }
    await sidebar.getByText("New thread", { exact: true }).click();
    const input = page.locator(".composer-tiptap[contenteditable=true]");
    await input.fill(prompt);
    await input.press("Enter");
    await page.getByText("18 tests passed", { exact: true }).waitFor();
    await page.getByRole("button", { name: /^Worked for/ }).click();
    await page.getByRole("button", { name: "2 subagents", exact: true }).click();
    for (const name of agents)
      await page.locator('[data-v2-item-type="subagent"]').getByText(name, { exact: true }).waitFor();
    await sidebar.getByText(prompt.slice(0, 20)).dblclick();
    const title = page.getByLabel("Thread title", { exact: true });
    await title.fill("Waveform scrubbing");
    await title.press("Enter");
    await sidebar.getByText("Waveform scrubbing", { exact: true }).waitFor();
    await page.locator("[data-chat-header]").click();
    await page.locator("[data-thread-details-panel]").getByText("Studio Mac", { exact: true }).waitFor();
    await page.getByText("88%", { exact: true }).first().waitFor();
    await page.getByText("Ran 6 commands", { exact: true }).waitFor();
    await page.getByText("Ran 3 commands", { exact: true }).waitFor();
    assert.equal(
      await page.locator("[data-chat-composer-surface]").evaluate((e) => getComputedStyle(e).display),
      "grid",
      "Ordinary chat should have the compact composer",
    );
    const shots = {};
    for (const colorScheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme });
      await page
        .locator('html[data-theme-id="remix"]' + (colorScheme === "dark" ? ".dark" : ":not(.dark)"))
        .waitFor();
      for (const name of [ongoing, ...unread]) {
        const row = sidebar.locator("[data-sidebar-row]").filter({ hasText: name });
        const expected = name === ongoing ? "Working" : "Done";
        const badge = row.locator("span:has(> svg[aria-hidden=true])").filter({ hasText: expected });
        await badge.waitFor();
        const bounds = await row.boundingBox(),
          icon = await badge.boundingBox();
        const inset = bounds.x + bounds.width - icon.x - icon.width;
        assert(inset >= 0 && inset < 20, "Expected a trailing status on " + name);
      }
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          document
            .getAnimations()
            .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
            .map((animation) => animation.finished),
        );
      });
      const png = await page.screenshot({ animations: "disabled", caret: "hide" });
      assert.equal(png.readUInt32BE(16), 2800);
      assert.equal(png.readUInt32BE(20), 1820);
      shots[colorScheme] = png;
    }
    assert(!shots.dark.equals(shots.light));
    await checkQuestionComposer(page, sidebar);
    await checkGroupedThreads(page, sidebar);
    await checkMachineNotice(page);
    return shots;
  } finally {
    await browser.close();
  }
}
const directory = ".github/assets/screenshots";
await withWorkspace(async (url) => {
  const shots = await render(url);
  await mkdir(directory, { recursive: true });
  for (const [name, data] of Object.entries(shots)) await writeFile(directory + "/" + name + ".png", data);
  console.log("Updated " + directory);
});
