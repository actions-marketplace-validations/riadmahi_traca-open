import * as z from "zod";
import { RECORDS, type Kind } from "./kinds.ts";
import { ruleEntrySchema } from "./procedure-rules.ts";
import { PROBABILITY, SEVERITY } from "./risk.ts";

/** IEC 62304 software safety classes. */
export const SAFETY_CLASSES = ["A", "B", "C"] as const;

/** Device classes, as the EU MDR names them. */
export const DEVICE_CLASSES = ["I", "IIa", "IIb", "III"] as const;

/** The frameworks a technical file in `traca.yml` may follow. */
export const FRAMEWORKS = ["mdr", "fda", "iec-62304"] as const;

const ID_FORMAT = /^[A-Z][A-Z0-9]*-\d+$/;

function missing(input: unknown): boolean {
  return input === undefined;
}

function id(example: string) {
  return z
    .string({
      error: (issue) =>
        missing(issue.input)
          ? `The id is missing. Add a line like "id: ${example}" so other files can link to this one.`
          : `The id must be text, like ${example}.`,
    })
    .regex(ID_FORMAT, {
      error: `Write the id as letters, a dash and a number, like ${example}.`,
    });
}

function title(label: string) {
  return z
    .string({
      error: (issue) =>
        missing(issue.input)
          ? `The title is missing. Add "title:" with one line that says what this ${label} is about.`
          : "The title must be a line of text.",
    })
    .refine((text) => text.trim() !== "", {
      error: `The title is empty. Say in one line what this ${label} is about.`,
    });
}

function ids(field: string, target: string, example: string) {
  return z.array(
    z.string().regex(ID_FORMAT, {
      error: `Each entry of "${field}" is the id of a ${target}, like ${example}.`,
    }),
    {
      error: `Write "${field}" as a list of ${target} ids, like [${example}].`,
    },
  );
}

function level(name: "severity" | "probability") {
  const scale = name === "severity" ? SEVERITY : PROBABILITY;
  return z.literal([1, 2, 3, 4, 5], {
    error: `The ${name} is a number from 1 (${scale[1].toLowerCase()}) to 5 (${scale[5].toLowerCase()}).`,
  });
}

function oneOf<const T extends string>(name: string, values: readonly T[]) {
  return z.enum(values as [T, ...T[]], {
    error: `The ${name} is one of: ${values.join(", ")}.`,
  });
}

/**
 * The item's number in the team's own quality system, like DOC-123:
 * kept beside Traca's id, so both systems name the same thing.
 */
const externalId = z
  .string({
    error:
      'Write "external_id" as the number your quality system gives it, like DOC-123.',
  })
  .trim()
  .min(1, { error: '"external_id" is empty. Write the number, like DOC-123.' })
  .max(40, { error: '"external_id" is at most 40 characters.' })
  .optional();

function line(name: string, example: string) {
  return z.string({
    error: `The ${name} is one line of text, like "${example}".`,
  });
}

/** How a need is shown to be met when no test validates it. */
export const VALIDATION_METHODS = [
  "usability-study",
  "clinical-evaluation",
] as const;

export const needSchema = z.strictObject({
  id: id("NEED-001"),
  title: title("need"),
  user: line("user", "Ward nurse").optional(),
  environment: line("environment", "Hospital ward, day and night").optional(),
  scenario: line("scenario", "Night round, sleeping patient").optional(),
  validation: oneOf("validation", VALIDATION_METHODS).optional(),
  external_id: externalId,
});

/** How a requirement is verified when no test does it. */
export const VERIFICATION_METHODS = ["inspection", "analysis"] as const;

export const requirementSchema = z.strictObject({
  id: id("REQ-042"),
  title: title("requirement"),
  external_id: externalId,
  verification: oneOf("verification", VERIFICATION_METHODS).optional(),
  links: z
    .strictObject({
      satisfies: ids("satisfies", "need", "NEED-001").optional(),
      mitigates: ids("mitigates", "risk", "RISK-007").optional(),
      derives_from: ids("derives_from", "requirement", "SYS-001").optional(),
    })
    .optional(),
});

export const riskSchema = z.strictObject({
  id: id("RISK-007"),
  title: title("risk"),
  external_id: externalId,
  severity: level("severity").optional(),
  probability: level("probability").optional(),
  residual: z
    .strictObject({
      severity: level("severity").optional(),
      probability: level("probability").optional(),
    })
    .optional(),
});

/** How a test is run: by CI (the default), or by a person on a bench. */
export const TEST_METHODS = ["automated", "manual"] as const;

const step = z.strictObject(
  {
    action: z.string({
      error: 'Each step has an "action": what the tester does.',
    }),
    expected: z
      .string({ error: 'A step\'s "expected" is one line of text.' })
      .optional(),
  },
  { error: 'Write each step as "- action: …", with an "expected:" line.' },
);

export const testSchema = z.strictObject({
  id: id("TEST-013"),
  title: title("test"),
  external_id: externalId,
  method: oneOf("method", TEST_METHODS).optional(),
  /** What a manual test needs on the bench: devices, calibrated tools. */
  equipment: z
    .array(z.string(), {
      error:
        'Write "equipment" as a list, like [Calibrated SpO2 simulator, Pixel 8].',
    })
    .optional(),
  expected: line(
    "expected result",
    "Every value matches within 2 %",
  ).optional(),
  steps: z
    .array(step, {
      error: 'Write "steps" as a list, one "- action:" per step.',
    })
    .optional(),
  links: z
    .strictObject({
      verifies: ids("verifies", "requirement", "REQ-042").optional(),
      validates: ids("validates", "need", "NEED-001").optional(),
    })
    .optional(),
});

export const procedureSchema = z.strictObject({
  id: id("SOP-001"),
  title: title("procedure"),
  external_id: externalId,
  purpose: z
    .string({ error: "The purpose is one or two sentences of text." })
    .optional(),
  rules: z
    .array(ruleEntrySchema, {
      error: 'Write "rules" as a list, one "- rule:" or "- check:" per line.',
    })
    .optional(),
});

/** Where a SOUP comes from: CI's SBOM, or a person, for what no SBOM sees. */
export const SOUP_ORIGINS = ["sbom", "manual"] as const;

function note(name: string, example: string) {
  return z.string({
    error: `The ${name} note is a sentence or two of text, like "${example}".`,
  });
}

/**
 * Third-party software (IEC 62304 §8.1.2). The title is its name. It is
 * evaluated once both notes are written: why it is safe enough, and what it
 * is used for.
 */
export const soupSchema = z.strictObject({
  id: id("SOUP-001"),
  title: title("SOUP"),
  external_id: externalId,
  version: line("version", "4.17.21").optional(),
  license: line("license", "MIT").optional(),
  supplier: line("supplier", "OpenJS Foundation").optional(),
  purl: line("package URL", "pkg:npm/lodash@4.17.21").optional(),
  origin: oneOf("origin", SOUP_ORIGINS).optional(),
  risk: note(
    "risk",
    "Pure functions, no I/O; a failure shows in unit tests.",
  ).optional(),
  usage: note("usage", "Date formatting in the alarm history.").optional(),
});

export const FRONT_MATTER_SCHEMA = {
  need: needSchema,
  requirement: requirementSchema,
  risk: riskSchema,
  test: testSchema,
  procedure: procedureSchema,
  soup: soupSchema,
} satisfies Record<Kind, z.ZodType>;

export type FrontMatter = {
  [K in Kind]: z.infer<(typeof FRONT_MATTER_SCHEMA)[K]>;
};

const prefix = z.string().regex(/^[A-Z][A-Z0-9]*$/, {
  error: "A prefix is written in capital letters, like REQ.",
});

function score(name: string) {
  const error = `${name} is a whole number from 1 to 25 (severity × probability).`;
  return z.int({ error }).min(1, { error }).max(25, { error });
}

/** A level's folder, inside `requirements/`: `requirements/system`. */
const levelFolder = z
  .string({ error: 'A level\'s folder is text, like "requirements/system".' })
  .regex(/^requirements(\/[a-z0-9][a-z0-9._-]*)*\/?$/, {
    error:
      'A level\'s folder sits in requirements/, in lower case, like "requirements/system".',
  });

/** One level of requirements: system, software, hardware… */
const levelSchema = z.strictObject(
  {
    name: z
      .string({
        error: 'Name the level, like "System requirements".',
      })
      .trim()
      .min(1, { error: 'Name the level, like "System requirements".' })
      .max(60),
    prefix,
    folder: levelFolder,
    /** The prefix of the level it is decomposed from: SYS. */
    parent: prefix.optional(),
  },
  {
    error:
      'Write each level as "- name:", with a "prefix:" and a "folder:", like:\n  - name: System requirements\n    prefix: SYS\n    folder: requirements/system',
  },
);

/** A submission in progress: what it follows, from which frozen version. */
const technicalFileSchema = z.strictObject(
  {
    name: z
      .string({ error: 'Name the technical file, like "CE marking".' })
      .trim()
      .min(1, { error: 'Name the technical file, like "CE marking".' })
      .max(60),
    framework: oneOf("framework", FRAMEWORKS),
    version: z
      .string({
        error: "The version is the tag of a frozen version, like v1.0.0.",
      })
      .trim()
      .min(1, {
        error: "The version is the tag of a frozen version, like v1.0.0.",
      }),
    /** The variant it was frozen on: `paediatric-extension`. */
    variant: z
      .string({
        error:
          "The variant is the name of its branch, like paediatric-extension.",
      })
      .trim()
      .min(1)
      .optional(),
  },
  {
    error:
      'Write each technical file as "- name:", with a "framework:" and a "version:", like:\n  - name: CE marking\n    framework: mdr\n    version: v1.0.0',
  },
);

export const configSchema = z.strictObject({
  project: z.string({ error: "The project name must be text." }).optional(),
  safety_class: oneOf("safety class (IEC 62304)", SAFETY_CLASSES).optional(),
  device_class: oneOf("device class", DEVICE_CLASSES).optional(),
  /** Why the manufacturer chose these classes, printed with them. */
  safety_class_rationale: z
    .string({ error: "The rationale of the safety class must be text." })
    .optional(),
  device_class_rationale: z
    .string({ error: "The rationale of the device class must be text." })
    .optional(),
  risk_policy: z
    .strictObject({
      acceptable_up_to: score("acceptable_up_to"),
      alarp_up_to: score("alarp_up_to"),
    })
    .refine((policy) => policy.acceptable_up_to <= policy.alarp_up_to, {
      error:
        "acceptable_up_to must not be above alarp_up_to: a risk cannot be acceptable and worse than ALARP at once.",
    })
    .optional(),
  prefixes: z
    .strictObject({
      need: prefix.optional(),
      requirement: prefix.optional(),
      risk: prefix.optional(),
      test: prefix.optional(),
      procedure: prefix.optional(),
      soup: prefix.optional(),
    })
    .optional(),
  levels: z
    .array(levelSchema, {
      error:
        'Write "levels" as a list, one "- name:" per level of requirements.',
    })
    .min(1, { error: '"levels" is empty: remove it, or add a level.' })
    .optional(),
  technical_files: z
    .array(technicalFileSchema, {
      error:
        'Write "technical_files" as a list, one "- name:" per technical file.',
    })
    .optional(),
  quality_system: z
    .strictObject({
      name: z
        .string({
          error: "Name your quality system, like Qualio or SharePoint.",
        })
        .trim()
        .min(1, {
          error: "Name your quality system, like Qualio or SharePoint.",
        })
        .max(60),
      holds: z
        .array(oneOf("record", RECORDS), {
          error: `Write "holds" as a list of what it keeps, like [procedures, documents].`,
        })
        .optional(),
      capa: z
        .url({ error: '"capa" is the web address of your CAPA tool.' })
        .optional(),
    })
    .optional(),
});

export type TracaConfig = z.infer<typeof configSchema>;
