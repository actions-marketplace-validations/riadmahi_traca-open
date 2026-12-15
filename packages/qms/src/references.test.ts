import { describe, expect, test } from "vitest";
import { findReferences, type Reference } from "./references.ts";
import { DEFAULT_PREFIXES } from "./index.ts";

// Split so that this file does not carry annotations of its own.
const at = (tag: string) => `@${tag}`;

const ids = (refs: Reference[]) => refs.map((ref) => ref.id);
const pairs = (refs: Reference[]) =>
  refs.map((ref) => `${ref.relation} ${ref.id}`);

describe("findReferences in a commit message or pull request body", () => {
  test("reads a mention with its kind, syntax and line", () => {
    expect(findReferences("fix(alarm): louder\n\nSee REQ-042.")).toEqual([
      {
        id: "REQ-042",
        kind: "requirement",
        relation: "mentions",
        syntax: "text",
        line: 3,
      },
    ]);
  });

  test("reads every kind of item", () => {
    const refs = findReferences("REQ-001 RISK-002 TEST-003 SOP-004");
    expect(refs.map((ref) => ref.kind)).toEqual([
      "requirement",
      "risk",
      "test",
      "procedure",
    ]);
  });

  test("reads an Implements trailer with a list of ids", () => {
    const refs = findReferences("feat: alarm\n\nImplements: REQ-042, REQ-043");
    expect(refs).toEqual([
      expect.objectContaining({
        id: "REQ-042",
        relation: "implements",
        syntax: "trailer",
        line: 3,
      }),
      expect.objectContaining({ id: "REQ-043", relation: "implements" }),
    ]);
  });

  test("reads a Verifies trailer", () => {
    expect(pairs(findReferences("Verifies: REQ-042"))).toEqual([
      "verifies REQ-042",
    ]);
  });

  test("reads a trailer whatever its case and spacing", () => {
    expect(pairs(findReferences("  implements :REQ-042 REQ-043"))).toEqual([
      "implements REQ-042",
      "implements REQ-043",
    ]);
  });

  test("treats an unknown trailer as a mention", () => {
    expect(pairs(findReferences("Refs: REQ-042"))).toEqual([
      "mentions REQ-042",
    ]);
  });

  test("treats ids in a sentence about implementing as mentions", () => {
    expect(pairs(findReferences("This implements REQ-042."))).toEqual([
      "mentions REQ-042",
    ]);
  });

  test("keeps each occurrence, in the order of the text", () => {
    expect(ids(findReferences("REQ-002, then REQ-001, then REQ-002"))).toEqual([
      "REQ-002",
      "REQ-001",
      "REQ-002",
    ]);
  });

  test("accepts ids around punctuation and Markdown", () => {
    const text =
      "(REQ-001), [REQ-002], `REQ-003`, **REQ-004**: #REQ-005; REQ-006!";
    expect(ids(findReferences(text))).toEqual([
      "REQ-001",
      "REQ-002",
      "REQ-003",
      "REQ-004",
      "REQ-005",
      "REQ-006",
    ]);
  });

  test("keeps the id of a Markdown link and drops its URL", () => {
    const text = "[REQ-042](https://traca.example.com/items/REQ-042)";
    expect(ids(findReferences(text))).toEqual(["REQ-042"]);
  });

  test("ignores ids inside a fenced code block", () => {
    const text = [
      "Implements: REQ-001",
      "```ts",
      "Implements: REQ-002",
      "```",
      "~~~",
      "REQ-003",
      "~~~",
      "and REQ-004",
    ].join("\n");
    expect(findReferences(text)).toEqual([
      expect.objectContaining({ id: "REQ-001", line: 1 }),
      expect.objectContaining({ id: "REQ-004", line: 8 }),
    ]);
  });

  test("ignores the rest of the text after a fence that is never closed", () => {
    expect(ids(findReferences("REQ-001\n````\nREQ-002\n```\nREQ-003"))).toEqual(
      ["REQ-001"],
    );
  });

  test("uses the prefixes of traca.yml instead of the defaults", () => {
    const prefixes = { ...DEFAULT_PREFIXES, requirement: "SRS" };
    expect(findReferences("SRS-042 and REQ-042", { prefixes })).toEqual([
      expect.objectContaining({ id: "SRS-042", kind: "requirement" }),
    ]);
  });
});

describe("findReferences rejects what only looks like an id", () => {
  test.each([
    ["an id followed by letters", "REQ-0420x"],
    ["an id inside a word", "xREQ-042"],
    ["an id followed by an underscore", "REQ-042_old"],
    ["an id followed by a dash", "REQ-042-draft"],
    ["a dotted version", "REQ-042.1"],
    ["a file name", "qms/requirements/REQ-042.md"],
    ["a folder", "see REQ-042/notes"],
    ["a web address", "https://example.com/issues/REQ-042"],
    ["a query string", "http://x.io/?item=REQ-042#RISK-001"],
    ["an address without a scheme", "www.example.com/REQ-042"],
    ["an email address", "REQ-042@example.com"],
    ["a lower-case prefix", "req-042"],
    ["an unknown prefix", "JIRA-042 and ABC-1"],
    ["a prefix without number", "REQ- and REQ-x"],
    ["the underscore form outside a test", "test_REQ_042_alarm"],
  ])("%s: %s", (_, text) => {
    expect(findReferences(text)).toEqual([]);
  });

  test("keeps an id that ends a sentence", () => {
    expect(ids(findReferences("Done for REQ-042."))).toEqual(["REQ-042"]);
  });
});

describe("findReferences in source code", () => {
  test("reads a requirement annotation as an implementation", () => {
    const text = `function alarm() {}\n// ${at("req")} REQ-042\n`;
    expect(findReferences(text, { source: "code" })).toEqual([
      {
        id: "REQ-042",
        kind: "requirement",
        relation: "implements",
        syntax: "annotation",
        line: 2,
      },
    ]);
  });

  test("reads a risk annotation", () => {
    const refs = findReferences(` * ${at("risk")} RISK-007`, {
      source: "code",
    });
    expect(refs).toEqual([
      expect.objectContaining({
        id: "RISK-007",
        kind: "risk",
        relation: "implements",
        syntax: "annotation",
      }),
    ]);
  });

  test("reads a list of ids after one annotation", () => {
    const text = `// ${at("req")} REQ-001, REQ-002`;
    expect(pairs(findReferences(text, { source: "code" }))).toEqual([
      "implements REQ-001",
      "implements REQ-002",
    ]);
  });

  test("treats an annotation of the wrong kind as a mention", () => {
    const text = `// ${at("req")} RISK-007`;
    expect(findReferences(text, { source: "code" })).toEqual([
      expect.objectContaining({ id: "RISK-007", relation: "mentions" }),
    ]);
  });

  test("ignores an annotation tag inside an email address", () => {
    const text = `// mail team${at("req")} REQ-042`;
    expect(pairs(findReferences(text, { source: "code" }))).toEqual([
      "mentions REQ-042",
    ]);
  });

  test("does not read trailers or skip fences in code", () => {
    const text = "const doc = `\n```\nImplements: REQ-042\n```\n`;";
    expect(pairs(findReferences(text, { source: "code" }))).toEqual([
      "mentions REQ-042",
    ]);
  });

  test("does not read test names in code", () => {
    expect(
      pairs(findReferences('it("REQ-042 alarm")', { source: "code" })),
    ).toEqual(["mentions REQ-042"]);
  });
});

describe("findReferences in a test file", () => {
  test("reads an annotation as a verification", () => {
    const text = `// ${at("req")} REQ-042\ntest("sounds", () => {});`;
    expect(findReferences(text, { source: "test" })).toEqual([
      expect.objectContaining({
        id: "REQ-042",
        relation: "verifies",
        syntax: "annotation",
        line: 1,
      }),
    ]);
  });

  test("reads a Python test name", () => {
    const refs = findReferences("def test_REQ_042_low_battery():", {
      source: "test",
    });
    expect(refs).toEqual([
      expect.objectContaining({
        id: "REQ-042",
        kind: "requirement",
        relation: "verifies",
        syntax: "test-name",
      }),
    ]);
  });

  test("reads a test name that ends with the id", () => {
    expect(ids(findReferences("test_RISK_7()", { source: "test" }))).toEqual([
      "RISK-7",
    ]);
  });

  test("rejects a test name whose number runs on", () => {
    expect(
      findReferences("def test_REQ_0420x(): ...", { source: "test" }),
    ).toEqual([]);
  });

  test("reads the ids in the title of it, test and describe", () => {
    const text = [
      'it("REQ-042 sounds the alarm", () => {});',
      "test.only('alarm (REQ-043, REQ-044)', () => {});",
      "describe(`REQ-045`, () => {});",
    ].join("\n");
    expect(pairs(findReferences(text, { source: "test" }))).toEqual([
      "verifies REQ-042",
      "verifies REQ-043",
      "verifies REQ-044",
      "verifies REQ-045",
    ]);
  });

  test("keeps ids outside the title as mentions", () => {
    const text = 'it("REQ-042 alarm", () => check(RISK-001)); // REQ-043';
    expect(pairs(findReferences(text, { source: "test" }))).toEqual([
      "verifies REQ-042",
      "mentions RISK-001",
      "mentions REQ-043",
    ]);
  });

  test("does not read a function merely named like it", () => {
    expect(
      pairs(findReferences('submit("REQ-042")', { source: "test" })),
    ).toEqual(["mentions REQ-042"]);
  });

  test("rejects a false id inside a test title", () => {
    expect(
      findReferences('it("parses REQ-0420x", () => {})', { source: "test" }),
    ).toEqual([]);
  });
});

describe("findReferences with levels of requirements", () => {
  const prefixes = {
    ...DEFAULT_PREFIXES,
    levels: [
      { name: "System", prefix: "SYS", folder: "requirements/system" },
      { name: "Software", prefix: "REQ", folder: "requirements/software" },
    ],
  };

  test("reads a system requirement in a trailer as a requirement", () => {
    expect(
      findReferences("docs: bench\n\nVerifies: SYS-001", { prefixes }),
    ).toEqual([
      expect.objectContaining({
        id: "SYS-001",
        kind: "requirement",
        relation: "verifies",
        syntax: "trailer",
      }),
    ]);
  });
});
