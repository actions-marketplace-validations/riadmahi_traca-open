import { describe, expect, it } from "vitest";
import { testedCoverage, untestedIds, verifiedControls } from "./coverage.ts";

// A made-up monitor: SYS-001 has its own test, SYS-002 is
// decomposed, SYS-004 is neither; REQ-006 has no test.
const requirements = ["SYS-001", "SYS-002", "SYS-004", "REQ-001", "REQ-006"];
const links = [
  { type: "verifies", from: "TEST-010", to: "SYS-001" },
  { type: "derives_from", from: "REQ-001", to: "SYS-002" },
  { type: "derives_from", from: "REQ-006", to: "SYS-002" },
  { type: "verifies", from: "TEST-001", to: "REQ-001" },
  { type: "mitigates", from: "REQ-006", to: "RISK-001" },
];

describe("untestedIds", () => {
  it("counts a requirement neither tested nor decomposed, at any level", () => {
    expect(untestedIds(requirements, links)).toEqual(["SYS-004", "REQ-006"]);
  });

  it("counts every requirement when nothing is linked", () => {
    expect(untestedIds(["REQ-001"], [])).toEqual(["REQ-001"]);
  });
});

describe("testedCoverage", () => {
  it("counts out of every requirement, decomposed ones included", () => {
    const tested = testedCoverage(requirements, links);
    expect(tested.covered).toEqual(["SYS-001", "SYS-002", "REQ-001"]);
    expect(tested.gaps).toEqual(["SYS-004", "REQ-006"]);
    expect(tested.percent).toBe(60);
  });
});

describe("verifiedControls", () => {
  it("counts a risk controlled only when each control is tested", () => {
    const risks = ["RISK-001", "RISK-002", "RISK-003"];
    const withControls = [
      ...links,
      { type: "mitigates", from: "REQ-001", to: "RISK-002" },
    ];
    const verified = verifiedControls(risks, withControls);
    expect(verified.covered).toEqual(["RISK-002"]);
    expect(verified.gaps).toEqual(["RISK-001", "RISK-003"]);
  });
});
