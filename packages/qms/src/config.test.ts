import { describe, expect, test } from "vitest";
import { parseConfig, prefixesOf, riskPolicyOf } from "./config.ts";

describe("parseConfig", () => {
  test("every setting is optional", () => {
    expect(parseConfig("")).toMatchObject({ ok: true });
  });

  test("reads the risk policy", () => {
    const parsed = parseConfig(
      "risk_policy:\n  acceptable_up_to: 3\n  alarp_up_to: 12\n",
    );
    if (!parsed.ok) throw new Error("unreadable");
    expect(riskPolicyOf(parsed.value.data)).toEqual({
      acceptableUpTo: 3,
      alarpUpTo: 12,
    });
  });

  test("refuses two kinds with one prefix", () => {
    const parsed = parseConfig("prefixes:\n  test: REQ\n");
    expect(parsed).toMatchObject({
      ok: false,
      problems: [{ line: 2 }],
    });
  });

  test("names an unknown setting", () => {
    const parsed = parseConfig("projet: Oxy\n");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems[0]).toMatchObject({
      code: "unknown-field",
      line: 1,
    });
  });

  test("a level's parent is another level", () => {
    const parsed = parseConfig(
      "levels:\n  - name: Software\n    prefix: SW\n    folder: requirements/software\n    parent: SYS\n",
    );
    expect(parsed.ok).toBe(false);
  });

  test("adds the levels to the prefixes", () => {
    const parsed = parseConfig(
      "levels:\n  - name: System\n    prefix: SYS\n    folder: requirements/system/\n",
    );
    if (!parsed.ok) throw new Error("unreadable");
    expect(prefixesOf(parsed.value.data).levels).toEqual([
      { name: "System", prefix: "SYS", folder: "requirements/system" },
    ]);
  });
});
