import { describe, expect, test } from "vitest";
import {
  fileReferences,
  isCodeFile,
  isSkipped,
  parseChanges,
  trailersOf,
} from "./code.ts";
import { DEFAULT_PREFIXES } from "./kinds.ts";

describe("fileReferences", () => {
  test("an annotation in code implements", () => {
    const refs = fileReferences(
      "src/alarm.ts",
      "// @req REQ-002, REQ-003\nexport function alarm() {}\n",
      DEFAULT_PREFIXES,
    );
    expect(refs.map((r) => [r.id, r.relation, r.line])).toEqual([
      ["REQ-002", "implements", 1],
      ["REQ-003", "implements", 1],
    ]);
  });

  test("a test name verifies, once even with an annotation", () => {
    const refs = fileReferences(
      "src/alarm.test.ts",
      'it("@req REQ-002 sounds within 2 s", () => {});\ndef test_REQ_003(): pass\n',
      DEFAULT_PREFIXES,
    );
    expect(refs.map((r) => [r.id, r.relation, r.line])).toEqual([
      ["REQ-002", "verifies", 1],
      ["REQ-003", "verifies", 2],
    ]);
  });

  test("a Python test function names its requirement", () => {
    const refs = fileReferences(
      "tests/test_alarm.py",
      "def test_REQ_003_battery():\n",
      DEFAULT_PREFIXES,
    );
    expect(refs.map((r) => r.id)).toEqual(["REQ-003"]);
  });

  test("an id in a URL, a path or plain text is no reference", () => {
    const refs = fileReferences(
      "src/a.ts",
      "// see https://example.com/REQ-001 and docs/REQ-002.md, REQ-003\n",
      DEFAULT_PREFIXES,
    );
    expect(refs).toEqual([]);
  });
});

describe("trailersOf", () => {
  test("reads Implements and Verifies, not a fenced block", () => {
    const message =
      "feat: alarm\n\n```\nImplements: REQ-009\n```\n\nImplements: REQ-002\nVerifies: REQ-002, REQ-003\n";
    expect(trailersOf(message, DEFAULT_PREFIXES)).toEqual([
      { id: "REQ-002", relation: "implements" },
      { id: "REQ-002", relation: "verifies" },
      { id: "REQ-003", relation: "verifies" },
    ]);
  });
});

describe("isCodeFile", () => {
  test("leaves out records and documentation", () => {
    expect(isCodeFile("qms/requirements/REQ-001.md", "qms")).toBe(false);
    expect(isCodeFile("README.md", "qms")).toBe(false);
    expect(isCodeFile("src/alarm.ts", "qms")).toBe(true);
  });
});

describe("isSkipped", () => {
  test("leaves out dependencies and build output", () => {
    expect(isSkipped("node_modules/x/index.js")).toBe(true);
    expect(isSkipped("web/dist/app.js")).toBe(true);
    expect(isSkipped("src/alarm.ts")).toBe(false);
  });
});

describe("parseChanges", () => {
  test("reads the lines a commit added and removed, and where each block starts", () => {
    const output = [
      "diff --git a/src/alarm.ts b/src/alarm.ts",
      "--- a/src/alarm.ts",
      "+++ b/src/alarm.ts",
      "@@ -3,1 +3,2 @@ export function alarm() {",
      "-  return 5;",
      "+  // @req REQ-002",
      "+  return 10;",
    ].join("\n");
    expect(parseChanges(output, /REQ-/)).toEqual([
      {
        path: "src/alarm.ts",
        line: 3,
        from: 3,
        text: "",
        added: true,
        hunk: true,
      },
      { path: "src/alarm.ts", line: 3, text: "  // @req REQ-002", added: true },
    ]);
  });
});
