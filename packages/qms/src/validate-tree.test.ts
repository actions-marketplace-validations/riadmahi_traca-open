import { describe, expect, test } from "vitest";
import { validateTree } from "./validate-tree.ts";

const file = (path: string, front: string) => ({
  path,
  text: `---\n${front}\n---\n`,
});

describe("validateTree", () => {
  test("an empty folder is a valid project", () => {
    expect(validateTree([])).toMatchObject({ items: [], problems: [] });
  });

  test("finds links to nothing and to the wrong kind", () => {
    const { problems } = validateTree([
      file("needs/NEED-001.md", "id: NEED-001\ntitle: Read the level"),
      file(
        "tests/TEST-001.md",
        "id: TEST-001\ntitle: Level\nlinks:\n  verifies: [REQ-009, NEED-001]",
      ),
    ]);
    expect(problems.map((p) => [p.code, p.line])).toEqual([
      ["unknown-reference", 5],
      ["forbidden-link", 5],
    ]);
  });

  test("finds an id used twice and proposes the next free one", () => {
    const { problems } = validateTree([
      file("requirements/REQ-001.md", "id: REQ-001\ntitle: A"),
      file("requirements/sub/REQ-001.md", "id: REQ-001\ntitle: B"),
    ]);
    expect(problems).toHaveLength(2);
    expect(problems[0].message).toMatch(/REQ-002/);
  });

  test("a file sits in the folder of its kind, named after its id", () => {
    const { problems } = validateTree([
      file("risks/REQ-001.md", "id: REQ-001\ntitle: A"),
      file("requirements/other.md", "id: REQ-002\ntitle: B"),
    ]);
    expect(problems.map((p) => p.code)).toEqual([
      "misplaced-file",
      "misplaced-file",
    ]);
  });

  test("ignores documents and free notes", () => {
    const { items, problems } = validateTree([
      { path: "documents/plan.md", text: "# Plan\n" },
      { path: "README.md", text: "# About\n" },
    ]);
    expect(items).toEqual([]);
    expect(problems).toEqual([]);
  });

  test("uses the prefixes of traca.yml", () => {
    const { items, problems } = validateTree([
      { path: "traca.yml", text: "prefixes:\n  requirement: SRS\n" },
      file("requirements/SRS-001.md", "id: SRS-001\ntitle: A"),
    ]);
    expect(problems).toEqual([]);
    expect(items[0].kind).toBe("requirement");
  });

  test("a step may not name a requirement the test leaves out", () => {
    const { problems } = validateTree([
      file("requirements/REQ-001.md", "id: REQ-001\ntitle: A"),
      file("requirements/REQ-002.md", "id: REQ-002\ntitle: B"),
      file(
        "tests/TEST-001.md",
        "id: TEST-001\ntitle: T\nmethod: manual\nsteps:\n  - action: Check REQ-002\nlinks:\n  verifies: [REQ-001]",
      ),
    ]);
    expect(problems.map((p) => p.code)).toEqual(["step-not-verified"]);
  });

  test("with levels, a requirement sits in its level's folder", () => {
    const { problems } = validateTree([
      {
        path: "traca.yml",
        text: "levels:\n  - name: System\n    prefix: SYS\n    folder: requirements/system\n  - name: Software\n    prefix: SW\n    folder: requirements/software\n    parent: SYS\n",
      },
      file("requirements/system/SYS-001.md", "id: SYS-001\ntitle: A"),
      file(
        "requirements/system/SW-001.md",
        "id: SW-001\ntitle: B\nlinks:\n  derives_from: [SYS-001]",
      ),
    ]);
    expect(problems.map((p) => p.code)).toEqual(["misplaced-file"]);
  });
});
