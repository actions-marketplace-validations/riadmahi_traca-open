import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parseConfig, serializeConfig } from "./config.ts";
import { parseItem, serializeItem } from "./item.ts";
import { validateTree, type RepositoryFile } from "./validate-tree.ts";

const ROOT = join(process.cwd(), "examples/qms");

function readExamples(): RepositoryFile[] {
  return readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((path) => statSync(join(ROOT, path)).isFile())
    .sort()
    .map((path) => ({ path, text: readFileSync(join(ROOT, path), "utf8") }));
}

const files = readExamples();

describe("examples/qms", () => {
  test("is a valid tree", () => {
    const tree = validateTree(files);
    expect(tree.problems).toEqual([]);
    expect(tree.items.length).toBeGreaterThanOrEqual(8);
  });

  test.each(
    files.filter(
      (file) =>
        file.path.endsWith(".md") && !file.path.startsWith("documents/"),
    ),
  )("$path round-trips byte for byte", ({ path, text }) => {
    const parsed = parseItem(path, text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(serializeItem(parsed.value)).toBe(text);
  });

  test("traca.yml round-trips byte for byte", () => {
    const text = files.find((file) => file.path === "traca.yml")?.text ?? "";
    expect(text).not.toBe("");
    const parsed = parseConfig(text);
    expect(parsed.ok && serializeConfig(parsed.value)).toBe(text);
  });
});
