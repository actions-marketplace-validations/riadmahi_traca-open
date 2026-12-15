import { describe, expect, test } from "vitest";
import {
  DEFAULT_POLICY,
  estimatesOf,
  initialLevel,
  riskLevel,
} from "./risk.ts";

describe("estimatesOf", () => {
  test("reads before and after control from the front matter", () => {
    expect(
      estimatesOf({
        severity: 4,
        probability: 3,
        residual: { severity: 4, probability: 1 },
      }),
    ).toEqual({
      before: { severity: 4, probability: 3 },
      after: { severity: 4, probability: 1 },
    });
  });

  test("one level alone is not an estimate", () => {
    expect(estimatesOf({ severity: 4, residual: { probability: 2 } })).toEqual(
      {},
    );
  });
});

describe("initialLevel", () => {
  test("judges a risk as found, else as estimated after control", () => {
    expect(initialLevel({ severity: 4, probability: 3 })).toBe("unacceptable");
    expect(initialLevel({ residual: { severity: 2, probability: 2 } })).toBe(
      "acceptable",
    );
    expect(initialLevel({ severity: 4 })).toBeUndefined();
  });

  test("follows the policy", () => {
    const strict = { acceptableUpTo: 2, alarpUpTo: 4 };
    expect(riskLevel(1, 3, DEFAULT_POLICY)).toBe("acceptable");
    expect(riskLevel(1, 3, strict)).toBe("alarp");
    expect(riskLevel(2, 3, strict)).toBe("unacceptable");
  });
});
