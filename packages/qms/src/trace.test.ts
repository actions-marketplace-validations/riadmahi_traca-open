import { describe, expect, test } from "vitest";
import { fileReferences } from "./code.ts";
import { DEFAULT_PREFIXES } from "./kinds.ts";
import { trace } from "./trace.ts";
import { validateTree } from "./validate-tree.ts";

const file = (path: string, front: string) => ({
  path,
  text: `---\n${front}\n---\n`,
});

const tree = validateTree([
  file("needs/NEED-001.md", "id: NEED-001\ntitle: See the level"),
  file(
    "needs/NEED-002.md",
    "id: NEED-002\ntitle: Quiet\nvalidation: usability-study",
  ),
  file(
    "requirements/REQ-001.md",
    "id: REQ-001\ntitle: Show it\nlinks:\n  satisfies: [NEED-001]",
  ),
  file(
    "requirements/REQ-002.md",
    "id: REQ-002\ntitle: Alarm\nlinks:\n  mitigates: [RISK-001]",
  ),
  file(
    "requirements/REQ-003.md",
    "id: REQ-003\ntitle: Label\nverification: inspection",
  ),
  file(
    "risks/RISK-001.md",
    "id: RISK-001\ntitle: Unnoticed\nseverity: 4\nprobability: 3",
  ),
  file(
    "risks/RISK-002.md",
    "id: RISK-002\ntitle: Silent stop\nseverity: 3\nprobability: 2",
  ),
  file(
    "risks/RISK-003.md",
    "id: RISK-003\ntitle: Glare\nseverity: 1\nprobability: 2",
  ),
  file(
    "tests/TEST-001.md",
    "id: TEST-001\ntitle: Shows\nlinks:\n  verifies: [REQ-001, REQ-404]",
  ),
]);

describe("trace", () => {
  const result = trace({
    tree,
    prefixes: DEFAULT_PREFIXES,
    references: [
      ...fileReferences(
        "src/alarm.ts",
        "// @req REQ-002\n// @req REQ-022\n",
        DEFAULT_PREFIXES,
      ),
    ],
    commits: [
      {
        sha: "a".repeat(40),
        parents: ["b".repeat(40)],
        subject: "feat: alarm",
        message: "feat: alarm\n\nImplements: REQ-020\n",
        files: [],
      },
      {
        sha: "c".repeat(40),
        parents: ["b".repeat(40)],
        subject: "fix: alarm",
        message: "fix: alarm\n",
        files: ["src/alarm.ts"],
      },
    ],
  });

  test("lists each requirement with what traces to it", () => {
    expect(result.rows.map((row) => [row.id, row.verifiedBy])).toEqual([
      ["REQ-001", ["TEST-001"]],
      ["REQ-002", []],
      ["REQ-003", []],
    ]);
    expect(result.rows[1].implementedAt.map((ref) => ref.line)).toEqual([1]);
  });

  test("finds every kind of gap", () => {
    expect(
      result.gaps.map((gap) => [
        gap.kind,
        "id" in gap ? gap.id : gap.sha.slice(0, 1),
      ]),
    ).toEqual([
      ["untested", "REQ-002"],
      ["need-not-validated", "NEED-001"],
      ["risk-not-reduced", "RISK-002"],
      ["control-not-verified", "REQ-002"],
      ["dangling-link", "TEST-001"],
      ["unknown-id-in-code", "REQ-022"],
      ["unknown-id-in-commit", "REQ-020"],
      ["commit-without-trailer", "c"],
    ]);
  });

  test("suggests the id that was likely meant", () => {
    const unknown = result.gaps.find(
      (gap) => gap.kind === "unknown-id-in-code",
    );
    expect(unknown).toMatchObject({ meant: "REQ-002" });
  });

  test("counts what is verified and validated", () => {
    expect(result.counts).toEqual({
      requirements: 3,
      tested: 1,
      verified: 2,
      needs: 2,
      validated: 1,
      risks: 3,
    });
  });
});

describe("trace, with what the commits changed", () => {
  const code = fileReferences(
    "src/alarm.ts",
    "// @req REQ-002\nexport const DELAY = 10;\n",
    DEFAULT_PREFIXES,
  );
  const commit = (
    sha: string,
    message: string,
    files: string[],
    date: string,
  ) => ({
    sha: sha.padEnd(40, "0"),
    parents: ["p".repeat(40)],
    author: "Ada Example",
    email: "ada@example.com",
    date,
    subject: message.split("\n")[0],
    message,
    files,
  });
  const tune = commit(
    "1a2b3c4",
    "fix: wait longer",
    ["src/alarm.ts"],
    "2026-11-02T10:00:00Z",
  );
  const comment = commit(
    "5d6e7f8",
    "docs: say why",
    ["src/alarm.ts"],
    "2026-11-03T10:00:00Z",
  );
  const diffs = new Map([
    [
      tune.sha,
      [
        {
          path: "src/alarm.ts",
          line: 2,
          from: 2,
          text: "",
          added: true,
          hunk: true as const,
        },
        {
          path: "src/alarm.ts",
          line: 2,
          text: "export const DELAY = 5;",
          added: false,
        },
        {
          path: "src/alarm.ts",
          line: 2,
          text: "export const DELAY = 10;",
          added: true,
        },
      ],
    ],
    [
      comment.sha,
      [
        {
          path: "src/alarm.ts",
          line: 1,
          from: 1,
          text: "",
          added: true,
          hunk: true as const,
        },
        { path: "src/alarm.ts", line: 1, text: "// the alarm", added: false },
        {
          path: "src/alarm.ts",
          line: 1,
          text: "// the alarm, held",
          added: true,
        },
      ],
    ],
  ]);
  const gapsOf = (commits: ReturnType<typeof commit>[]) =>
    trace({
      tree,
      prefixes: DEFAULT_PREFIXES,
      references: code,
      commits,
      diffs,
      linesAt: new Map([[tune.sha, code]]),
    }).gaps.filter((gap) => gap.kind.includes("commit"));

  test("leaves alone a commit that only changed comments", () => {
    expect(gapsOf([comment])).toEqual([]);
  });

  test("says what a commit without a trailer likely did, and how to settle it", () => {
    expect(gapsOf([tune])).toEqual([
      {
        kind: "commit-without-trailer",
        sha: tune.sha,
        subject: "fix: wait longer",
        likely: [{ id: "REQ-002", relation: "implements" }],
        fix: 'git commit --allow-empty -m "chore: trace 1a2b3c4" -m "Implements: REQ-002"',
      },
    ]);
  });

  test("a follow-up commit naming it settles the commit, and a wrong id it cited", () => {
    const wrong = commit(
      "9a8b7c6",
      "feat: alarm\n\nImplements: REQ-020",
      [],
      "2026-11-01T10:00:00Z",
    );
    const followUp = commit(
      "abcdef1",
      "chore: trace 1a2b3c4 and 9a8b7c6\n\nImplements: REQ-002",
      [],
      "2026-11-04T10:00:00Z",
    );
    const result = trace({
      tree,
      prefixes: DEFAULT_PREFIXES,
      references: code,
      commits: [followUp, tune, wrong],
      diffs,
    });
    expect(result.gaps.filter((gap) => gap.kind.includes("commit"))).toEqual(
      [],
    );
    expect(result.tracedLater).toEqual([
      { sha: tune.sha, subject: "fix: wait longer", tracedBy: followUp.sha },
    ]);
  });
});
