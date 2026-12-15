import { DEFAULT_PREFIXES, type Prefixes } from "./kinds.ts";
import { findReferences } from "./references.ts";

/**
 * A step of a manual test may name the requirements it checks. The test's
 * `verifies:` stays the total, so a step may not name a requirement the test
 * leaves out.
 */
export type StepText = { action: string; expected?: string };

/** The requirements a step names, in its action or its expected result. */
export function stepRequirements(
  step: StepText,
  prefixes: Prefixes = DEFAULT_PREFIXES,
): string[] {
  const text = [step.action, step.expected ?? ""].join("\n");
  const ids = findReferences(text, { prefixes })
    .filter((ref) => ref.kind === "requirement")
    .map((ref) => ref.id);
  return [...new Set(ids)];
}

/** The requirements steps name that the test's `verifies:` leaves out. */
export function unlistedStepRequirements(
  steps: StepText[],
  verifies: string[],
  prefixes: Prefixes = DEFAULT_PREFIXES,
): { step: number; requirement: string }[] {
  return steps.flatMap((step, i) =>
    stepRequirements(step, prefixes)
      .filter((id) => !verifies.includes(id))
      .map((requirement) => ({ step: i + 1, requirement })),
  );
}
