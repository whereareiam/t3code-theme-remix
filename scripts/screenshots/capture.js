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
  await configureDetails(page, {
    "Open in editor": false,
    "Branch and pull request": false,
    "Usage limits": true,
    "Context window": true,
    Lineage: false,
  });
}

async function configureDetails(page, sections) {
  await findSetting(page, "Thread details");
  await page.locator('button[aria-label^="Thread details:"]').click();
  for (const [name, on] of Object.entries(sections)) {
    const item = page.getByRole("menuitemcheckbox", { name, exact: true });
    if ((await item.getAttribute("aria-checked")) !== String(on)) await item.click();
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close", exact: true }).click();
}

async function checkLineage(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await configureDetails(page, { Lineage: true });
  const panel = page.locator("[data-thread-relationships-panel]");
  const rows = panel.locator("ul > li");
  await rows.nth(1).waitFor();
  await page.getByRole("button", { name: "Fork from this response" }).click();
  const source = rows.filter({ has: page.getByRole("button", { name: "Merge back to Waveform scrubbing" }) });
  await source.waitFor();
  const parent = source.getByRole("button").first();
  await parent.locator(":scope > span:first-child > svg").waitFor();
  await parent.click();
  await rows.nth(2).waitFor();
  await page.mouse.move(0, 0);
  for (const row of await rows.all()) {
    const marker = row.locator("button > span:first-child > .rounded-full.border-card");
    // Measure layout size before the running ring's rotation changes its bounding box.
    await marker.waitFor();
    const size = await marker.evaluate((dot) => [dot.offsetWidth, dot.offsetHeight]);
    assert.deepEqual(
      size,
      (await marker.evaluate((dot) => dot.classList.contains("bg-info"))) ? [10, 10] : [6, 6],
    );
    assert(
      await marker.evaluate((dot) => getComputedStyle(dot.previousElementSibling).display === "none"),
      "Sibling sessions should not have a second icon",
    );
  }
  const fork = rows.filter({ hasText: "Waveform scrubbing fork" });
  const status = fork.locator("button > span.text-2xs");
  assert.equal((await status.boundingBox()).width, 1, "Reserve space for the title");
  await fork.hover();
  assert((await status.boundingBox()).width > 1, "Reveal the fork status on hover");
}

// The offline workspace has no forge. Exercise T3's PR markup against its live styles.
async function checkPullRequestStyles(page) {
  const fixture = await page.evaluateHandle(() => {
    const root = document.createElement("div");
    root.style.cssText =
      "position:fixed;inset:50px auto auto 50px;z-index:9999;width:540px;background:var(--background)";
    root.innerHTML = `
      <div data-thread-details-panel="inline" style="width:260px"><section><div class="flex flex-col">
        <div class="pb-1.5">
          <button class="inline-flex w-full items-start min-h-8 rounded-lg px-2.5 pt-1.5 pb-0 hover:!bg-black/[0.035] dark:hover:!bg-white/[0.08] focus-visible:ring-2 text-foreground/80">
            <svg class="size-4 shrink-0 mt-px text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="5" r="3"/><circle cx="19" cy="18" r="3"/><path d="M5 8v13M19 15v-4a5 5 0 0 0-5-5h-3m3-3-3 3 3 3"/></svg>
            <span class="min-w-0 flex-1 text-left line-clamp-2 whitespace-normal leading-4.5">Organizations: Fixed missing repository shortcuts in the organization settings</span>
          </button>
          <div class="flex h-5 min-w-0 items-center gap-0.5 ps-9 pe-2.5 text-xs text-muted-foreground">
            <span>#341</span><span class="flex-1"></span><button class="h-5 px-1.5 rounded-md bg-black/[0.035] dark:bg-white/[0.08] text-foreground/80">Merge</button>
          </div>
        </div>
      </div></section></div>
      <div class="@container/pr-header">
        <span class="inline-flex shrink-0">
          <button data-slot="button" class="inline-flex items-center bg-primary border border-primary text-primary-foreground shadow-xs text-xs h-6 px-2 focus-visible:ring-2">
            <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="5" r="3"/><circle cx="19" cy="19" r="3"/><path d="M5 8v13M5 8c0 6 5 11 11 11"/></svg>
            <span data-slot="animated-width" class="@max-[30rem]/pr-header:hidden">Rebase and merge</span>
          </button>
        </span>
      </div>`;
    return document.body.appendChild(root);
  });
  try {
    const title = await fixture.$("button");
    const merge = await fixture.$('[data-slot="button"]');
    for (const colorScheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme });
      await page.locator(colorScheme === "dark" ? "html.dark" : "html:not(.dark)").waitFor();
      await merge.evaluate((button) => button.blur());
      await title.hover();
      const state = await title.evaluate((button) => {
        const label = button.querySelector("span");
        return {
          lines: label.offsetHeight / parseFloat(getComputedStyle(label).lineHeight),
          row: getComputedStyle(button.parentElement).backgroundColor,
          title: getComputedStyle(button).backgroundColor,
        };
      });
      assert.equal(state.lines, 3);
      assert.notEqual(state.row, "rgba(0, 0, 0, 0)");
      assert.equal(state.title, "rgba(0, 0, 0, 0)", "Avoid nested hover backgrounds");
      const action = await fixture.$("section button:last-child");
      await action.hover();
      assert.equal(
        await title.evaluate((button) => getComputedStyle(button.parentElement).backgroundColor),
        state.row,
      );
      const background = () => merge.evaluate((button) => getComputedStyle(button).backgroundColor);
      assert.equal(await background(), colorScheme === "dark" ? "rgb(44, 44, 44)" : "rgb(244, 244, 245)");
      await merge.hover();
      assert.equal(await background(), colorScheme === "dark" ? "rgb(56, 56, 56)" : "rgb(228, 228, 231)");
      await title.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      assert(
        await merge.evaluate(
          (el) => el.matches(":focus-visible") && getComputedStyle(el).boxShadow !== "none",
        ),
        "Keep keyboard focus visible on the merge action",
      );
    }
  } finally {
    await fixture.evaluate((root) => root.remove());
    await fixture.dispose();
  }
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

async function openSettled(settled) {
  // Sample the first frame in the page, before a short transition can finish.
  return settled.evaluate(async (button) => {
    button.click();
    await new Promise(requestAnimationFrame);
    const list = button.closest("ul");
    const rows = list.querySelectorAll('[data-sidebar-section="settled"]');
    const arrow = button
      .querySelector("svg")
      .getAnimations()
      .find((a) => a.transitionProperty === "rotate");
    const reveals = list
      .getAnimations({ subtree: true })
      .filter((a) => a.animationName === "remix-settled-open");
    const animations = arrow ? [...reveals, arrow] : reveals;
    await Promise.all(animations.map((animation) => animation.finished));
    return {
      rows: rows.length,
      reveals: reveals.length,
      angles: arrow?.effect.getKeyframes().map((frame) => parseFloat(frame.rotate)),
      timings: animations.map((a) => [
        a.startTime,
        a.effect.getTiming().delay,
        a.effect.getTiming().duration,
      ]),
    };
  });
}

async function settleThreads(sidebar, names) {
  for (const name of names) {
    const row = sidebar.locator("[data-sidebar-row]").filter({ hasText: name });
    await row.hover();
    await row.getByRole("button", { name: "Settle thread", exact: true }).click();
    await row.waitFor({ state: "hidden" });
  }
}

const settledExamples = ["Release notes", "Optimize map loading", "Library empty state"];

async function checkSettledPosition(page, sidebar) {
  await settleThreads(sidebar, visited.filter((name) => !settledExamples.includes(name)).slice(0, 3));
  const settled = sidebar.locator('[data-sidebar-row="shelf:settled"]');
  const viewport = sidebar.locator(
    '[data-slot="scroll-area-viewport"]:has([data-sidebar-row="shelf:settled"])',
  );
  const overflow = () => viewport.evaluate((el) => el.scrollHeight - el.clientHeight);
  const size = page.viewportSize();
  // Leave enough room for the closed list plus one row, even with different thread layouts.
  await page.setViewportSize({ ...size, height: 400 });
  await page.setViewportSize({ ...size, height: 400 + (await overflow()) + 36 });
  assert.equal(await overflow(), 0, "The closed list should fit before expanding Settled");
  const closed = await settled.boundingBox();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const opening = await openSettled(settled);
  assert.deepEqual(opening.angles, [-90, -180], "Settled should turn only a quarter turn");
  assert.equal(opening.reveals, opening.rows + 1, "Reveal the divider and every settled row");
  for (const timing of opening.timings) {
    assert.deepEqual(timing, opening.timings[0], "Start and finish the reveal with the arrow");
    assert.equal(timing[1], 0, "Start the reveal without a delay");
  }
  await sidebar.locator('[data-sidebar-section="settled"]').first().waitFor();
  assert((await overflow()) > 0, "Opening Settled should make the test list scroll");
  assert.equal((await settled.boundingBox()).y, closed.y, "Settled moved on expansion");
  // Compare the button's lower edge with and without rows below the viewport.
  const edge = {
    x: Math.floor(closed.x + closed.width / 2),
    y: Math.floor(closed.y + closed.height - 10),
    width: 16,
    height: 8,
  };
  await page.mouse.move(size.width / 2, 0);
  await viewport.evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) / 2));
  await viewport.and(page.locator("[data-overflow-y-start][data-overflow-y-end]")).waitFor();
  const beforeScroll = await page.screenshot({ clip: edge });
  await viewport.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await viewport.and(page.locator("[data-overflow-y-end]")).waitFor({ state: "detached" });
  assert.equal((await settled.boundingBox()).y, closed.y, "Settled moved while scrolling");
  const afterScroll = await page.screenshot({ clip: edge });
  assert(beforeScroll.equals(afterScroll), "The sidebar scroll fade covers the Settled button");
  await settled.click();
  await sidebar.locator('[data-sidebar-section="settled"]').first().waitFor({ state: "hidden" });
  assert.equal((await settled.boundingBox()).y, closed.y, "Settled moved on collapse");
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await openSettled(settled);
  assert(reduced.rows > 0 && reduced.timings.length === 0, "Respect reduced motion when opening Settled");
  await settled.click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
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
    await settleThreads(sidebar, settledExamples);
    const settled = sidebar.locator('[data-sidebar-row="shelf:settled"]');
    await settled.click();
    for (const name of settledExamples)
      await sidebar.locator('[data-sidebar-section="settled"]').getByText(name, { exact: true }).waitFor();
    await page.mouse.move(0, 0);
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
    await settled.click();
    await checkLineage(page);
    await checkPullRequestStyles(page);
    await checkQuestionComposer(page, sidebar);
    await checkGroupedThreads(page, sidebar);
    await checkSettledPosition(page, sidebar);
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
