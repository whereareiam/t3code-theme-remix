import { createServer } from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { agents, model, ongoing } from "./provider.js";

const projects = {
  Studio: ["Release notes", "Document the icon set", "Review design tokens"],
  Atlas: ["Save a trail as GPX", "Optimize map loading", "Route elevation profile", "Offline map tiles"],
  Echo: [
    "Library empty state",
    "Audio export presets",
    "Playlist shortcuts",
    "Normalize track levels",
    ongoing,
  ],
};

export const unread = ["Playlist shortcuts", "Offline map tiles"];
export const visited = Object.values(projects)
  .flat()
  .filter((name) => name !== ongoing && !unread.includes(name));

async function pairingUrl(server) {
  const lines = createInterface({ input: server.stdout });
  const timer = setTimeout(() => lines.close(), 30000);
  try {
    for await (const line of lines) {
      const match = line.match(/pairingUrl:\s+(http:\/\/127\.0\.0\.1:\d+\/\S+)/);
      if (match) return match[1];
    }
    throw new Error("T3 Code did not provide a loopback pairing URL within 30 seconds");
  } finally {
    clearTimeout(timer);
    server.stdout.resume();
  }
}

export async function withWorkspace(capture) {
  const t3 = execFileSync("which", ["t3"], { encoding: "utf8" }).trim();
  const root = await mkdtemp(join(tmpdir(), "remix-"));
  const bin = join(root, "bin");
  const env = {
    HOME: join(root, "home"),
    USER: "demo",
    LANG: "en_US.UTF-8",
    TMPDIR: root,
    T3CODE_HOME: join(root, "demo"),
    PATH: bin + ":/usr/bin:/bin",
  };
  const options = { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 };
  const cli = (...args) => execFileSync(t3, args, options).trim();
  // Shut down T3 even when the capture is interrupted from the terminal.
  let server;
  function interrupt() {
    process.exitCode = 130;
    server?.kill("SIGTERM");
  }
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    await mkdir(env.HOME);
    await mkdir(bin);
    await symlink(process.execPath, join(bin, "node"));
    await copyFile(join(import.meta.dirname, "provider.js"), join(bin, "codex"));
    await chmod(join(bin, "codex"), 0o700);
    console.log(cli("--version"));
    cli("theme", "set", resolve("dist/remix.json"));
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address();
    probe.close();
    await once(probe, "close");
    await mkdir(join(root, "Echo"));
    server = spawn(
      t3,
      ["--mode", "web", "--host", "127.0.0.1", "--port", String(port), "--no-browser", join(root, "Echo")],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    server.stderr.resume();
    const url = await pairingUrl(server);
    cli("environment", "name", "Studio Mac");
    for (const [project, threads] of Object.entries(projects)) {
      const path = join(root, project);
      await mkdir(path, { recursive: true });
      const git = (...args) => execFileSync("git", args, { ...options, cwd: path });
      git("init", "-b", project === "Echo" ? "feat/waveform" : "main");
      git(
        "-c",
        "user.name=Demo",
        "-c",
        "user.email=demo@example.com",
        "commit",
        "--allow-empty",
        "-m",
        "Initial commit",
      );
      if (project === "Echo") {
        await writeFile(
          join(path, "player.ts"),
          "export const seek = (time: number) => Math.max(0, time);\n",
        );
        await writeFile(join(path, "Waveform.tsx"), "export const duration = 222;\n");
        git("add", ".");
      }
      if (project !== "Echo") cli("project", "add", path);
      for (const name of threads) {
        cli(
          "thread",
          "start",
          "--title",
          name,
          "--provider",
          "codex",
          "--model",
          model,
          ...(name === ongoing ? [] : ["--wait"]),
          path,
          name,
        );
      }
    }
    return await capture(url);
  } finally {
    process.off("SIGTERM", interrupt);
    process.off("SIGINT", interrupt);
    if (server?.pid && server.exitCode == null && server.signalCode == null) {
      const ended = once(server, "exit");
      server.kill("SIGTERM");
      await ended;
    }
    await rm(root, { recursive: true, force: true });
  }
}

// Serve a fictional pull request to the isolated client. T3 owns all of the UI.
export const pullRequestTitle = "Player: Preserve playback state when scrubbing through a waveform";
export const threadTitle = "Waveform scrubbing";

export async function loadReview(page) {
  const now = new Date().toISOString();
  const link = {
    host: "github.com",
    repository: "demo/echo",
    number: 341,
    url: "https://github.com/demo/echo/pull/341",
    source: "manual",
    linkedAt: now,
    stack: null,
    snapshot: {
      state: "open",
      title: pullRequestTitle,
      headBranch: "feat/waveform",
      baseBranch: "main",
      isDraft: false,
      updatedAt: now,
      syncedAt: now,
      mergeability: "mergeable",
      checksState: "passing",
    },
  };
  const checks = [{ name: "Player tests", status: "success", description: null, url: null }];
  const actions = ["merge"];
  const headSha = "a".repeat(40);
  const responses = {
    "pullRequests.detail": {
      ...link.snapshot,
      provider: "github",
      projectTitle: "Echo",
      repository: link.repository,
      number: link.number,
      url: link.url,
      workspaceRoot: "/Echo",
      body: "Drag the waveform to seek while preserving the original playback state.",
      author: { login: "studio", name: "Studio", avatarUrl: null },
      viewer: "demo",
      additions: 84,
      deletions: 17,
      changedFiles: 3,
      headSha,
      createdAt: now,
      mergedAt: null,
      closedAt: null,
      reviewers: [],
      labels: [],
      checks,
      mergeCapabilities: { merge: false, squash: false, rebase: true },
      capabilities: {
        diff: true,
        comment: true,
        actions,
        mergeMethods: ["rebase"],
        search: true,
        review: { inlineComment: true, reply: true, resolve: true, verdicts: [] },
        reviewers: { request: false, listCandidates: false },
      },
      viewerPermissions: { actions, comment: true, resolve: true, verdicts: [], requestReviewers: false },
    },
    "pullRequests.checks": { checks, state: "open" },
    "pullRequests.activity": {
      comments: [],
      commentCount: 0,
      commentsTruncated: false,
      reviewThreads: [],
      commits: [],
    },
    "pullRequests.reviewGuide": { guide: null, run: null, currentHeadSha: headSha },
    "pullRequests.changeBreakdown": null,
  };
  await page.routeWebSocket("ws://127.0.0.1:*/**", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((data) => {
      if (typeof data !== "string" || !data.startsWith("{")) return server.send(data);
      const request = JSON.parse(data);
      if (request.tag === "orchestration.subscribeShell") {
        // A delta would omit the existing demo threads on reload.
        delete request.payload.afterSequence;
        return server.send(JSON.stringify(request));
      }
      if (
        request.payload?.repository === link.repository &&
        request.payload.number === link.number &&
        Object.hasOwn(responses, request.tag)
      ) {
        const value =
          request.tag === "pullRequests.detail"
            ? { ...responses[request.tag], projectId: request.payload.projectId }
            : responses[request.tag];
        return socket.send(
          JSON.stringify({ _tag: "Exit", requestId: request.id, exit: { _tag: "Success", value } }),
        );
      }
      server.send(data);
    });
    server.onMessage((data) => {
      if (typeof data !== "string" || !data.startsWith("{") || !data.includes('"threads"'))
        return socket.send(data);
      const chunk = JSON.parse(data);
      for (const event of chunk.values ?? []) {
        const threads = event?.snapshot?.threads;
        const main = threads?.find((t) => t.title === threadTitle);
        if (!main) continue;
        main.pullRequests = [link];
        // The demo emits completed subAgentActivity items without standalone child runs.
        // Match the shell's active-run fields to those finished items.
        for (const child of threads.filter(
          (t) => t.lineage?.parentThreadId === main.id && agents.includes(t.title),
        )) {
          delete child.activityRunStatus;
          delete child.activityRunStartedAt;
          child.activeProviderThreadId = null;
        }
      }
      socket.send(JSON.stringify(chunk));
    });
  });
  await page.reload();
}
