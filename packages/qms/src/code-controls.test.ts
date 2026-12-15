import { describe, expect, test } from "vitest";
import { changedControls, changesBehaviour } from "./code-controls.ts";
import type { DiffLine } from "./code.ts";
import { req } from "./code-trace.fixture.ts";
import { DEFAULT_PREFIXES } from "./index.ts";

const PATH = "src/alert.ts";

/** src/alert.ts of the made-up monitor, as it stood before d9b68c5. */
const before = [
  'import type { Episode } from "./episodes.ts";', // 1
  "", // 2
  "export type Alert = {", // 3
  '  priority: "routine" | "urgent";', // 4
  "  clockSynced: boolean;", // 5
  "};", // 6
  "", // 7
  "/** The alert the clinic dashboard shows for a possible AF episode. */", // 8
  req("REQ-006, REQ-008"), // 9
  "export function afAlert(", // 10
  "  meanBpm: number,", // 11
  "): Alert {", // 12
  "  return {", // 13
  '    priority: meanBpm > RAPID_BPM ? "urgent" : "routine",', // 14
  "  };", // 15
  "}", // 16
  "", // 17
  "/** Minutes during which the same episode is not alerted again. */", // 18
  "export const REPEAT_SILENCE_MINUTES = 60;", // 19
].join("\n");

const hunk = (from: number, line = from): DiffLine => ({
  path: PATH,
  line,
  from,
  text: "",
  added: true,
  hunk: true,
});
const plus = (text: string, line = 0): DiffLine => ({
  path: PATH,
  line,
  text,
  added: true,
});
const minus = (text: string, line: number): DiffLine => ({
  path: PATH,
  line,
  text,
  added: false,
});

const controls = (diff: DiffLine[], text = before) =>
  changedControls(diff, new Map([[PATH, text]]), DEFAULT_PREFIXES);

describe("changedControls", () => {
  test("a change inside an annotated function changes its requirements", () => {
    expect(
      controls([hunk(11), plus("  gatewayFirmware: string | null,", 12)]),
    ).toEqual(["REQ-006", "REQ-008"]);
    expect(
      controls([
        hunk(14),
        minus('    priority: meanBpm > RAPID_BPM ? "urgent" : "routine",', 14),
        plus('    priority: meanBpm >= RAPID_BPM ? "urgent" : "routine",', 14),
      ]),
    ).toEqual(["REQ-006", "REQ-008"]);
  });

  test("code outside the annotated function changes no control", () => {
    // A field of the type above, and a constant below.
    expect(controls([hunk(5), plus("  gatewayFirmware: string;", 6)])).toEqual(
      [],
    );
    expect(
      controls([
        hunk(19),
        minus("export const REPEAT_SILENCE_MINUTES = 60;", 19),
        plus("export const REPEAT_SILENCE_MINUTES = 90;", 19),
      ]),
    ).toEqual([]);
    // A new function added right after the annotated one.
    expect(
      controls([hunk(17), plus("export function other() {}", 18)]),
    ).toEqual([]);
  });

  test("a comment, an annotation or spacing changes no control", () => {
    expect(
      controls([
        hunk(9),
        minus(req("REQ-006, REQ-008"), 9),
        plus(req("REQ-006, REQ-008, REQ-010"), 9),
        hunk(13),
        plus("    // urgent first: RISK-005", 14),
      ]),
    ).toEqual([]);
    expect(
      controls([
        hunk(14),
        minus('    priority: meanBpm > RAPID_BPM ? "urgent" : "routine",', 14),
        plus("    priority: meanBpm > RAPID_BPM", 14),
        plus('      ? "urgent" : "routine", // as SOP-001 says', 15),
      ]),
    ).toEqual([]);
  });

  test("code under an annotation the commit adds is a new link, not a change", () => {
    const unannotated = before.replace(req("REQ-006, REQ-008"), "");
    expect(
      controls(
        [hunk(11), plus(req("REQ-008"), 9), plus("  urgent: boolean,", 12)],
        unannotated,
      ),
    ).toEqual([]);
  });

  test("a new file and a test change no control", () => {
    expect(
      changedControls(
        [hunk(0), plus("export const x = 1;", 1)],
        new Map(),
        DEFAULT_PREFIXES,
      ),
    ).toEqual([]);
    const test = "test/alert.test.ts";
    expect(
      changedControls(
        [
          { ...hunk(3), path: test },
          { ...plus("expect(1).toBe(1);", 4), path: test },
        ],
        new Map([[test, `${req("REQ-008")}\nit("x", () => {\n});`]]),
        DEFAULT_PREFIXES,
      ),
    ).toEqual([]);
  });
});

describe("changesBehaviour", () => {
  test("sets comments and whitespace aside", () => {
    expect(
      changesBehaviour(
        "a.ts",
        [{ text: "if (x) y();" }],
        [{ text: "if (x)  y(); // why" }],
      ),
    ).toBe(false);
    expect(
      changesBehaviour(
        "a.ts",
        [{ text: 'const url = "http://x";' }],
        [{ text: 'const url = "http://y";' }],
      ),
    ).toBe(true);
    expect(
      changesBehaviour("a.py", [{ text: "x = 1" }], [{ text: "x = 1  # one" }]),
    ).toBe(false);
    expect(changesBehaviour("a.ts", [], [{ text: "/** A doc. */" }])).toBe(
      false,
    );
  });
});
