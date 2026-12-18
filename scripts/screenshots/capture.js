import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withWorkspace, visited, unread } from "./workspace.js";
import { agents, ongoing, prompt } from "./provider.js";

async function configure(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const search = page.locator('input[aria-label="Search settings"]');
  async function find(name) {
    await search.fill(name);
    await page
      .getByRole("navigation", { name: "Settings sections" })
      .getByText(name, { exact: true })
      .click();
  }
  await find("Boring sidebar (group by project)");
  const toggle = page.getByRole("switch", { name: "Boring sidebar (group by project)" });
  await toggle.check();
  await find("Thread details");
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
