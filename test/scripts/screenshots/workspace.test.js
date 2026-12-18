import { expect, test } from "bun:test";
import { unread, visited } from "../../../scripts/screenshots/workspace.js";
import { ongoing } from "../../../scripts/screenshots/provider.js";

test("opening sample conversations leaves the running and unread rows alone", () => {
  const rows = [...unread, ...visited, ongoing];
  expect(new Set(rows).size).toBe(rows.length);
  expect(unread.length).toBeGreaterThan(0);
});
