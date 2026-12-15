import type { CommitText, DiffLine } from "./code.ts";
import type { CodeInput } from "./code-trace.ts";
import { DEFAULT_PREFIXES } from "./index.ts";

/** The alert module of a heart rhythm monitor, made up for these tests. */
// Split so that this file does not carry annotations of its own.
export const req = (ids: string) => `// @${"req"} ${ids}`;

export const commit = (
  sha: string,
  subject: string,
  body: string,
  files: string[],
  date = "2026-11-05T10:00:00Z",
): CommitText => ({
  sha: sha.padEnd(40, "0"),
  parents: ["p".repeat(40)],
  author: "Ada Example",
  email: "ada@example.com",
  date,
  subject,
  message: `${subject}\n\n${body}`,
  files,
});

export const alert = [
  { path: "src/alert.ts", line: 14, text: req("REQ-006, REQ-008") },
  { path: "src/alert.ts", line: 41, text: req("REQ-007") },
  {
    path: "test/alert.test.ts",
    line: 8,
    text: `  it("TEST-007 @${"req"} REQ-007 does not repeat an alert", () => {`,
  },
];

export const added = (path: string, line: number, text: string): DiffLine => ({
  path,
  line,
  text,
  added: true,
});

export const payload = commit(
  "7234272",
  "feat(alert): payload",
  "Implements: REQ-006",
  ["src/alert.ts"],
);
export const flood = commit(
  "bdb9ae4",
  "fix(alert): stop flooding the dashboard",
  "A four-hour episode sent 31 alerts.",
  ["qms/tests/TEST-007.md", "src/alert.ts", "test/alert.test.ts"],
  "2026-11-05T17:40:00Z",
);
export const urgent = commit(
  "f99e37f",
  "feat(alert): mark rapid AF as urgent",
  "Implements: REQ-010",
  ["src/alert.ts"],
  "2026-11-10T08:05:00Z",
);
export const ci = commit("b4d884c", "ci: run the tests", "", [
  ".github/workflows/ci.yml",
]);

export const input = (overrides: Partial<CodeInput> = {}): CodeInput => ({
  lines: alert,
  commits: [urgent, flood, ci, payload],
  diffs: new Map([
    [
      flood.sha,
      [
        added("src/alert.ts", 41, req("REQ-007")),
        added("test/alert.test.ts", 8, alert[2].text),
      ],
    ],
    [
      urgent.sha,
      [
        { ...alert[0], text: req("REQ-006"), added: false },
        added("src/alert.ts", 14, req("REQ-006, REQ-008")),
      ],
    ],
  ]),
  known: new Set(["REQ-001", "REQ-006", "REQ-007", "REQ-008", "TEST-007"]),
  proposed: new Set(),
  prefixes: DEFAULT_PREFIXES,
  qmsFolder: "qms",
  ...overrides,
});

/** `src/signal-quality.ts`: two functions, each under its own `@req`. */
export const signalQuality = [
  { path: "src/signal-quality.ts", line: 8, text: req("REQ-004") },
  { path: "src/signal-quality.ts", line: 20, text: req("REQ-005") },
];

/** A trace of one commit that changed `src/signal-quality.ts` at `line`. */
export const quality = (changed: CommitText, line: number): CodeInput =>
  input({
    lines: signalQuality,
    commits: [changed],
    diffs: new Map([
      [
        changed.sha,
        [
          {
            path: "src/signal-quality.ts",
            line,
            text: "",
            added: true,
            hunk: true,
          },
        ],
      ],
    ]),
    linesAt: new Map([[changed.sha, signalQuality]]),
    known: new Set(["REQ-004", "REQ-005"]),
  });
