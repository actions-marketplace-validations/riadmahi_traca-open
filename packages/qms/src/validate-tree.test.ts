import { describe, expect, test } from "vitest";
import { coverage } from "./coverage.ts";
import { inverseLinks, linksOf } from "./links.ts";
import { validateTree, type RepositoryFile } from "./validate-tree.ts";

function file(path: string, frontMatter: string, body = ""): RepositoryFile {
  return { path, text: `---\n${frontMatter}\n---\n${body}` };
}

const valid: RepositoryFile[] = [
  { path: "traca.yml", text: "project: Oxy\n" },
  file(
    "requirements/REQ-001.md",
    "id: REQ-001\ntitle: Alarm\nlinks:\n  mitigates: [RISK-001]",
  ),
  file("requirements/REQ-002.md", "id: REQ-002\ntitle: Display"),
  file("risks/RISK-001.md", "id: RISK-001\ntitle: Missed desaturation"),
  file(
    "tests/TEST-001.md",
    "id: TEST-001\ntitle: Alarm test\nlinks:\n  verifies: [REQ-001]",
  ),
  file("procedures/SOP-001.md", "id: SOP-001\ntitle: Development"),
];

function problemsOf(files: RepositoryFile[]) {
  return validateTree(files).problems;
}

describe("validateTree", () => {
  test("accepts a valid tree and returns its items", () => {
    const tree = validateTree(valid);
    expect(tree.problems).toEqual([]);
    expect(tree.items.map((item) => item.data.id)).toEqual([
      "REQ-001",
      "REQ-002",
      "RISK-001",
      "TEST-001",
      "SOP-001",
    ]);
    expect(tree.config.data.project).toBe("Oxy");
  });

  test("works without traca.yml", () => {
    expect(problemsOf(valid.slice(1))).toEqual([]);
  });

  test("ignores free documents, Traca's own records and other files", () => {
    const tree = validateTree([
      ...valid,
      { path: "documents/plan.md", text: "# Plan\n" },
      { path: ".traca/signatures/abc.md", text: "anything" },
      { path: "README.md", text: "# QMS\n" },
      { path: "requirements/diagram.png", text: "" },
    ]);
    expect(tree.problems).toEqual([]);
    expect(tree.items).toHaveLength(5);
  });

  test("reports the problems of each file", () => {
    const [problem] = problemsOf([
      ...valid,
      file("requirements/REQ-003.md", "id: REQ-003"),
    ]);
    expect(problem).toMatchObject({
      code: "invalid-field",
      path: "requirements/REQ-003.md",
    });
  });

  test("reports problems in traca.yml and still checks the items", () => {
    const tree = validateTree([
      { path: "traca.yml", text: "safety_class: Z\n" },
      ...valid.slice(1),
    ]);
    expect(tree.problems.map((problem) => problem.path)).toEqual(["traca.yml"]);
    expect(tree.items).toHaveLength(5);
  });

  test("reports a duplicate id on every file and suggests the next free id", () => {
    const problems = problemsOf([
      ...valid,
      file("requirements/alarms/REQ-001.md", "id: REQ-001\ntitle: Other"),
    ]).filter((problem) => problem.code === "duplicate-id");
    expect(problems.map((problem) => problem.path)).toEqual([
      "requirements/REQ-001.md",
      "requirements/alarms/REQ-001.md",
    ]);
    expect(problems[0]).toMatchObject({ line: 2 });
    expect(problems[0].message).toBe(
      "REQ-001 is used by 2 files (requirements/REQ-001.md, requirements/alarms/REQ-001.md). Each requirement needs its own id: give one of them the next free id, REQ-003.",
    );
  });

  test("reports a link to an id that does not exist, on its line", () => {
    const [problem] = problemsOf([
      ...valid.filter((f) => !f.path.startsWith("tests/")),
      file(
        "tests/TEST-001.md",
        "id: TEST-001\ntitle: T\nlinks:\n  verifies:\n    - REQ-001\n    - REQ-099",
      ),
    ]);
    expect(problem).toMatchObject({
      code: "unknown-reference",
      path: "tests/TEST-001.md",
      line: 7,
    });
    expect(problem.message).toBe(
      "TEST-001 verifies REQ-099, but there is no requirement REQ-099. Check the id, or create requirements/REQ-099.md.",
    );
  });

  test("a link to a file that exists but cannot be read says so, not to create it", () => {
    const problems = problemsOf([
      ...valid.filter((f) => f.path !== "risks/RISK-001.md"),
      file("risks/RISK-001.md", "id: RISK-001\ntitle: Battery\nowner: nadia"),
    ]);
    const link = problems.find((p) => p.path === "requirements/REQ-001.md");
    const unread = problems.find((p) => p.path === "risks/RISK-001.md");
    expect(link?.message).toBe(
      `REQ-001 mitigates RISK-001. RISK-001 exists but cannot be read (see risks/RISK-001.md:${unread?.line}).`,
    );
  });

  test("reports a step that checks a requirement verifies leaves out, on its line", () => {
    const steps =
      "method: manual\nsteps:\n  - action: Check the value (REQ-001).\n  - action: Check the layout (REQ-002).";
    const files = (verifies: string) => [
      ...valid.filter((f) => !f.path.startsWith("tests/")),
      file(
        "tests/TEST-001.md",
        `id: TEST-001\ntitle: T\n${steps}\nlinks:\n  verifies: [${verifies}]`,
      ),
    ];
    const [problem, ...others] = problemsOf(files("REQ-001"));
    expect(others).toEqual([]);
    expect(problem).toMatchObject({ code: "step-not-verified", line: 7 });
    expect(problem.message).toBe(
      'Step 2 checks REQ-002, but TEST-001 does not list it in "verifies". Add REQ-002 to links: verifies, or take it out of the step.',
    );
    expect(problemsOf(files("REQ-001, REQ-002"))).toEqual([]);
  });

  test("reports a test that verifies a risk", () => {
    const [problem] = problemsOf([
      ...valid.filter((f) => !f.path.startsWith("tests/")),
      file(
        "tests/TEST-001.md",
        "id: TEST-001\ntitle: T\nlinks:\n  verifies: [RISK-001]",
      ),
    ]);
    expect(problem).toMatchObject({ code: "forbidden-link", line: 5 });
    expect(problem.message).toBe(
      "TEST-001 verifies RISK-001, but RISK-001 is a risk: tests can only verify requirements. Link TEST-001 to a requirement instead.",
    );
  });

  test("reports a requirement that mitigates another requirement", () => {
    const [problem] = problemsOf([
      ...valid,
      file(
        "requirements/REQ-003.md",
        "id: REQ-003\ntitle: T\nlinks:\n  mitigates: [REQ-002]",
      ),
    ]);
    expect(problem.code).toBe("forbidden-link");
    expect(problem.message).toMatch(/requirements can only mitigate risks/);
  });

  test("reports an item in the wrong folder", () => {
    const [problem] = problemsOf([
      ...valid,
      file("tests/RISK-002.md", "id: RISK-002\ntitle: T"),
    ]);
    expect(problem).toMatchObject({ code: "misplaced-file", line: 2 });
    expect(problem.message).toBe(
      "RISK-002 is a risk, but it sits outside risks/. Move it to risks/RISK-002.md so everyone finds it.",
    );
  });

  test("reports an item outside any folder", () => {
    const [problem] = problemsOf([
      ...valid,
      file("REQ-009.md", "id: REQ-009\ntitle: T"),
    ]);
    expect(problem.code).toBe("misplaced-file");
    expect(problem.message).toMatch(/Move it to requirements\/REQ-009.md/);
  });

  test("reports an item outside any folder whose front matter is broken", () => {
    const problems = problemsOf([
      ...valid,
      { path: "notes/REQ-010.md", text: "---\nid: REQ-010\ntitle: [T\n---\n" },
    ]);
    expect(problems).not.toHaveLength(0);
    expect(problems[0].path).toBe("notes/REQ-010.md");
  });

  test("keeps a free note outside the folders silent", () => {
    expect(
      problemsOf([...valid, { path: "notes/meeting.md", text: "# Meeting\n" }]),
    ).toEqual([]);
  });

  test("reports a file whose name is not its id", () => {
    const [problem] = problemsOf([
      ...valid,
      file("requirements/alarm.md", "id: REQ-003\ntitle: T"),
    ]);
    expect(problem.code).toBe("misplaced-file");
    expect(problem.message).toBe(
      "This file holds REQ-003 but is named alarm.md. Rename it REQ-003.md so everyone finds it by its id.",
    );
  });

  test("reports an id whose prefix does not match the folder", () => {
    const [problem] = problemsOf([
      ...valid,
      file("requirements/SPEC-001.md", "id: SPEC-001\ntitle: T"),
    ]);
    expect(problem.code).toBe("unknown-prefix");
    expect(problem.message).toMatch(/requirements have ids starting with REQ/);
  });

  test("follows the prefixes set in traca.yml", () => {
    const problems = problemsOf([
      { path: "traca.yml", text: "prefixes:\n  requirement: SPEC\n" },
      file("requirements/SPEC-001.md", "id: SPEC-001\ntitle: T"),
      file(
        "tests/TEST-001.md",
        "id: TEST-001\ntitle: T\nlinks:\n  verifies: [SPEC-001]",
      ),
    ]);
    expect(problems).toEqual([]);
  });

  test("accepts sub-folders inside a kind's folder", () => {
    expect(
      problemsOf([
        ...valid,
        file("requirements/alarms/REQ-003.md", "id: REQ-003\ntitle: T"),
      ]),
    ).toEqual([]);
  });
});

describe("links", () => {
  const { items } = validateTree(valid);

  test("lists the links as written", () => {
    expect(linksOf(items)).toEqual([
      { type: "mitigates", from: "REQ-001", to: "RISK-001" },
      { type: "verifies", from: "TEST-001", to: "REQ-001" },
    ]);
  });

  test("computes the other direction", () => {
    expect(inverseLinks(linksOf(items))).toEqual([
      { type: "mitigated_by", from: "RISK-001", to: "REQ-001" },
      { type: "verified_by", from: "REQ-001", to: "TEST-001" },
    ]);
  });

  test("feeds coverage: which requirements have no test", () => {
    const verified = inverseLinks(linksOf(items)).filter(
      (link) => link.type === "verified_by",
    );
    const requirements = items
      .filter((item) => item.kind === "requirement")
      .map((item) => item.data.id);
    expect(coverage(requirements, verified)).toEqual({
      covered: ["REQ-001"],
      gaps: ["REQ-002"],
      percent: 50,
    });
  });

  describe("levels of requirements", () => {
    const levels = {
      path: "traca.yml",
      text: "levels:\n  - name: System requirements\n    prefix: SYS\n    folder: requirements/system\n  - name: Software requirements\n    prefix: REQ\n    folder: requirements\n    parent: SYS\n",
    };

    test("reads a system requirement and its software children", () => {
      const tree = validateTree([
        levels,
        file("requirements/system/SYS-001.md", "id: SYS-001\ntitle: Monitor"),
        file(
          "requirements/oximetry/REQ-001.md",
          "id: REQ-001\ntitle: Show SpO2\nlinks:\n  derives_from: [SYS-001]",
        ),
      ]);
      expect(tree.problems).toEqual([]);
      expect(linksOf(tree.items)).toEqual([
        { type: "derives_from", from: "REQ-001", to: "SYS-001" },
      ]);
    });

    test("asks to move a requirement out of its level's folder", () => {
      const [problem] = problemsOf([
        levels,
        file("requirements/SYS-001.md", "id: SYS-001\ntitle: Monitor"),
      ]);
      expect(problem.message).toBe(
        "SYS-001 belongs to System requirements, kept in requirements/system/. Move it to requirements/system/SYS-001.md so everyone finds it.",
      );
    });

    test("names the prefixes of the levels for an unknown one", () => {
      const [problem] = problemsOf([
        levels,
        file("requirements/SPEC-001.md", "id: SPEC-001\ntitle: Monitor"),
      ]);
      expect(problem.code).toBe("unknown-prefix");
      expect(problem.message).toMatch(/its own prefix: SYS, REQ\./);
    });

    test("a requirement derives from a requirement only", () => {
      const [problem] = problemsOf([
        ...valid,
        file(
          "requirements/REQ-003.md",
          "id: REQ-003\ntitle: Battery\nlinks:\n  derives_from: [RISK-001]",
        ),
      ]);
      expect(problem.code).toBe("forbidden-link");
    });
  });
});
