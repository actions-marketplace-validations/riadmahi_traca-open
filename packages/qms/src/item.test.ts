import { describe, expect, test } from "vitest";
import { parseItem, serializeItem } from "./item.ts";

const requirement = `---
id: REQ-042
title: Alarm on low battery
# kept as written
links:
  mitigates: [RISK-007]
---

The pump shall warn below 15 %.
`;

describe("parseItem", () => {
  test("reads the kind from the id and keeps the body", () => {
    const parsed = parseItem("requirements/REQ-042.md", requirement);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.kind).toBe("requirement");
    expect(parsed.value.data).toEqual({
      id: "REQ-042",
      title: "Alarm on low battery",
      links: { mitigates: ["RISK-007"] },
    });
    expect(parsed.value.body).toBe("\nThe pump shall warn below 15 %.\n");
  });

  test("round-trips an unchanged file byte for byte", () => {
    const parsed = parseItem("requirements/REQ-042.md", requirement);
    if (!parsed.ok) throw new Error("unreadable");
    expect(serializeItem(parsed.value)).toBe(requirement);
  });

  test("asks for front matter when there is none", () => {
    const parsed = parseItem("requirements/REQ-001.md", "# Just a title\n");
    expect(parsed).toMatchObject({
      ok: false,
      problems: [{ code: "missing-front-matter", line: 1 }],
    });
  });

  test("names an unknown field and the line it is on", () => {
    const parsed = parseItem(
      "risks/RISK-001.md",
      "---\nid: RISK-001\ntitle: Pump stops\nseverty: 3\n---\n",
    );
    expect(parsed).toMatchObject({
      ok: false,
      problems: [{ code: "unknown-field", line: 4 }],
    });
  });

  test("says a link is written on the other side", () => {
    const parsed = parseItem(
      "risks/RISK-001.md",
      "---\nid: RISK-001\ntitle: Pump stops\nlinks:\n  mitigates: [REQ-001]\n---\n",
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems[0].code).toBe("unknown-field");
  });

  test("checks the risk scale", () => {
    const parsed = parseItem(
      "risks/RISK-001.md",
      "---\nid: RISK-001\ntitle: Pump stops\nseverity: 6\n---\n",
    );
    expect(parsed).toMatchObject({
      ok: false,
      problems: [{ code: "invalid-field", line: 4 }],
    });
  });

  test("reads a procedure's catalog rules and checks", () => {
    const parsed = parseItem(
      "procedures/SOP-001.md",
      `---
id: SOP-001
title: Software development
rules:
  - rule: reviewed-before-merge
    approvals: 2
  - check: A design review is held.
---
`,
    );
    expect(parsed.ok).toBe(true);
  });

  test("refuses a setting a rule does not take", () => {
    const parsed = parseItem(
      "procedures/SOP-001.md",
      "---\nid: SOP-001\ntitle: Dev\nrules:\n  - rule: soup-assessed\n    days: 3\n---\n",
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems[0].message).toMatch(/has no settings/);
  });
});
