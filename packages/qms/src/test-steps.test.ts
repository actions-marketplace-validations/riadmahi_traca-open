import { describe, expect, test } from "vitest";
import { stepRequirements, unlistedStepRequirements } from "./test-steps.ts";

describe("stepRequirements", () => {
  test("reads the requirements a step names, in its action or expected result", () => {
    expect(
      stepRequirements({
        action: "Switch the phone to dark mode (REQ-012).",
        expected: "The screen dims: REQ-012, REQ-016.",
      }),
    ).toEqual(["REQ-012", "REQ-016"]);
  });

  test("a step that names no requirement, or only other items, names none", () => {
    expect(stepRequirements({ action: "Connect the simulator." })).toEqual([]);
    expect(stepRequirements({ action: "See RISK-002 and TEST-004." })).toEqual(
      [],
    );
  });
});

describe("unlistedStepRequirements", () => {
  test("flags a requirement a step names but verifies leaves out", () => {
    expect(
      unlistedStepRequirements(
        [{ action: "Check REQ-009." }, { action: "Check REQ-012, REQ-099." }],
        ["REQ-009", "REQ-012"],
      ),
    ).toEqual([{ step: 2, requirement: "REQ-099" }]);
  });
});
