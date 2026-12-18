import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import postcss from "postcss";
import inlineImports from "postcss-import";
import metadata from "../src/theme.json";

export async function buildTheme() {
  const from = resolve(import.meta.dir, "../src/theme.css");
  const source = await readFile(from, "utf8");
  const result = await postcss([inlineImports()]).process(source, { from, map: false });
  for (const warning of result.warnings()) throw new Error(warning.toString());

  const files = await readdir(resolve(import.meta.dir, "../src"));
  const areas = files.filter((file) => file.endsWith(".css") && file !== "theme.css");
  const imports = result.messages.filter((message) => message.type === "dependency");
  for (const file of areas) {
    const path = resolve(import.meta.dir, "../src", file);
    if (imports.filter((item) => item.file === path && item.parent === from).length !== 1) {
      throw new Error(`Import ${file} exactly once in theme.css`);
    }
  }

  const license = await readFile(resolve(import.meta.dir, "../LICENSE"), "utf8");
  const css = `/*!\n${license.trim()}\n*/\n\n${result.css}`;
  validateCss(css);
  return { ...metadata, css };
}

export function validateCss(css) {
  if (!css.replace(/\/\*[\s\S]*?\*\//g, "").trim() || css.length > 100_000)
    throw new Error("T3 Code expects 1–100,000 characters of CSS");
  if (/@import\b|\b(?:-webkit-)?image-set\s*\(|\burl\s*\(/i.test(css)) {
    throw new Error("Remix must be self-contained. Remove imports and image references from the output.");
  }
}

if (import.meta.main) {
  const theme = await buildTheme();
  await Bun.write("dist/remix.json", JSON.stringify(theme, null, 2) + "\n");
}
