import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { validateTree } from "./validate-tree.ts";

const root = fileURLToPath(new URL("../../../examples/qms", import.meta.url));

function walk(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

test("the example qms/ folder follows the format", () => {
  const files = walk(root).map((path) => ({
    path: relative(root, path).split("\\").join("/"),
    text: readFileSync(path, "utf8"),
  }));
  const { items, problems } = validateTree(files);
  expect(problems).toEqual([]);
  expect(items.length).toBeGreaterThan(5);
});
