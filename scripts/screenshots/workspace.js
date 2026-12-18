import { createServer } from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { model, ongoing } from "./provider.js";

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
