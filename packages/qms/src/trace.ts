import { trailersOf, type Cite, type CodeReference } from "./code.ts";
import { riskPolicyOf } from "./config.ts";
import type { Item } from "./item.ts";
import type { Prefixes } from "./kinds.ts";
import { linksOf, type Link } from "./links.ts";
import type { Problem } from "./problems.ts";
import { closestId } from "./references.ts";
import { initialLevel, type RiskLevel } from "./risk.ts";
import type { Tree } from "./validate-tree.ts";

/** A commit as `git log` gives it, with the files it changed. */
export type Commit = {
  sha: string;
  parents: string[];
  subject: string;
  message: string;
  files: string[];
};

/** One requirement and everything that traces to it. */
export type TraceRow = {
  id: string;
  title: string;
  path: string;
  satisfies: string[];
  mitigates: string[];
  derivesFrom: string[];
  /** Requirements derived from this one, a level down. */
  decomposedInto: string[];
  verifiedBy: string[];
  /** `verification:` when it is shown without a test. */
  verification?: string;
  /** `@req` annotations in the code. */
  implementedAt: CodeReference[];
  /** Annotations and test names in the tests. */
  testedAt: CodeReference[];
};

export type Gap =
  /** A requirement no test verifies, not decomposed, with no other method. */
  | { kind: "untested"; id: string; path: string }
  /** A need no test validates and that names no validation method. */
  | { kind: "need-not-validated"; id: string; path: string }
  /** A risk above acceptable that no requirement reduces. */
  | {
      kind: "risk-not-reduced";
      id: string;
      path: string;
      level: Exclude<RiskLevel, "acceptable">;
    }
  /** A requirement that reduces risks, which no test verifies. */
  | {
      kind: "control-not-verified";
      id: string;
      path: string;
      risks: string[];
    }
  /** A link to an id no item has, or to the wrong kind of item. */
  | {
      kind: "dangling-link";
      id: string;
      path: string;
      line: number;
      message: string;
    }
  /** An id the code names that no item has. */
  | {
      kind: "unknown-id-in-code";
      id: string;
      path: string;
      line: number;
      meant?: string;
    }
  /** An id a commit trailer names that no item has. */
  | {
      kind: "unknown-id-in-commit";
      id: string;
      sha: string;
      subject: string;
      meant?: string;
    }
  /** A commit that changed annotated code without a trailer. */
  | { kind: "commit-without-trailer"; sha: string; subject: string };

export type GapKind = Gap["kind"];

export type Trace = {
  rows: TraceRow[];
  links: Link[];
  gaps: Gap[];
  /** Commits that cite items in their trailers, as read. */
  commits: { sha: string; subject: string; cites: Cite[] }[];
  counts: {
    requirements: number;
    tested: number;
    needs: number;
    validated: number;
    risks: number;
  };
};

export type TraceInput = {
  tree: Tree;
  prefixes: Prefixes;
  /** Annotations and test names found in the code (`fileReferences`). */
  references?: CodeReference[];
  /** Commits to read trailers from, newest first. */
  commits?: Commit[];
};

/** The trace of a `qms/` folder and its code, with every gap in it. */
export function trace({
  tree,
  prefixes,
  references = [],
  commits = [],
}: TraceInput): Trace {
  const { items } = tree;
  const links = linksOf(items);
  const known = new Set(items.map((item) => item.data.id));
  const to = (type: string, from: string) =>
    links.filter((l) => l.type === type && l.from === from).map((l) => l.to);
  const from = (type: string, target: string) =>
    links.filter((l) => l.type === type && l.to === target).map((l) => l.from);

  const requirements = byId(
    items.filter((item) => item.kind === "requirement"),
  );
  const rows: TraceRow[] = requirements.map((item) => {
    const id = item.data.id;
    const verification =
      "verification" in item.data ? item.data.verification : undefined;
    return {
      id,
      title: item.data.title,
      path: item.path,
      satisfies: to("satisfies", id),
      mitigates: to("mitigates", id),
      derivesFrom: to("derives_from", id),
      decomposedInto: from("derives_from", id),
      verifiedBy: from("verifies", id),
      ...(verification && { verification }),
      implementedAt: references.filter(
        (ref) => ref.id === id && ref.relation === "implements",
      ),
      testedAt: references.filter(
        (ref) => ref.id === id && ref.relation === "verifies",
      ),
    };
  });

  const untested: Gap[] = rows
    .filter(
      (row) =>
        row.verifiedBy.length === 0 &&
        row.decomposedInto.length === 0 &&
        !row.verification,
    )
    .map((row) => ({ kind: "untested", id: row.id, path: row.path }));

  const needs = byId(items.filter((item) => item.kind === "need"));
  const validated = needs.filter(
    (need) =>
      from("validates", need.data.id).length > 0 ||
      ("validation" in need.data && need.data.validation),
  );
  const notValidated: Gap[] = needs
    .filter((need) => !validated.includes(need))
    .map((need) => ({
      kind: "need-not-validated",
      id: need.data.id,
      path: need.path,
    }));

  const policy = riskPolicyOf(tree.config.data);
  const risks = byId(items.filter((item) => item.kind === "risk"));
  const notReduced: Gap[] = risks.flatMap((risk): Gap[] => {
    const level = initialLevel(risk.data as Record<string, unknown>, policy);
    if (!level || level === "acceptable") return [];
    if (from("mitigates", risk.data.id).length > 0) return [];
    return [
      { kind: "risk-not-reduced", id: risk.data.id, path: risk.path, level },
    ];
  });

  const controlNotVerified: Gap[] = rows
    .filter((row) => row.mitigates.length > 0 && row.verifiedBy.length === 0)
    .map((row) => ({
      kind: "control-not-verified",
      id: row.id,
      path: row.path,
      risks: row.mitigates,
    }));

  const dangling: Gap[] = tree.problems
    .filter(isLinkProblem)
    .map((problem) => ({
      kind: "dangling-link",
      id: idOfPath(problem.path),
      path: problem.path,
      line: problem.line,
      message: problem.message,
    }));

  const knownIds = [...known];
  const unknownInCode: Gap[] = references
    .filter((ref) => !known.has(ref.id))
    .map((ref) => {
      const meant = closestId(ref.id, knownIds);
      return {
        kind: "unknown-id-in-code",
        id: ref.id,
        path: ref.path,
        line: ref.line,
        ...(meant && { meant }),
      };
    });

  const cited = commits.flatMap((commit) => {
    const cites = trailersOf(commit.message, prefixes);
    return cites.length > 0
      ? [{ sha: commit.sha, subject: commit.subject, cites }]
      : [];
  });
  const unknownInCommits: Gap[] = cited.flatMap(({ sha, subject, cites }) =>
    [...new Set(cites.map((cite) => cite.id))]
      .filter((id) => !known.has(id))
      .map((id) => {
        const meant = closestId(id, knownIds);
        return {
          kind: "unknown-id-in-commit" as const,
          id,
          sha,
          subject,
          ...(meant && { meant }),
        };
      }),
  );

  const annotated = new Set(references.map((ref) => ref.path));
  const withoutTrailer: Gap[] = commits
    .filter(
      (commit) =>
        commit.parents.length <= 1 &&
        trailersOf(commit.message, prefixes).length === 0 &&
        commit.files.some((path) => annotated.has(path)),
    )
    .map((commit) => ({
      kind: "commit-without-trailer",
      sha: commit.sha,
      subject: commit.subject,
    }));

  return {
    rows,
    links,
    gaps: [
      ...untested,
      ...notValidated,
      ...notReduced,
      ...controlNotVerified,
      ...dangling,
      ...unknownInCode,
      ...unknownInCommits,
      ...withoutTrailer,
    ],
    commits: cited,
    counts: {
      requirements: rows.length,
      tested: rows.length - untested.length,
      needs: needs.length,
      validated: validated.length,
      risks: risks.length,
    },
  };
}

function isLinkProblem(problem: Problem): boolean {
  return (
    problem.code === "unknown-reference" || problem.code === "forbidden-link"
  );
}

function idOfPath(path: string): string {
  return path.split("/").at(-1)!.replace(/\.md$/, "");
}

/** Items in id order, REQ-2 before REQ-10. */
function byId<T extends Item>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    a.data.id.localeCompare(b.data.id, "en", { numeric: true }),
  );
}
