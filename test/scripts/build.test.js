import { expect, test } from "bun:test";
import { buildTheme, validateCss } from "../../scripts/build.js";
import metadata from "../../src/theme.json";

test("packages a T3 Code v1 theme with both palettes", async () => {
  const { css, ...theme } = await buildTheme();
  expect(theme).toEqual(metadata);
  expect(theme.version).toBe(1);
  expect(theme.name).toBe("Remix for T3 Code");
  expect(theme.appearance).toBe("dark");
  expect(Object.keys(theme.variants)).toEqual(["light"]);
  expect(Object.keys(theme.colors).sort()).toEqual(Object.keys(theme.variants.light).sort());
  for (const palette of [theme.colors, theme.variants.light]) {
    for (const [role, color] of Object.entries(palette)) {
      expect(role).toMatch(/^[a-zA-Z][a-zA-Z0-9]{0,63}$/);
      expect(color).toMatch(/^#[a-f0-9]{6}$/i);
    }
  }
  expect(css).toContain("[data-thread-item]");
  expect(css).toContain("[data-chat-composer-footer-controls]");
  expect(css).toContain('[data-v2-item-type="subagent"]');
  expect(css).toContain("[data-thread-details-card]");
});

test("includes the full MIT notice in the standalone download", async () => {
  const license = await Bun.file(new URL("../../LICENSE", import.meta.url)).text();
  const { css } = await buildTheme();
  expect(license).toStartWith("MIT License");
  expect(css).toStartWith(`/*!\n${license.trim()}\n*/`);
});

test("rejects oversized or empty stylesheets and unresolved resources", () => {
  for (const input of [
    " ",
    "/*! license only */",
    "x".repeat(100001),
    '@import "a.css";',
    "image-set('x')",
    "URL(https://example.org)",
  ]) {
    expect(() => validateCss(input)).toThrow();
  }
});
