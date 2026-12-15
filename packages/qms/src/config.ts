import { DEFAULT_POLICY, type RiskPolicy } from "./risk.ts";
import {
  DEFAULT_PREFIXES,
  FOLDER,
  KINDS,
  LABEL,
  type Prefixes,
} from "./kinds.ts";
import {
  schemaProblems,
  yamlProblem,
  type Parsed,
  type Problem,
} from "./problems.ts";
import { configSchema, type TracaConfig } from "./schemas.ts";
import { isRecord, readYaml, writeYaml } from "./yaml-text.ts";

export const CONFIG_PATH = "traca.yml";

/** `traca.yml` as read, with its text kept so it can be written back unchanged. */
export type Config = { data: TracaConfig; source?: string };

/** Every setting is optional: an empty or missing `traca.yml` is a valid project. */
export function parseConfig(text: string): Parsed<Config> {
  const yaml = readYaml(text);
  if (yaml.errors.length > 0) {
    return {
      ok: false,
      problems: yaml.errors.map((error) =>
        yamlProblem(CONFIG_PATH, error.line, error.code),
      ),
    };
  }
  const data = yaml.data ?? {};
  if (!isRecord(data)) {
    return {
      ok: false,
      problems: [
        {
          code: "invalid-field",
          path: CONFIG_PATH,
          line: 1,
          message:
            'traca.yml must hold settings, one "name: value" per line, like "project: Oxy".',
        },
      ],
    };
  }
  const result = configSchema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      problems: result.error.issues.flatMap((issue) =>
        schemaProblems(CONFIG_PATH, issue, yaml.lineOf, (_, key) =>
          unknownSetting(key),
        ),
      ),
    };
  }
  const problems = [
    ...duplicatePrefixes(result.data, yaml.lineOf),
    ...levelProblems(result.data, yaml.lineOf),
    ...technicalFileProblems(result.data, yaml.lineOf),
  ];
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { data: result.data, source: text } };
}

export function serializeConfig(config: Config): string {
  return writeYaml(config.source, config.data);
}

export function prefixesOf(config: TracaConfig): Prefixes {
  return {
    ...DEFAULT_PREFIXES,
    ...config.prefixes,
    ...(config.levels && {
      levels: levelsOf(config).map(({ name, prefix, folder }) => ({
        name,
        prefix,
        folder,
      })),
    }),
  };
}

/** A level of requirements, its folder relative to `qms/`. */
export type RequirementLevel = {
  name: string;
  prefix: string;
  folder: string;
  /** The prefix of the level it is decomposed from. */
  parent?: string;
};

/**
 * The levels of requirements. Without `levels` in `traca.yml` there is one,
 * the software requirements, in `requirements/`.
 */
export function levelsOf(config: TracaConfig): RequirementLevel[] {
  if (!config.levels)
    return [
      {
        name: "Software requirements",
        prefix: prefixesOf(config).requirement,
        folder: FOLDER.requirement,
      },
    ];
  return config.levels.map(({ name, prefix, folder, parent }) => ({
    name,
    prefix,
    folder: folder.replace(/\/$/, ""),
    ...(parent && { parent }),
  }));
}

export function riskPolicyOf(config: TracaConfig): RiskPolicy {
  const policy = config.risk_policy;
  if (!policy) return DEFAULT_POLICY;
  return {
    acceptableUpTo: policy.acceptable_up_to,
    alarpUpTo: policy.alarp_up_to,
  };
}

function unknownSetting(key: string): string {
  const settings = Object.keys(configSchema.shape).join(", ");
  return `Traca does not know the setting "${key}". Check its spelling. The settings are: ${settings}.`;
}

function duplicatePrefixes(
  config: TracaConfig,
  lineOf: (path: readonly PropertyKey[]) => number,
): Problem[] {
  const prefixes = prefixesOf(config);
  return KINDS.flatMap((kind, index) => {
    const other = KINDS.slice(0, index).find(
      (earlier) => prefixes[earlier] === prefixes[kind],
    );
    if (!other) return [];
    return [
      {
        code: "invalid-field" as const,
        path: CONFIG_PATH,
        line: lineOf(["prefixes", kind]),
        message: `${LABEL[other].many} and ${LABEL[kind].many} both use the prefix ${prefixes[kind]}, so their ids would mix up. Give ${LABEL[kind].many} their own prefix.`,
      },
    ];
  });
}

function levelProblems(
  config: TracaConfig,
  lineOf: (path: readonly PropertyKey[]) => number,
): Problem[] {
  const levels = config.levels ?? [];
  const prefixes = prefixesOf(config);
  return levels.flatMap((level, index) => {
    const at = (field: string, message: string): Problem => ({
      code: "invalid-field",
      path: CONFIG_PATH,
      line: lineOf(["levels", index, field]),
      message,
    });
    const earlier = levels.slice(0, index);
    const other = KINDS.find(
      (kind) => kind !== "requirement" && prefixes[kind] === level.prefix,
    );
    if (other)
      return [
        at(
          "prefix",
          `${level.name} and ${LABEL[other].many} both use the prefix ${level.prefix}, so their ids would mix up. Give the level its own prefix.`,
        ),
      ];
    if (earlier.some((found) => found.prefix === level.prefix))
      return [
        at(
          "prefix",
          `Two levels use the prefix ${level.prefix}. Give each level its own prefix.`,
        ),
      ];
    if (level.parent === level.prefix)
      return [
        at(
          "parent",
          `${level.name} cannot be decomposed from itself. Name the level it comes from, like SYS.`,
        ),
      ];
    if (level.parent && !levels.some((found) => found.prefix === level.parent))
      return [
        at(
          "parent",
          `No level has the prefix ${level.parent}. The parent is the prefix of another level: ${levels.map((found) => found.prefix).join(", ")}.`,
        ),
      ];
    return [];
  });
}

/** Two files of the same name would share one address. */
function technicalFileProblems(
  config: TracaConfig,
  lineOf: (path: readonly PropertyKey[]) => number,
): Problem[] {
  const files = config.technical_files ?? [];
  return files.flatMap((file, index) =>
    files
      .slice(0, index)
      .some(
        (earlier) =>
          technicalFileSlug(earlier.name) === technicalFileSlug(file.name),
      )
      ? [
          {
            code: "invalid-field" as const,
            path: CONFIG_PATH,
            line: lineOf(["technical_files", index, "name"]),
            message: `Two technical files are named "${file.name}". Give each its own name.`,
          },
        ]
      : [],
  );
}

/**
 * Why the manufacturer chose each class: its rationale field, else the
 * comment written on its line of `traca.yml`, as teams already do.
 */
export function classificationRationale(
  data: TracaConfig,
  source = "",
): { safety?: string; device?: string } {
  const comment = (key: string) =>
    new RegExp(`^${key}:[^#\\n]*#\\s*(.+)$`, "m").exec(source)?.[1]?.trim();
  const safety = data.safety_class_rationale?.trim() || comment("safety_class");
  const device = data.device_class_rationale?.trim() || comment("device_class");
  return {
    ...(data.safety_class && safety ? { safety } : {}),
    ...(data.device_class && device ? { device } : {}),
  };
}

/** "CE marking" → `ce-marking`: two technical files may not share one. */
export function technicalFileSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
