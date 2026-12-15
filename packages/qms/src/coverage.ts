export type TraceLink = { from: string; to: string };

export type Coverage = {
  covered: string[];
  gaps: string[];
  percent: number;
};

/** Which sources have at least one link, e.g. requirements verified by a test. */
export function coverage(sources: string[], links: TraceLink[]): Coverage {
  const linked = new Set(links.map((link) => link.from));
  const covered = sources.filter((id) => linked.has(id));
  const gaps = sources.filter((id) => !linked.has(id));
  const percent =
    sources.length === 0
      ? 100
      : Math.round((covered.length / sources.length) * 100);
  return { covered, gaps, percent };
}

export function isLinked(
  links: TraceLink[],
  from: string,
  to: string,
): boolean {
  return links.some((link) => link.from === from && link.to === to);
}

type TypedLink = { type: string; from: string; to: string };

/**
 * The count of what is untested: a requirement no
 * test verifies and that is not decomposed into others. A decomposed one is
 * verified through the requirements derived from it, whose own holes
 * are counted on them.
 */
export function untestedIds(
  requirements: string[],
  links: TypedLink[],
): string[] {
  const covered = new Set(
    links
      .filter(
        (link) => link.type === "verifies" || link.type === "derives_from",
      )
      .map((link) => link.to),
  );
  return requirements.filter((id) => !covered.has(id));
}

/** Requirements tested, out of all of them, by the rule of `untestedIds`. */
export function testedCoverage(
  requirements: string[],
  links: TypedLink[],
): Coverage {
  const gaps = new Set(untestedIds(requirements, links));
  return coverage(
    requirements,
    requirements
      .filter((id) => !gaps.has(id))
      .map((id) => ({ from: id, to: id })),
  );
}

/**
 * Risks whose control is shown to work: reduced by at least one
 * requirement, and each requirement that reduces it verified by a test: no
 * `control-not-verified` gap.
 */
export function verifiedControls(
  risks: string[],
  links: TypedLink[],
): Coverage {
  const verified = new Set(
    links.filter((link) => link.type === "verifies").map((link) => link.to),
  );
  const controls = (risk: string) =>
    links
      .filter((link) => link.type === "mitigates" && link.to === risk)
      .map((link) => link.from);
  const shown = risks.filter((risk) => {
    const by = controls(risk);
    return by.length > 0 && by.every((id) => verified.has(id));
  });
  return coverage(
    risks,
    shown.map((id) => ({ from: id, to: id })),
  );
}
