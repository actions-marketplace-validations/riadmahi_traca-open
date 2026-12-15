import { describe, expect, test } from "vitest";
import { parseItem, serializeItem, type Item } from "./item.ts";
import type { Parsed } from "./problems.ts";

const requirement = `---
id: REQ-042
title: Alarm on low battery
# kept with the battery team
links:
  mitigates: [RISK-007] # the device stops
---

The device shall sound an audible alarm within 2 s when the battery drops
below 10 %.
`;

function parsed(path: string, text: string): Item {
  const result = parseItem(path, text);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.value;
}

function problems(result: Parsed<Item>) {
  if (result.ok) throw new Error("expected problems");
  return result.problems;
}

describe("parseItem", () => {
  test("reads the kind, the front matter and the body", () => {
    const item = parsed("requirements/REQ-042.md", requirement);
    expect(item.kind).toBe("requirement");
    expect(item.data).toEqual({
      id: "REQ-042",
      title: "Alarm on low battery",
      links: { mitigates: ["RISK-007"] },
    });
    expect(item.body).toBe(
      "\nThe device shall sound an audible alarm within 2 s when the battery drops\nbelow 10 %.\n",
    );
  });

  test("reads each kind from its id", () => {
    const kinds = [
      "NEED-1",
      "REQ-1",
      "RISK-1",
      "TEST-1",
      "SOP-1",
      "SOUP-1",
    ].map((id) => parsed("x.md", `---\nid: ${id}\ntitle: T\n---\n`).kind);
    expect(kinds).toEqual([
      "need",
      "requirement",
      "risk",
      "test",
      "procedure",
      "soup",
    ]);
  });

  test("reads a need: its user, where it is used and how it is validated", () => {
    const item = parsed(
      "needs/NEED-001.md",
      "---\nid: NEED-001\ntitle: See my level at a glance\nuser: Adult with COPD\nenvironment: Home, at night\nscenario: Waking up breathless\nvalidation: usability-study\n---\n\nThe user reads it from the bed.\n",
    );
    expect(item.kind).toBe("need");
    expect(item.data).toMatchObject({
      user: "Adult with COPD",
      environment: "Home, at night",
      validation: "usability-study",
    });
  });

  test("reports a validation Traca does not know, with the allowed ones", () => {
    const [problem] = problems(
      parseItem(
        "needs/NEED-001.md",
        "---\nid: NEED-001\ntitle: T\nvalidation: survey\n---\n",
      ),
    );
    expect(problem.message).toBe(
      "The validation is one of: usability-study, clinical-evaluation.",
    );
  });

  test("a need writes no link: requirements say which needs they meet", () => {
    const [problem] = problems(
      parseItem(
        "needs/NEED-001.md",
        "---\nid: NEED-001\ntitle: T\nsatisfies: [REQ-001]\n---\n",
      ),
    );
    expect(problem.message).toMatch(
      /A need does not satisfy anything: requirements satisfy needs/,
    );
  });

  test("falls back on the folder when the id is missing", () => {
    const result = parseItem("risks/x.md", "---\ntitle: T\n---\n");
    expect(problems(result)[0].message).toMatch(/id is missing/);
  });

  test("reads custom prefixes", () => {
    const result = parseItem("x.md", "---\nid: SPEC-1\ntitle: T\n---\n", {
      need: "NEED",
      requirement: "SPEC",
      risk: "RISK",
      test: "TEST",
      procedure: "SOP",
      soup: "SOUP",
    });
    expect(result.ok && result.value.kind).toBe("requirement");
  });

  test("reads risk severity and probability, before and after control", () => {
    const item = parsed(
      "risks/RISK-007.md",
      "---\nid: RISK-007\ntitle: Battery dies\nseverity: 4\nprobability: 3\nresidual:\n  severity: 4\n  probability: 1\n---\n",
    );
    expect(item.data).toMatchObject({
      severity: 4,
      probability: 3,
      residual: { severity: 4, probability: 1 },
    });
  });

  test("accepts CRLF line endings", () => {
    const text = requirement.replaceAll("\n", "\r\n");
    expect(parsed("requirements/REQ-042.md", text).data.id).toBe("REQ-042");
  });

  test("accepts an empty body", () => {
    expect(
      parsed("procedures/SOP-001.md", "---\nid: SOP-001\ntitle: Dev\n---").body,
    ).toBe("");
  });

  test("reports a file without front matter", () => {
    const [problem] = problems(parseItem("requirements/a.md", "# Hello\n"));
    expect(problem).toMatchObject({ code: "missing-front-matter", line: 1 });
    expect(problem.message).toMatch(/Start it with a block between two "---"/);
  });

  test("reports front matter that is never closed", () => {
    const [problem] = problems(
      parseItem("requirements/a.md", "---\nid: REQ-1\ntitle: T\n"),
    );
    expect(problem.code).toBe("missing-front-matter");
  });

  test("reports invalid YAML with its line in the file", () => {
    const [problem] = problems(
      parseItem(
        "requirements/REQ-1.md",
        "---\nid: REQ-1\ntitle: T\nlinks:\n  mitigates: [RISK-1\n---\n",
      ),
    );
    expect(problem.code).toBe("invalid-yaml");
    expect(problem.line).toBeGreaterThanOrEqual(5);
    expect(problem.message).toMatch(/indentation/);
  });

  test("reports a field written twice", () => {
    const [problem] = problems(
      parseItem(
        "requirements/REQ-1.md",
        "---\nid: REQ-1\ntitle: A\ntitle: B\n---\n",
      ),
    );
    expect(problem).toMatchObject({ code: "invalid-yaml", line: 4 });
    expect(problem.message).toMatch(/written twice/);
  });

  test("reports front matter that is not a list of fields", () => {
    const [problem] = problems(
      parseItem("requirements/REQ-1.md", "---\njust text\n---\n"),
    );
    expect(problem.code).toBe("invalid-field");
  });

  test("reports a missing title in plain words", () => {
    const [problem] = problems(
      parseItem("requirements/REQ-1.md", "---\nid: REQ-1\n---\n"),
    );
    expect(problem.code).toBe("invalid-field");
    expect(problem.message).toBe(
      'The title is missing. Add "title:" with one line that says what this requirement is about.',
    );
  });

  test("reports an empty title", () => {
    const [problem] = problems(
      parseItem("tests/TEST-1.md", '---\nid: TEST-1\ntitle: "  "\n---\n'),
    );
    expect(problem).toMatchObject({ line: 3 });
    expect(problem.message).toMatch(/title is empty/);
  });

  test("reports a badly written id on its line", () => {
    const [problem] = problems(
      parseItem("requirements/x.md", "---\ntitle: T\nid: req 42\n---\n"),
    );
    expect(problem).toMatchObject({ code: "invalid-field", line: 3 });
    expect(problem.message).toMatch(/like REQ-042/);
  });

  test("reports a severity out of the 1 to 5 scale", () => {
    const [problem] = problems(
      parseItem(
        "risks/RISK-1.md",
        "---\nid: RISK-1\ntitle: T\nseverity: 7\n---\n",
      ),
    );
    expect(problem).toMatchObject({ line: 4 });
    expect(problem.message).toBe(
      "The severity is a number from 1 (negligible) to 5 (catastrophic).",
    );
  });

  test("reports a link written as text instead of a list", () => {
    const [problem] = problems(
      parseItem(
        "tests/TEST-1.md",
        "---\nid: TEST-1\ntitle: T\nlinks:\n  verifies: REQ-1\n---\n",
      ),
    );
    expect(problem.line).toBe(5);
    expect(problem.message).toMatch(/as a list of requirement ids/);
  });

  test("reports an unknown field and lists the allowed ones", () => {
    const [problem] = problems(
      parseItem(
        "requirements/REQ-1.md",
        "---\nid: REQ-1\ntitle: T\nlink: x\n---\n",
      ),
    );
    expect(problem).toMatchObject({ code: "unknown-field", line: 4 });
    expect(problem.message).toBe(
      'Traca does not know the field "link". Check its spelling. The fields allowed here are: id, title, external_id, verification, links.',
    );
  });

  test("explains that a link goes under links:", () => {
    const [problem] = problems(
      parseItem(
        "tests/TEST-1.md",
        "---\nid: TEST-1\ntitle: T\nverifies: [REQ-1]\n---\n",
      ),
    );
    expect(problem.message).toMatch(/Write "verifies" under "links:"/);
  });

  test("explains which side writes a link", () => {
    const [problem] = problems(
      parseItem(
        "requirements/REQ-1.md",
        "---\nid: REQ-1\ntitle: T\nlinks:\n  verifies: [TEST-1]\n---\n",
      ),
    );
    expect(problem).toMatchObject({ code: "unknown-field", line: 5 });
    expect(problem.message).toBe(
      'A requirement does not verify anything: tests verify requirements. Remove "verifies" here and list this link in the test instead.',
    );
  });

  test("reports a file Traca cannot classify", () => {
    const [problem] = problems(
      parseItem("notes/x.md", "---\nid: FOO-1\ntitle: T\n---\n"),
    );
    expect(problem.code).toBe("unknown-kind");
    expect(problem.message).toMatch(/requirements\/, risks\/, tests\//);
  });
});

describe("serializeItem", () => {
  test("gives back the exact text of an unchanged file", () => {
    const item = parsed("requirements/REQ-042.md", requirement);
    expect(serializeItem(item)).toBe(requirement);
  });

  test("keeps CRLF line endings", () => {
    const text = requirement.replaceAll("\n", "\r\n");
    expect(serializeItem(parsed("requirements/REQ-042.md", text))).toBe(text);
  });

  test("keeps comments, key order and list style when a value changes", () => {
    const item = parsed("requirements/REQ-042.md", requirement);
    const edited = {
      ...item,
      data: { ...item.data, title: "Alarm on battery below 10 %" },
    } as Item;
    expect(serializeItem(edited)).toBe(
      requirement.replace(
        "Alarm on low battery",
        "Alarm on battery below 10 %",
      ),
    );
  });

  test("adds a link to a flow list without changing its style", () => {
    const item = parsed("requirements/REQ-042.md", requirement);
    const edited = {
      ...item,
      data: { ...item.data, links: { mitigates: ["RISK-007", "RISK-008"] } },
    } as Item;
    const text = serializeItem(edited);
    expect(text).toContain("mitigates: [RISK-007, RISK-008]");
    expect(text).toContain("# kept with the battery team");
  });

  test("removes a field that is gone, and appends a new one at the end", () => {
    const item = parsed(
      "risks/RISK-7.md",
      "---\nid: RISK-7\n# harm first\ntitle: T\nseverity: 3\n---\nBody\n",
    );
    const edited = {
      ...item,
      data: { id: "RISK-7", title: "T", probability: 2 },
    } as Item;
    expect(serializeItem(edited)).toBe(
      "---\nid: RISK-7\n# harm first\ntitle: T\nprobability: 2\n---\nBody\n",
    );
  });

  test("writes a new item with a blank line before its body", () => {
    const item: Item = {
      kind: "test",
      path: "tests/TEST-013.md",
      data: {
        id: "TEST-013",
        title: "Alarm test",
        links: { verifies: ["REQ-042"] },
      },
      body: "Hold the battery at 9 %.\n",
    };
    const text = serializeItem(item);
    expect(text).toBe(
      "---\nid: TEST-013\ntitle: Alarm test\nlinks:\n  verifies:\n    - REQ-042\n---\n\nHold the battery at 9 %.\n",
    );
    expect(serializeItem(parsed(item.path, text))).toBe(text);
  });
});
