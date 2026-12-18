import { expect, test } from "bun:test";
import { conversation, agents } from "../../../scripts/screenshots/provider.js";

test("the screenshot conversation completes the same two subagents it started", () => {
  const items = [...conversation("/demo/Echo")];
  const events = items.filter((item) => item.type === "subAgentActivity");
  const start = events.filter((item) => item.kind === "started");
  const end = events.filter((item) => item.kind === "completed");
  expect(start.map((item) => item.agentPath)).toEqual(agents);
  expect(new Set(start.map((item) => item.agentThreadId)).size).toBe(2);
  expect(end.map((item) => item.agentThreadId)).toEqual(start.map((item) => item.agentThreadId));
  expect(items.at(-1).phase).toBe("final_answer");
});
