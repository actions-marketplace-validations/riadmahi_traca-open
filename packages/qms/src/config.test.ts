import { describe, expect, test } from "vitest";
import { DEFAULT_POLICY } from "./risk.ts";
import {
  classificationRationale,
  levelsOf,
  parseConfig,
  prefixesOf,
  riskPolicyOf,
  serializeConfig,
  type Config,
} from "./config.ts";
import { DEFAULT_PREFIXES } from "./kinds.ts";
import type { Parsed } from "./problems.ts";

function config(text: string): Config {
  const result = parseConfig(text);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.value;
}

function problems(result: Parsed<Config>) {
  if (result.ok) throw new Error("expected problems");
  return result.problems;
}

describe("parseConfig", () => {
  test("accepts an empty file: nothing is mandatory", () => {
    expect(config("").data).toEqual({});
    expect(config("# nothing yet\n").data).toEqual({});
  });

  test("reads every setting", () => {
    const text =
      "project: Oxy\nsafety_class: B\ndevice_class: IIa\nrisk_policy:\n  acceptable_up_to: 6\n  alarp_up_to: 12\nprefixes:\n  requirement: SPEC\n";
    expect(config(text).data).toEqual({
      project: "Oxy",
      safety_class: "B",
      device_class: "IIa",
      risk_policy: { acceptable_up_to: 6, alarp_up_to: 12 },
      prefixes: { requirement: "SPEC" },
    });
  });

  test("reports an unknown safety class with the allowed values", () => {
    const [problem] = problems(parseConfig("project: Oxy\nsafety_class: D\n"));
    expect(problem).toMatchObject({ path: "traca.yml", line: 2 });
    expect(problem.message).toBe(
      "The safety class (IEC 62304) is one of: A, B, C.",
    );
  });

  test("reports an unknown setting", () => {
    const [problem] = problems(parseConfig("projet: Oxy\n"));
    expect(problem.code).toBe("unknown-field");
    expect(problem.message).toMatch(/Traca does not know the setting "projet"/);
  });

  test("reports a risk policy upside down", () => {
    const [problem] = problems(
      parseConfig("risk_policy:\n  acceptable_up_to: 10\n  alarp_up_to: 4\n"),
    );
    expect(problem.message).toMatch(
      /cannot be acceptable and worse than ALARP/,
    );
  });

  test("reports two kinds sharing a prefix", () => {
    const [problem] = problems(parseConfig("prefixes:\n  test: REQ\n"));
    expect(problem.line).toBe(2);
    expect(problem.message).toMatch(
      /requirements and tests both use the prefix REQ/,
    );
  });

  test("reports invalid YAML", () => {
    expect(problems(parseConfig("project: [Oxy\n"))[0].code).toBe(
      "invalid-yaml",
    );
  });

  test("writes an unchanged file back byte for byte", () => {
    const text = "# Oxy\nproject:   Oxy   # spaces kept\nsafety_class: 'B'\n";
    expect(serializeConfig(config(text))).toBe(text);
  });

  test("keeps comments when a setting changes", () => {
    const parsed = config("# Oxy\nproject: Oxy # the name\nsafety_class: B\n");
    const text = serializeConfig({
      ...parsed,
      data: { ...parsed.data, safety_class: "C" },
    });
    expect(text).toBe("# Oxy\nproject: Oxy # the name\nsafety_class: C\n");
  });
});

describe("settings with defaults", () => {
  test("prefixes default to REQ, RISK, TEST and SOP", () => {
    expect(prefixesOf({})).toEqual(DEFAULT_PREFIXES);
    expect(prefixesOf({ prefixes: { requirement: "SPEC" } }).requirement).toBe(
      "SPEC",
    );
  });

  test("the risk policy defaults to the shared one", () => {
    expect(riskPolicyOf({})).toBe(DEFAULT_POLICY);
    expect(
      riskPolicyOf({ risk_policy: { acceptable_up_to: 6, alarp_up_to: 12 } }),
    ).toEqual({ acceptableUpTo: 6, alarpUpTo: 12 });
  });
});

describe("levels of requirements", () => {
  const LEVELS =
    "levels:\n  - name: System requirements\n    prefix: SYS\n    folder: requirements/system/\n  - name: Software requirements\n    prefix: REQ\n    folder: requirements\n    parent: SYS\n";

  test("one level, the software requirements, when none is declared", () => {
    expect(levelsOf({})).toEqual([
      { name: "Software requirements", prefix: "REQ", folder: "requirements" },
    ]);
    expect(levelsOf({ prefixes: { requirement: "SPEC" } })[0].prefix).toBe(
      "SPEC",
    );
  });

  test("reads the declared levels, their prefixes recognized as requirements", () => {
    const { data } = config(LEVELS);
    expect(levelsOf(data)).toEqual([
      {
        name: "System requirements",
        prefix: "SYS",
        folder: "requirements/system",
      },
      {
        name: "Software requirements",
        prefix: "REQ",
        folder: "requirements",
        parent: "SYS",
      },
    ]);
    expect(prefixesOf(data).levels?.map((level) => level.prefix)).toEqual([
      "SYS",
      "REQ",
    ]);
  });

  test("refuses a folder outside requirements/", () => {
    const [problem] = problems(
      parseConfig(LEVELS.replace("requirements/system/", "system")),
    );
    expect(problem.message).toMatch(/sits in requirements\//);
  });

  test("refuses a parent that is no level, and a prefix taken by risks", () => {
    expect(
      problems(parseConfig(LEVELS.replace("parent: SYS", "parent: HW")))[0]
        .message,
    ).toBe(
      "No level has the prefix HW. The parent is the prefix of another level: SYS, REQ.",
    );
    expect(
      problems(parseConfig(LEVELS.replace("prefix: SYS", "prefix: RISK")))[0]
        .message,
    ).toMatch(/System requirements and risks both use the prefix RISK/);
  });
});

describe("classificationRationale", () => {
  // the reason for each class travels with it into the documents.
  test("reads the rationale field, else the comment on the class's line", () => {
    const commented = config(
      "safety_class: B # a missed alert delays care\ndevice_class: IIa # MDR rule 11\n",
    );
    expect(classificationRationale(commented.data, commented.source)).toEqual({
      safety: "a missed alert delays care",
      device: "MDR rule 11",
    });
    const written = config(
      "safety_class: B # old note\nsafety_class_rationale: No serious injury possible.\n",
    );
    expect(classificationRationale(written.data, written.source)).toEqual({
      safety: "No serious injury possible.",
    });
    expect(classificationRationale(config("project: Oxy\n").data)).toEqual({});
  });
});
