/** The kinds of items a `qms/` folder holds, one Markdown file each. */
export const KINDS = [
  "need",
  "requirement",
  "risk",
  "test",
  "procedure",
  "soup",
] as const;

export type Kind = (typeof KINDS)[number];

export const FOLDER: Record<Kind, string> = {
  need: "needs",
  requirement: "requirements",
  risk: "risks",
  test: "tests",
  procedure: "procedures",
  soup: "soup",
};

export const LABEL: Record<Kind, { one: string; many: string }> = {
  need: { one: "need", many: "needs" },
  requirement: { one: "requirement", many: "requirements" },
  risk: { one: "risk", many: "risks" },
  test: { one: "test", many: "tests" },
  procedure: { one: "procedure", many: "procedures" },
  soup: { one: "SOUP", many: "SOUP" },
};

/** Where the requirements of one level sit: SYS in requirements/system. */
export type LevelPlace = { name: string; prefix: string; folder: string };

/**
 * The id prefix of each kind; `levels` adds the requirement levels declared
 * in `traca.yml`, SYS for system requirements, and their folders.
 */
export type Prefixes = Record<Kind, string> & {
  levels?: readonly LevelPlace[];
};

export const DEFAULT_PREFIXES: Prefixes = {
  need: "NEED",
  requirement: "REQ",
  risk: "RISK",
  test: "TEST",
  procedure: "SOP",
  soup: "SOUP",
};

export type LinkType =
  "satisfies" | "validates" | "verifies" | "mitigates" | "derives_from";
export type InverseLinkType =
  | "satisfied_by"
  | "validated_by"
  | "verified_by"
  | "mitigated_by"
  | "decomposed_into";

/** Links are written on one side only: by the `from` kind, towards the `to` kind. */
export const LINK_RULES: Record<
  LinkType,
  { from: Kind; to: Kind; inverse: InverseLinkType; verb: string }
> = {
  satisfies: {
    from: "requirement",
    to: "need",
    inverse: "satisfied_by",
    verb: "satisfy",
  },
  validates: {
    from: "test",
    to: "need",
    inverse: "validated_by",
    verb: "validate",
  },
  verifies: {
    from: "test",
    to: "requirement",
    inverse: "verified_by",
    verb: "verify",
  },
  mitigates: {
    from: "requirement",
    to: "risk",
    inverse: "mitigated_by",
    verb: "mitigate",
  },
  /** A requirement decomposed from its parent, a level up. */
  derives_from: {
    from: "requirement",
    to: "requirement",
    inverse: "decomposed_into",
    verb: "derive from",
  },
};

export const LINK_TYPES = Object.keys(LINK_RULES) as LinkType[];

export function isLinkType(name: string): name is LinkType {
  return name in LINK_RULES;
}

export function kindOfId(
  id: unknown,
  prefixes: Prefixes = DEFAULT_PREFIXES,
): Kind | undefined {
  if (typeof id !== "string") return undefined;
  const prefix = prefixOfId(id);
  return (
    KINDS.find((kind) => prefixes[kind] === prefix) ??
    (prefixes.levels?.some((level) => level.prefix === prefix)
      ? "requirement"
      : undefined)
  );
}

/** SYS for SYS-001. */
export function prefixOfId(id: string): string {
  return id.slice(0, id.lastIndexOf("-"));
}

export function kindOfPath(path: string): Kind | undefined {
  const folder = path.split("/")[0];
  return KINDS.find((kind) => FOLDER[kind] === folder);
}

export function formatId(prefix: string, number: number): string {
  return `${prefix}-${String(number).padStart(3, "0")}`;
}

/** The records a quality system may keep, for `quality_system.holds`. */
export const RECORDS = [
  "requirements",
  "risks",
  "tests",
  "procedures",
  "deviations",
  "documents",
] as const;

export type RecordType = (typeof RECORDS)[number];
