import { describe, expect, test } from "vitest";
import { isCodeFile, needsDiff, type Cite, type DiffLine } from "./code.ts";
import { citedIds, traceCode, type CodeTrace } from "./code-trace.ts";
import {
  added,
  alert,
  ci,
  commit,
  flood,
  input,
  payload,
  quality,
  req,
  urgent,
} from "./code-trace.fixture.ts";
import { DEFAULT_PREFIXES } from "./index.ts";

/** What the trace says about one item. */
function codeOf(trace: CodeTrace, id: string) {
  const cites = (found: { cites: Cite[] }) =>
    found.cites.some((cite) => cite.id === id);
  return {
    commits: trace.commits.filter(cites),
    tracedLater: trace.tracedLater.filter(cites),
    unknown: trace.unknown.filter(
      (found) => found.meant === id && !found.correctedBy,
    ),
  };
}

describe("isCodeFile", () => {
  test("keeps code and tests, not records or documentation", () => {
    expect(isCodeFile("src/alert.ts", "qms")).toBe(true);
    expect(isCodeFile("test/test_alarm.py", "qms")).toBe(true);
    expect(isCodeFile("qms/requirements/REQ-001.md", "qms")).toBe(false);
    expect(isCodeFile("docs/guide/SETUP.md", "qms")).toBe(false);
  });
});

describe("traceCode", () => {
  test("finds the annotations and test names, with file and line", () => {
    const { references } = traceCode(input());
    expect(
      references.map((r) => `${r.path}:${r.line} ${r.relation} ${r.id}`),
    ).toEqual([
      "src/alert.ts:14 implements REQ-006",
      "src/alert.ts:14 implements REQ-008",
      "src/alert.ts:41 implements REQ-007",
      "test/alert.test.ts:8 verifies TEST-007",
      "test/alert.test.ts:8 verifies REQ-007",
    ]);
  });

  test("lists the commits whose trailers cite an item", () => {
    const trace = traceCode(input());
    expect(codeOf(trace, "REQ-006").commits.map((c) => c.sha)).toEqual([
      payload.sha,
    ]);
  });

  test("catches a commit that changed traced code with no trailer, and suggests what it did", () => {
    const { untraced } = traceCode(input());
    expect(untraced).toEqual([
      expect.objectContaining({
        sha: flood.sha,
        likely: [
          { id: "REQ-007", relation: "implements" },
          { id: "REQ-007", relation: "verifies" },
        ],
      }),
    ]);
  });

  // a comment changes no behaviour: no trailer is due.
  test("leaves alone a commit that only changed comments in traced code", () => {
    const docs = commit("473ebb0", "docs(rr): name the unit", "", [
      "src/alert.ts",
    ]);
    const { untraced } = traceCode(
      input({
        commits: [docs],
        diffs: new Map([
          [
            docs.sha,
            [
              {
                path: "src/alert.ts",
                line: 3,
                from: 2,
                text: "",
                added: true,
                hunk: true,
              },
              added("src/alert.ts", 3, "/** The interval, in milliseconds. */"),
            ],
          ],
        ]),
      }),
    );
    expect(untraced).toEqual([]);
  });

  test("leaves alone a commit that touches no traced code", () => {
    const { untraced } = traceCode(input());
    expect(untraced.map((c) => c.sha)).not.toContain(ci.sha);
  });

  test("suggests nothing when the touched code implements several requirements", () => {
    const tweak = commit("df4af76", "feat(alert): clock sync", "", [
      "src/alert.ts",
    ]);
    const { untraced } = traceCode(input({ commits: [tweak] }));
    expect(untraced).toEqual([
      expect.objectContaining({ sha: tweak.sha, likely: [] }),
    ]);
  });

  test("flags an id that does not exist, and the one its change added", () => {
    const { unknown } = traceCode(input());
    expect(unknown).toEqual([
      expect.objectContaining({
        id: "REQ-010",
        proposed: false,
        meant: "REQ-008",
        where: { commit: expect.objectContaining({ sha: urgent.sha }) },
      }),
    ]);
    expect(codeOf(traceCode(input()), "REQ-008").unknown).toHaveLength(1);
  });

  test("flags an annotation or test name citing an id that does not exist", () => {
    const { unknown } = traceCode(
      input({ lines: [{ path: "src/rr.ts", line: 3, text: req("REQ-0001") }] }),
    );
    expect(unknown.filter((found) => "line" in found.where)).toEqual([
      expect.objectContaining({
        id: "REQ-0001",
        meant: "REQ-001",
        where: { line: expect.objectContaining({ path: "src/rr.ts" }) },
      }),
    ]);
  });

  test("tells an id reserved for a change in review apart from an unknown one", () => {
    const { unknown } = traceCode(
      input({
        lines: [
          ...alert,
          { path: "src/alert.ts", line: 60, text: req("REQ-009") },
        ],
        proposed: new Set(["REQ-009"]),
      }),
    );
    expect(unknown.find((found) => found.id === "REQ-009")).toMatchObject({
      proposed: true,
    });
  });

  test("a follow-up commit naming the earlier ones traces them", () => {
    const followUp = commit(
      "b871dd7",
      "chore(alert): trace the alert fixes",
      `bdb9ae4 implemented REQ-007 and ${urgent.sha.slice(0, 7)} meant REQ-008.\n\nImplements: REQ-007, REQ-008`,
      [],
      "2026-12-13T13:00:00Z",
    );
    const trace = traceCode(
      input({ commits: [followUp, urgent, flood, ci, payload] }),
    );
    expect(trace.untraced).toEqual([]);
    expect(trace.unknown[0].correctedBy).toBe(followUp.sha);
    expect(trace.unknown.filter((found) => !found.correctedBy)).toEqual([]);
    const req007 = codeOf(trace, "REQ-007");
    expect(req007.commits).toEqual([
      expect.objectContaining({
        sha: followUp.sha,
        traces: [urgent.sha, flood.sha],
        empty: true,
      }),
    ]);
    expect(codeOf(trace, "REQ-006").commits).toEqual([
      expect.objectContaining({ sha: payload.sha, empty: false }),
    ]);
    // settled, yet the commit that had no trailer stays on record.
    expect(req007.tracedLater).toEqual([
      expect.objectContaining({
        sha: flood.sha,
        tracedBy: followUp.sha,
        cites: [
          { id: "REQ-007", relation: "implements" },
          { id: "REQ-008", relation: "implements" },
        ],
      }),
    ]);
    // A commit with a trailer, even a wrong one, is not "without trailer".
    expect(trace.tracedLater.map((found) => found.sha)).toEqual([flood.sha]);
  });
});

describe("traceCode, from what each commit changed", () => {
  // the requirement of the function a commit changed, not a blank.
  test("suggests the requirement right above the code a commit changed", () => {
    const refactor = commit(
      "ed2421a",
      "refactor(quality): count the windows once",
      "",
      ["src/signal-quality.ts"],
    );
    expect(traceCode(quality(refactor, 22)).untraced).toEqual([
      expect.objectContaining({
        sha: refactor.sha,
        likely: [{ id: "REQ-005", relation: "implements" }],
      }),
    ]);
  });

  test("does not guess from where a new test sits among the others", () => {
    const clock = commit("df4af76", "feat(alert): clock sync", "", [
      "test/alert.test.ts",
    ]);
    const hunk = {
      path: "test/alert.test.ts",
      line: 20,
      text: "",
      added: true,
      hunk: true as const,
    };
    const { untraced } = traceCode(
      input({
        commits: [clock],
        diffs: new Map([[clock.sha, [hunk]]]),
        linesAt: new Map([[clock.sha, alert]]),
      }),
    );
    expect(untraced[0].likely).toEqual([]);
  });

  // naming a commit in passing does not trace it; only a follow-up does.
  test("a commit that changes code and mentions an older one leaves it untraced", () => {
    const clock = commit("df4af76", "feat(alert): clock sync", "", [
      "src/alert.ts",
    ]);
    const linked = commit(
      "0dce369",
      "chore(alert): link the clock sync check",
      "The code itself was added in df4af76.\n\nImplements: REQ-008",
      ["src/alert.ts"],
      "2026-12-13T09:00:00Z",
    );
    const trace = traceCode(input({ commits: [linked, clock] }));
    expect(trace.untraced.map((c) => c.sha)).toEqual([clock.sha]);
    expect(trace.commits[0].traces).toEqual([]);
  });

  // every change to the software, with the requirements whose code it changed.
  test("lists every commit outside the records, with the requirements of the code it changed", () => {
    const testOnly = commit(
      "9c5aa4f",
      "test(alert): rapid AF is urgent",
      "Verifies: REQ-008",
      ["test/alert.test.ts"],
    );
    const records = commit("15b4e4d", "docs(qms): requirements", "", [
      "qms/requirements/REQ-008.md",
    ]);
    const { changes } = traceCode(
      input({ commits: [testOnly, records, urgent, flood, ci] }),
    );
    expect(
      changes.map((change) => [change.sha.slice(0, 7), change.requirements]),
    ).toEqual([
      // A test changes no control; annotated code not read is not guessed.
      ["9c5aa4f", []],
      ["f99e37f", undefined],
      ["bdb9ae4", undefined],
      ["b4d884c", []],
    ]);
  });

  // the controls of a commit are those its diff changed, as annotated then.
  test("reads the controls a commit changed from its diff and the code before it", () => {
    const before = [
      req("REQ-006"),
      "export function urgency(meanBpm: number) {",
      '  return "routine";',
      "}",
    ].join("\n");
    const hunk = (line: number, from: number): DiffLine => ({
      path: "src/alert.ts",
      line,
      from,
      text: "",
      added: true,
      hunk: true,
    });
    const { changes } = traceCode(
      input({
        commits: [urgent],
        diffs: new Map([
          [
            urgent.sha,
            [
              hunk(1, 0),
              added("src/alert.ts", 1, req("REQ-008")),
              hunk(4, 3),
              {
                ...added("src/alert.ts", 3, '  return "routine";'),
                added: false,
              },
              added(
                "src/alert.ts",
                4,
                '  return meanBpm > 150 ? "urgent" : "routine";',
              ),
            ],
          ],
        ]),
        before: new Map([[urgent.sha, new Map([["src/alert.ts", before]])]]),
      }),
    );
    // REQ-008's annotation is new: only REQ-006 was there to be changed.
    expect(changes[0].requirements).toEqual(["REQ-006"]);
  });

  // an id an old commit cited by mistake is taken, even with no item.
  test("lists every id cited, known or not", () => {
    expect(citedIds(traceCode(input())).sort()).toEqual([
      "REQ-006",
      "REQ-007",
      "REQ-008",
      "REQ-010",
      "TEST-007",
    ]);
  });
});

describe("needsDiff", () => {
  const options = {
    known: new Set(["REQ-006"]),
    prefixes: DEFAULT_PREFIXES,
    qmsFolder: "qms",
  };

  test("reads a commit without a trailer that changed code", () => {
    expect(needsDiff(flood, options)).toBe(true);
  });

  test("reads a commit citing an unknown id, not one citing known ids", () => {
    expect(needsDiff(urgent, options)).toBe(true);
    expect(needsDiff(payload, options)).toBe(false);
  });

  test("skips a commit that changed only records", () => {
    const records = commit("aaaaaaa", "docs(qms): needs", "", [
      "qms/needs/NEED-001.md",
    ]);
    expect(needsDiff(records, options)).toBe(false);
  });
});
