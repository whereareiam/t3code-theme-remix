#!/usr/bin/env node
// A local Codex app-server fixture. Commands below are timeline data only.
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

export const model = "gpt-6.3-astra";
export const prompt =
  "Let me scrub through a track by dragging on the waveform. If I start with the player paused, keep it paused when I let go.";
export const questionPrompt = "Choose an audio export format";
export const ongoing = "Check audio latency";
export const agents = ["Review seek behavior", "Test keyboard controls"];
const version = "0.170.0";

function message(text, phase = "commentary") {
  return { type: "agentMessage", id: randomUUID(), text, phase };
}

export function* conversation(cwd) {
  function command(command) {
    return {
      type: "commandExecution",
      id: randomUUID(),
      command,
      cwd,
      commandActions: [],
      status: "completed",
      durationMs: 850,
      aggregatedOutput: "",
      exitCode: 0,
    };
  }
  yield message("I’ll check how the player handles seeking and test both playback states.");
  yield* [
    "ls src/player",
    "cat src/player/Waveform.tsx",
    "cat src/player/player.ts",
    "ls test",
    "cat test/seek.test.ts",
    "bun test seek",
  ].map(command);
  const children = agents.map((agentPath) => ({
    type: "subAgentActivity",
    agentPath,
    agentThreadId: randomUUID(),
  }));
  for (const kind of ["started", "completed"]) {
    for (const child of children) yield { ...child, id: randomUUID(), kind };
  }
  yield message(
    "The player was calling `play()` after every seek. I’ll have it remember whether audio was playing when you started dragging.",
  );
  yield* ["bun test seek", "bun test player", "bun run typecheck"].map(command);
  yield message(
    `You can now **drag anywhere on the waveform** to seek. The timestamp follows the pointer, and releasing it restores the original playback state.

| When you start | While dragging | On release |
| --- | --- | --- |
| Playing | Audio pauses | Playback resumes |
| Paused | Audio stays paused | Stays paused |

**18 tests passed**, including keyboard seeking and dragging past the end of a track.`,
    "final_answer",
  );
}

function send(payload) {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

async function serve() {
  const threads = new Map();
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (id == null) continue;
    const reply = (result) => send({ id, result });
    switch (method) {
      case "initialize":
        reply({
          userAgent: "codex-cli/" + version,
          platformFamily: "unix",
          platformOs: process.platform,
          codexHome: process.env.HOME,
        });
        break;
      case "account/read":
        reply({
          account: { type: "chatgpt", email: "demo@example.com", planType: "pro" },
          requiresOpenaiAuth: true,
        });
        break;
      case "model/list":
        reply({
          data: [
            {
              id: model,
              model,
              displayName: "GPT-6.3-Astra",
              description: "Coding",
              hidden: false,
              isDefault: true,
              supportedReasoningEfforts: [{ reasoningEffort: "high", description: "High" }],
              defaultReasoningEffort: "high",
              inputModalities: ["text", "image"],
              supportsPersonality: false,
              upgrade: null,
            },
          ],
          nextCursor: null,
        });
        break;
      case "account/rateLimits/read":
        reply({
          rateLimits: {
            limitId: "codex",
            primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: null },
            secondary: { usedPercent: 28, windowDurationMins: 10080, resetsAt: null },
            planType: "pro",
            credits: null,
          },
        });
        break;
      case "config/read":
        reply({ config: {}, origins: {}, layers: [] });
        break;
      case "skills/list":
        reply({ data: [] });
        break;
      case "thread/start": {
        const threadId = randomUUID(),
          now = Math.floor(Date.now() / 1000),
          cwd = params.cwd;
        threads.set(threadId, cwd);
        reply({
          thread: {
            id: threadId,
            projectId: null,
            sessionId: threadId,
            name: null,
            preview: "",
            ephemeral: true,
            modelProvider: "openai",
            createdAt: now,
            updatedAt: now,
            status: { type: "idle" },
            path: null,
            cwd,
            cliVersion: version,
            source: "appServer",
            gitInfo: null,
            turns: [],
          },
          model,
          modelProvider: "openai",
          cwd,
          approvalsReviewer: "user",
          approvalPolicy: "never",
          sandbox: { type: "readOnly" },
          reasoningEffort: "high",
        });
        break;
      }
      case "thread/inject_items":
      case "thread/name/set":
        reply({});
        break;
      case "turn/start": {
        const { threadId, input } = params;
        const text = input.map((item) => item.text).join("");
        const turn = { id: randomUUID(), items: [], status: "inProgress", error: null };
        const notify = (method, values) => send({ method, params: { threadId, ...values } });
        reply({ turn });
        notify("turn/started", { turn });
        if (text.includes(ongoing)) break;
        if (text.includes(questionPrompt)) {
          send({
            id: randomUUID(),
            method: "item/tool/requestUserInput",
            params: {
              threadId,
              turnId: turn.id,
              itemId: randomUUID(),
              isBlocking: true,
              questions: [
                {
                  id: "format",
                  header: "Question",
                  question: "Which format should I use for the exported track?",
                  isOther: true,
                  isSecret: false,
                  options: ["FLAC", "WAV", "MP3"].map((label) => ({ label, description: "" })),
                },
              ],
            },
          });
          break;
        }
        const items = text.includes(prompt)
          ? conversation(threads.get(threadId))
          : [message("Done.", "final_answer")];
        for (const item of items) {
          // Keep both rows active long enough for T3 to display a duration.
          if (item.type === "subAgentActivity" && item.kind === "completed" && item.agentPath === agents[0])
            await delay(1200);
          notify("item/started", {
            turnId: turn.id,
            item: "status" in item ? { ...item, status: "inProgress" } : item,
            startedAtMs: Date.now(),
          });
          notify("item/completed", { turnId: turn.id, item, completedAtMs: Date.now() });
        }
        notify("turn/completed", { turn: { ...turn, status: "completed" } });
        break;
      }
      default:
        send({ id, error: { code: -32601, message: "Unsupported demo request " + method } });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--version")) console.log("codex-cli " + version);
  else if (process.argv[2] === "app-server") await serve();
  else if (process.argv[2] === "login" && process.argv[3] === "status")
    console.log("Logged in using ChatGPT");
  else process.exitCode = 1;
}
