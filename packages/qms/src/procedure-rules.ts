import * as z from "zod";

/**
 * The rules a procedure may name in its `rules:` list, and the settings each
 * one takes. The format only says how a rule is written; checking a rule
 * against what happened in a repository is up to the tool that reads it.
 */
export const RULE_IDS = [
  "reviewed-before-merge",
  "names-approved-requirement",
  "tests-pass-before-merge",
  "requirement-approved-first",
  "risk-review-on-control-change",
  "soup-assessed",
  "release-signed",
  "issue-analysed-in-time",
  "issue-closed-by-another",
] as const;

export type RuleId = (typeof RULE_IDS)[number];

export type RuleParams = {
  /** Branches the rule watches, as names or patterns like `release/*`. */
  branches: string[];
  /** How many people other than the author approve. */
  approvals: number;
  /** Tags that mark a release, as a pattern like `v*`. */
  tags: string;
  /** Issues the rule watches, by type or label, like `Non-conformity`. */
  issues: string[];
  /** How many days a step may take. */
  days: number;
};

export type ParamName = keyof RuleParams;

/** The settings each rule reads; the others are refused. */
export const RULE_PARAMS: Record<RuleId, ParamName[]> = {
  "reviewed-before-merge": ["branches", "approvals"],
  "names-approved-requirement": ["branches"],
  "tests-pass-before-merge": ["branches"],
  "requirement-approved-first": ["branches"],
  "risk-review-on-control-change": [],
  "soup-assessed": [],
  "release-signed": ["tags"],
  "issue-analysed-in-time": ["issues", "days"],
  "issue-closed-by-another": ["issues"],
};

export const DEFAULT_PARAMS: RuleParams = {
  branches: ["main"],
  approvals: 1,
  tags: "v*",
  issues: ["Non-conformity", "NC"],
  days: 30,
};

const branches = z
  .array(z.string().trim().min(1), {
    error:
      'Write "branches" as a list of branch names, like [main, release/*].',
  })
  .min(1, { error: 'List at least one branch under "branches", like [main].' });

const approvals = z
  .int({ error: '"approvals" is a whole number, like 1.' })
  .min(1, {
    error: '"approvals" is at least 1: someone other than the author approves.',
  })
  .max(5, { error: '"approvals" is at most 5.' });

const tags = z
  .string({ error: 'Write "tags" as a pattern, like v*.' })
  .trim()
  .min(1, { error: 'Write "tags" as a pattern, like v*.' });

const issues = z
  .array(z.string().trim().min(1), {
    error:
      'Write "issues" as a list of issue types or labels, like [Non-conformity].',
  })
  .min(1, {
    error: 'List at least one issue type or label under "issues".',
  });

const days = z
  .int({ error: '"days" is a whole number, like 30.' })
  .min(1, { error: '"days" is at least 1.' })
  .max(365, { error: '"days" is at most 365.' });

const PARAM_SCHEMA = { branches, approvals, tags, issues, days } as const;

/**
 * Where the rule was read, when the procedure's text is kept elsewhere:
 * `QP-007 §4.2`, for the auditor who compares.
 */
const source = z
  .string({
    error: 'Write "source" as the paragraph it comes from, like QP-007 §4.2.',
  })
  .trim()
  .min(1)
  .optional();

function catalogEntry(rule: RuleId) {
  const shape = Object.fromEntries(
    RULE_PARAMS[rule].map((name) => [name, PARAM_SCHEMA[name].optional()]),
  );
  return z.strictObject({ rule: z.literal(rule), ...shape, source });
}

/** A rule no tool can check on its own: someone ticks it and signs. */
const checkEntry = z.strictObject({
  source,
  check: z
    .string({
      error: 'Write "check" as one sentence, like "A design review is held."',
    })
    .trim()
    .min(1, { error: 'Say in one sentence what "check" asks for.' }),
});

export type CatalogEntry = {
  rule: RuleId;
  source?: string;
} & Partial<RuleParams>;
export type CheckEntry = { check: string; source?: string };
export type RuleEntry = CatalogEntry | CheckEntry;

function isRuleId(name: unknown): name is RuleId {
  return RULE_IDS.some((id) => id === name);
}

function unknownSetting(entry: unknown, key: string): string {
  const rule =
    typeof entry === "object" && entry && "rule" in entry
      ? (entry as { rule: unknown }).rule
      : undefined;
  if (!isRuleId(rule))
    return `A "check" is one sentence only. Remove "${key}".`;
  const params = RULE_PARAMS[rule];
  return params.length === 0
    ? `The rule ${rule} has no settings. Remove "${key}".`
    : `The rule ${rule} does not know "${key}". Its settings are: ${params.join(", ")}.`;
}

/**
 * One rule of a procedure: `rule:` names a rule of the catalog, with its
 * settings; `check:` is a sentence someone ticks and signs.
 */
export const ruleEntrySchema = z
  .unknown()
  .transform((input, ctx): RuleEntry => {
    const record = typeof input === "object" && input !== null ? input : {};
    const schema =
      "check" in record && !("rule" in record)
        ? checkEntry
        : "rule" in record && isRuleId(record.rule)
          ? catalogEntry(record.rule)
          : undefined;
    if (!schema) {
      const name = "rule" in record ? String(record.rule) : undefined;
      ctx.addIssue({
        code: "custom",
        message: name
          ? `Traca does not know the rule "${name}". The rules are: ${RULE_IDS.join(", ")}.`
          : 'Write each rule as "rule:" with a rule of the catalog, or "check:" with one sentence.',
      });
      return z.NEVER;
    }
    const result = schema.safeParse(input);
    if (result.success) return result.data as RuleEntry;
    for (const issue of result.error.issues)
      if (issue.code === "unrecognized_keys")
        for (const key of issue.keys)
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: unknownSetting(input, key),
          });
      else
        ctx.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        });
    return z.NEVER;
  });
