import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withWorkspace, visited, unread, threadTitle, pullRequestTitle, loadReview } from "./workspace.js";
import { agents, ongoing, prompt, questionPrompt } from "./provider.js";

async function findSetting(page, name) {
  const search = page.locator('input[aria-label="Search settings"]');

  await search.fill(name);
  await page.getByRole("navigation", { name: "Settings sections" }).getByText(name, { exact: true }).click();
}
async function configure(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await findSetting(page, "Boring sidebar (group by project)");
  await page.getByRole("button", { name: "I understand", exact: true }).click();
  const toggle = page.getByRole("switch", { name: "Boring sidebar (group by project)" });
  await toggle.check();
  await configureDetails(page, {
    Environment: false,
    "Local checkout or worktree": false,
    "Project scripts": false,
    "Open in editor": false,
    "Branch and pull request": true,
    "Usage limits": true,
    "Context window": true,
    Lineage: true,
  });
}

async function checkSidebarAndNewThread(page, sidebar) {
  const overlay = page.locator("[data-chat-composer-overlay]");
  assert.equal(
    await overlay.evaluate((el) => getComputedStyle(el, "::after").content),
    "none",
    "The centered composer must not paint over the header divider",
  );
  const row = sidebar.locator("[data-sidebar-row]").filter({ hasText: "Playlist shortcuts" });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  const pinned = sidebar
    .locator('[data-sidebar-section="pinned"] [data-sidebar-row]')
    .filter({ hasText: "Playlist shortcuts" });
  await pinned.waitFor();
  await pinned.hover();
  const search = await sidebar
    .locator('input[type="search"]')
    .evaluate((el) => el.parentElement.parentElement.getBoundingClientRect().bottom);
  const gap = (await pinned.boundingBox()).y - search;
  assert(gap >= 0 && gap <= 6, `Pinned row gap is ${gap}px`);
  await pinned.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();

  // Exercise the native compact update trigger without starting an update.
  const menu = sidebar.locator('[data-slot="sidebar-footer"] [data-slot="sidebar-menu"]');
  const fits = await menu.evaluate((el) => {
    const item = document.createElement("li");
    item.dataset.sidebarUpdate = "";
    item.className = "@container/sidebar-update ms-auto flex min-w-8 flex-1";
    item.innerHTML =
      '<div class="relative ml-auto flex h-8 w-8 @min-[5rem]/sidebar-update:w-full"><button class="absolute inset-0" aria-label="0 of 2 updates"></button><span class="hidden truncate @min-[5rem]/sidebar-update:block">0 of 2 updates</span></div>';
    el.append(item);
    const button = item.querySelector("button");
    const fits =
      el.scrollWidth <= el.clientWidth &&
      button.offsetWidth === item.offsetWidth &&
      item.querySelector("span").offsetWidth === 0;
    item.remove();
    return fits;
  });
  assert(fits, "The compact update control should fit without a truncated label");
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

async function showLineage(page) {
  const panel = page.locator("[data-thread-relationships-panel]");
  const previous = panel.getByRole("button", { name: /Previous agents/ });
  await previous.waitFor();
  if ((await previous.getAttribute("aria-expanded")) === "false") await previous.click();
  for (const name of agents) await panel.getByText(name, { exact: true }).waitFor();
  return panel;
}

async function checkLineage(page) {
  const panel = await showLineage(page);
  const rows = panel.locator("ul > li");
  await rows.nth(1).waitFor();
  await page.getByRole("button", { name: "Fork from this response" }).click();
  const source = rows.filter({ has: page.getByRole("button", { name: "Merge back to Waveform scrubbing" }) });
  await source.waitFor();
  const parent = source.getByRole("button").first();
  await parent.locator(":scope > span:first-child > svg").waitFor();
  await parent.click();
  await showLineage(page);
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

async function checkUsageBars(details) {
  const links = details.locator('section:has([class~="group/limits"]) [data-slot="collapsible-panel"] a');
  assert.equal(await links.count(), 2);
  for (const link of await links.all()) {
    const layouts = await link.evaluate((el) => {
      const [track, label, value] = el.children;
      const measure = () => {
        const bar = track.getBoundingClientRect();
        const fill = track.firstElementChild.getBoundingClientRect();
        return {
          height: el.offsetHeight,
          thickness: bar.height,
          inline:
            label.getBoundingClientRect().right < bar.left && bar.right < value.getBoundingClientRect().left,
          error: Math.abs(fill.width - (bar.width * parseFloat(value.textContent)) / 100),
        };
      };
      // The desktop router prepends the window path to the hash route.
      const href = el.getAttribute("href");
      const web = measure();
      try {
        el.setAttribute("href", "/index.html#/usage");
        return { web, desktop: measure() };
      } finally {
        el.setAttribute("href", href);
      }
    });
    assert.deepEqual(layouts.desktop, layouts.web, "Usage bars must match across desktop and web routes");
    assert.equal(layouts.web.height, 24);
    assert.equal(layouts.web.thickness, 3);
    assert(layouts.web.inline, "Usage bars must sit between the label and the percentage");
    assert(layouts.web.error < 1, "The fill must match the displayed percentage");
  }
}

async function checkPullRequest(page) {
  const header = page.locator('[class~="@container/pr-header"]');
  const merge = header.getByRole("button", { name: "Rebase and merge", exact: true });
  await merge.waitFor();
  const edge = await header.boundingBox();
  await page.mouse.move(edge.x, edge.y + 40);
  await page.mouse.down();
  await page.mouse.move(edge.x - 72, edge.y + 40, { steps: 10 });
  await page.mouse.up();
  const title = header.getByRole("heading", { name: pullRequestTitle, exact: true });
  assert(await title.evaluate((el) => el.scrollWidth <= el.clientWidth), "Open PR title is clipped");
  await header.getByText("All checks passed", { exact: true }).waitFor();
  await page.mouse.move(0, 0);
  for (const colorScheme of ["dark", "light"]) {
    await appearance(page, colorScheme);
    const background = () => merge.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await background(), colorScheme === "dark" ? "rgb(44, 44, 44)" : "rgb(244, 244, 245)");
    await merge.locator('[data-slot="animated-width"]').waitFor();
    await merge.hover();
    assert.equal(await background(), colorScheme === "dark" ? "rgb(56, 56, 56)" : "rgb(228, 228, 231)");
    await merge.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert(
      await merge.evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).boxShadow !== "none"),
      "Keep keyboard focus visible on the merge action",
    );
    await merge.blur();
    await page.mouse.move(0, 0);
  }
  await page.getByRole("button", { name: "Close #341", exact: true }).click();
  await header.waitFor({ state: "hidden" });
}

async function appearance(page, colorScheme) {
  await page.emulateMedia({ colorScheme });
  await page
    .locator('html[data-theme-id="remix"]' + (colorScheme === "dark" ? ".dark" : ":not(.dark)"))
    .waitFor();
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
  const menu = page.locator('[data-slot="sidebar-footer"] [data-slot="sidebar-menu"]');
  for (const colorScheme of ["dark", "light"]) {
    await appearance(page, colorScheme);
    await notice.click();
    const dismiss = page.getByRole("button", { name: "For 1 hour", exact: true });
    await dismiss.click({ trial: true });
    assert(
      await menu.evaluate((el) => el.scrollWidth <= el.clientWidth),
      "Machine notice overflows the footer",
    );
    const warning = await notice.boundingBox();
    const bounds = await menu.boundingBox();
    assert(
      warning.x >= bounds.x && warning.x + warning.width <= bounds.x + bounds.width,
      "Machine notice is clipped",
    );
    await page.keyboard.press("Escape");
    await dismiss.waitFor({ state: "hidden" });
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
    const sidebar = page.getByRole("navigation", { name: "Threads" });
    await sidebar.getByText("New thread", { exact: true }).waitFor();
    await checkSidebarAndNewThread(page, sidebar);
    await configure(page);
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
    await sidebar.getByText(prompt.slice(0, 20)).dblclick();
    const title = page.getByLabel("Thread title", { exact: true });
    await title.fill(threadTitle);
    await title.press("Enter");
    await sidebar.getByText(threadTitle, { exact: true }).waitFor();
    await loadReview(page);
    const details = page.locator("[data-thread-details-panel]");
    const review = details.getByText(pullRequestTitle, { exact: true });
    await review.waitFor();
    await showLineage(page);
    await page.getByRole("button", { name: /^Worked for/ }).click();
    for (const name of agents)
      await page.locator('[data-v2-item-type="subagent"]').getByText(name, { exact: true }).waitFor();

    await page.locator("[data-chat-header]").click();
    const usage = details.locator('[class~="group/limits"]');
    await usage.waitFor();
    if ((await usage.getAttribute("aria-expanded")) === "false") await usage.click();
    await details.getByText("88%", { exact: true }).first().waitFor();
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
      await appearance(page, colorScheme);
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
      const row = details
        .locator("div.flex-wrap")
        .filter({ has: page.getByRole("button", { name: /^Pull request #341/ }) })
        .last();
      await checkUsageBars(details);
      const action = row.getByRole("button", { name: "Merge", exact: true });
      await review.hover();
      const state = await review.evaluate((label) => ({
        lines:
          label.parentElement.offsetHeight / parseFloat(getComputedStyle(label.parentElement).lineHeight),
        row: getComputedStyle(label.closest("div.flex-wrap")).backgroundColor,
        title: getComputedStyle(label.closest("button")).backgroundColor,
      }));
      assert.equal(state.lines, 3);
      assert.notEqual(state.row, "rgba(0, 0, 0, 0)");
      assert.equal(state.title, "rgba(0, 0, 0, 0)", "Avoid nested hover backgrounds");
      await action.hover();
      assert.equal(await row.evaluate((el) => getComputedStyle(el).backgroundColor), state.row);
      await row.hover({ position: { x: 4, y: 4 } });
      assert.equal(await row.evaluate((el) => getComputedStyle(el).backgroundColor), state.row);
      const markers = details.locator("[data-thread-relationships-panel] li .bg-success.rounded-full");
      assert.equal(await markers.count(), agents.length, "Show both completed agents in Lineage");
      for (const element of [review, action, ...(await markers.all())]) {
        assert(
          await element.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
          }),
          "The PR and Lineage must be visible and unobscured in the screenshot",
        );
      }
      const png = await page.screenshot({ animations: "disabled", caret: "hide" });
      assert.equal(png.readUInt32BE(16), 2800);
      assert.equal(png.readUInt32BE(20), 1820);
      shots[colorScheme] = png;
    }
    assert(!shots.dark.equals(shots.light));
    await settled.click();
    await review.click();
    await checkPullRequest(page);
    await checkLineage(page);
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
