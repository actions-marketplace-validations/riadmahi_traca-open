import * as z from "zod";

/**
 * The rules a procedure may name in its `rules:` list: what each one says,
 * the standard's clause it answers and the settings it takes. Checking a
 * rule against what happened in a repository is up to the tool that reads it.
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

export const DEFAULT_PARAMS: RuleParams = {
  branches: ["main"],
  approvals: 1,
  tags: "v*",
  issues: ["Non-conformity", "NC"],
  days: 30,
};

type RuleSpec = {
  /** The parameters this rule reads; the others are ignored. */
  params: ParamName[];
  /** The standard's clause, for the quality person who looks for it. */
  clause: string;
  sentence: (params: RuleParams) => string;
};

export const CATALOG: Record<RuleId, RuleSpec> = {
  "reviewed-before-merge": {
    params: ["branches", "approvals"],
    clause: "IEC 62304 §5.5.3",
    sentence: ({ branches, approvals }) =>
      `Every pull request merged into ${either(branches)} is approved by ${
        approvals === 1 ? "someone" : `${approvals} people`
      } other than its author.`,
  },
  "names-approved-requirement": {
    params: ["branches"],
    clause: "IEC 62304 §5.1.1",
    sentence: ({ branches }) =>
      `Every pull request merged into ${either(branches)} names at least one approved requirement.`,
  },
  "tests-pass-before-merge": {
    params: ["branches"],
    clause: "IEC 62304 §5.6.7",
    sentence: ({ branches }) =>
      `Tests pass on the last commit of a pull request before it is merged into ${either(branches)}.`,
  },
  "requirement-approved-first": {
    params: ["branches"],
    clause: "IEC 62304 §5.2.6",
    sentence: ({ branches }) =>
      `A requirement is approved before a pull request that implements it is merged into ${either(branches)}.`,
  },
  "risk-review-on-control-change": {
    params: [],
    clause: "IEC 62304 §7.4",
    sentence: () =>
      "A change to a requirement that reduces a risk is followed by a review of that risk.",
  },
  "soup-assessed": {
    params: [],
    clause: "IEC 62304 §8.1.2",
    sentence: () => "Every new dependency has a SOUP assessment.",
  },
  "release-signed": {
    params: ["tags"],
    clause: "IEC 62304 §5.8",
    sentence: ({ tags }) =>
      `Every release tagged ${tags} has a signed frozen version.`,
  },
  "issue-analysed-in-time": {
    params: ["issues", "days"],
    clause: "ISO 13485 §8.3",
    sentence: ({ issues, days }) =>
      `Every issue marked ${either(issues)} is analysed within ${days} days of being opened.`,
  },
  "issue-closed-by-another": {
    params: ["issues"],
    clause: "ISO 13485 §8.3",
    sentence: ({ issues }) =>
      `Every issue marked ${either(issues)} is closed by someone other than the person who opened it.`,
  },
};

/** The settings each rule reads; the others are refused. */
export const RULE_PARAMS = Object.fromEntries(
  RULE_IDS.map((id) => [id, CATALOG[id].params]),
) as Record<RuleId, ParamName[]>;

function either(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "any branch";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

// ── In the front matter of a procedure ──────────────────────────────────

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

function catalogEntry(rule: RuleId) {
  const shape = Object.fromEntries(
    CATALOG[rule].params.map((name) => [name, PARAM_SCHEMA[name].optional()]),
  );
  return z.strictObject({ rule: z.literal(rule), ...shape, source });
}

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
  const params = CATALOG[rule].params;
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

export function isCheck(entry: RuleEntry): entry is CheckEntry {
  return "check" in entry;
}

/** The parameters of a rule, with the defaults for what it leaves out. */
export function paramsOf(entry: CatalogEntry): RuleParams {
  const params = { ...DEFAULT_PARAMS };
  for (const name of CATALOG[entry.rule].params)
    if (entry[name] !== undefined)
      Object.assign(params, { [name]: entry[name] });
  return params;
}

/** The rule as one plain sentence. */
export function ruleSentence(entry: RuleEntry): string {
  if (isCheck(entry)) return entry.check;
  return CATALOG[entry.rule].sentence(paramsOf(entry));
}

/** Whether a branch or tag name matches a pattern where `*` stands for anything. */
export function matches(pattern: string, name: string): boolean {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`).test(name);
}
