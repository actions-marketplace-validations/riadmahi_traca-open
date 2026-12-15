// ISO 14971 risk estimation on a 5 × 5 grid. Each manufacturer defines its own
// acceptability policy; these thresholds are the default until a project sets its own.

export type Level = 1 | 2 | 3 | 4 | 5;
export type RiskLevel = "acceptable" | "alarp" | "unacceptable";

export const SEVERITY: Record<Level, string> = {
  1: "Negligible",
  2: "Minor",
  3: "Serious",
  4: "Critical",
  5: "Catastrophic",
};

export const PROBABILITY: Record<Level, string> = {
  1: "Improbable",
  2: "Remote",
  3: "Occasional",
  4: "Probable",
  5: "Frequent",
};

export type RiskPolicy = { acceptableUpTo: number; alarpUpTo: number };

export const DEFAULT_POLICY: RiskPolicy = { acceptableUpTo: 4, alarpUpTo: 9 };

export function riskLevel(
  severity: Level,
  probability: Level,
  policy = DEFAULT_POLICY,
): RiskLevel {
  const score = severity * probability;
  if (score <= policy.acceptableUpTo) return "acceptable";
  if (score <= policy.alarpUpTo) return "alarp";
  return "unacceptable";
}

/** Severity and probability of a risk, at one moment of its control. */
export type Estimate = { severity: Level; probability: Level };

type Levels = { severity?: unknown; probability?: unknown };

function isLevel(value: unknown): value is Level {
  return typeof value === "number" && [1, 2, 3, 4, 5].includes(value);
}

function estimate(levels: Levels | undefined): Estimate | undefined {
  if (!levels) return undefined;
  const { severity, probability } = levels;
  if (!isLevel(severity) || !isLevel(probability)) return undefined;
  return { severity, probability };
}

/** A risk's estimates from its front matter; one level alone is not an estimate. */
export function estimatesOf(data: Record<string, unknown>): {
  before?: Estimate;
  after?: Estimate;
} {
  return {
    before: estimate(data),
    after: estimate(data.residual as Levels | undefined),
  };
}

/** The level a risk is judged on: as found, else as estimated after control. */
export function initialLevel(
  data: Record<string, unknown>,
  policy: RiskPolicy = DEFAULT_POLICY,
): RiskLevel | undefined {
  const { before, after } = estimatesOf(data);
  const found = before ?? after;
  return found && riskLevel(found.severity, found.probability, policy);
}
