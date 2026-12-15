import { describe, expect, test } from "vitest";
import { parseItem } from "./item.ts";
import {
  CATALOG,
  matches,
  paramsOf,
  RULE_IDS,
  RULE_PARAMS,
  ruleSentence,
} from "./procedure-rules.ts";
describe("each rule reads as one plain sentence", () => {
  test.each(RULE_IDS)("%s", (rule) => {
    const sentence = ruleSentence({ rule });
    expect(sentence).toMatch(/^[A-Z].*\.$/);
    expect(sentence).not.toMatch(/undefined|\[object/);
    expect(CATALOG[rule].clause).toMatch(/^(IEC 62304|ISO 13485) §/);
  });

  test("with its settings in words", () => {
    expect(
      ruleSentence({
        rule: "reviewed-before-merge",
        branches: ["main", "develop", "release/*"],
        approvals: 2,
      }),
    ).toBe(
      "Every pull request merged into main, develop or release/* is approved by 2 people other than its author.",
    );
    expect(ruleSentence({ rule: "release-signed", tags: "release-*" })).toBe(
      "Every release tagged release-* has a signed frozen version.",
    );
    expect(ruleSentence({ check: "A design review is held." })).toBe(
      "A design review is held.",
    );
  });
});

test("a rule takes the defaults for what it leaves out, and only its own settings", () => {
  expect(paramsOf({ rule: "reviewed-before-merge", approvals: 2 })).toEqual({
    branches: ["main"],
    approvals: 2,
    tags: "v*",
    issues: ["Non-conformity", "NC"],
    days: 30,
  });
});

test.each([
  ["main", "main", true],
  ["release/*", "release/2.0", true],
  ["release/*", "main", false],
  ["v*", "v1.2.0", true],
  ["v*", "1.2.0", false],
  ["v1.+", "v1.2", false],
])("%s matches %s: %s", (pattern, name, expected) => {
  expect(matches(pattern, name)).toBe(expected);
});

describe("rules in the front matter of a procedure", () => {
  const procedure = (rules: string) =>
    parseItem(
      "procedures/SOP-002.md",
      `---\nid: SOP-002\ntitle: Development\npurpose: How we work.\nrules:\n${rules}\n---\n\nText.\n`,
    );

  test("reads catalog rules with settings, and checks", () => {
    const parsed = procedure(
      "  - rule: reviewed-before-merge\n    branches: [main, release/*]\n  - check: A design review is held.",
    );
    expect(parsed.ok && parsed.value.data).toMatchObject({
      purpose: "How we work.",
      rules: [
        { rule: "reviewed-before-merge", branches: ["main", "release/*"] },
        { check: "A design review is held." },
      ],
    });
  });

  test("says which rules exist when one is unknown", () => {
    const parsed = procedure("  - rule: no-friday-deploys");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok)
      expect(parsed.problems[0]).toMatchObject({
        line: 6,
        message: expect.stringContaining(
          'Traca does not know the rule "no-friday-deploys". The rules are: reviewed-before-merge',
        ),
      });
  });

  test("names the settings a rule knows", () => {
    const parsed = procedure("  - rule: tests-pass-before-merge\n    tags: v*");
    expect(!parsed.ok && parsed.problems[0].message).toBe(
      'The rule tests-pass-before-merge does not know "tags". Its settings are: branches.',
    );
  });

  test("explains a wrong setting", () => {
    const parsed = procedure(
      "  - rule: reviewed-before-merge\n    approvals: 0",
    );
    expect(!parsed.ok && parsed.problems[0]).toMatchObject({
      line: 7,
      message:
        '"approvals" is at least 1: someone other than the author approves.',
    });
  });

  test("a rule is a rule or a check, not neither", () => {
    const parsed = procedure("  - Every PR is reviewed");
    expect(!parsed.ok && parsed.problems[0].message).toMatch(
      /"rule:".*"check:"/,
    );
  });
});

test("each rule lists the settings it reads", () => {
  expect(RULE_PARAMS["reviewed-before-merge"]).toEqual([
    "branches",
    "approvals",
  ]);
  expect(RULE_PARAMS["soup-assessed"]).toEqual([]);
});
