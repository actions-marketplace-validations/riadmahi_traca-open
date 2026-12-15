import type {
  Cite,
  CodeLine,
  CodeReference,
  CommitText,
  DiffLine,
} from "./code.ts";
import { followUpCommand, traceCode, type CodeTrace } from "./code-trace.ts";
import { riskPolicyOf } from "./config.ts";
import { untestedIds } from "./coverage.ts";
import type { Item } from "./item.ts";
import type { Prefixes } from "./kinds.ts";
import { linksOf, type Link } from "./links.ts";
import type { Problem } from "./problems.ts";
import { initialLevel, type RiskLevel } from "./risk.ts";
import { VERIFICATION_METHODS } from "./schemas.ts";
import type { Tree } from "./validate-tree.ts";

/**
 * A commit as `git log` gives it, with the files it changed. Author, email
 * and date are optional here: the date tells a follow-up commit from the
 * one it traces.
 */
export type Commit = Omit<CommitText, "author" | "email" | "date"> &
  Partial<Pick<CommitText, "author" | "email" | "date">>;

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
  /** `verification:`, when it is shown without a test. */
  verification?: string;
  /** `@req` annotations in the code. */
  implementedAt: CodeReference[];
  /** Annotations and test names in the tests. */
  testedAt: CodeReference[];
};

export type Gap =
  /**
   * A requirement no test verifies, not decomposed, and verified by no
   * other method (`verification: inspection` or `analysis`).
   */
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
  /** An id a commit trailer names that no item has, not traced again since. */
  | {
      kind: "unknown-id-in-commit";
      id: string;
      sha: string;
      subject: string;
      meant?: string;
      /** A follow-up commit that settles it, ready to run. */
      fix?: string;
    }
  /**
   * A commit that changed traced code in behaviour without a trailer, and
   * that no follow-up commit traced since.
   */
  | {
      kind: "commit-without-trailer";
      sha: string;
      subject: string;
      /** What its changes make obvious: a suggestion, never a link. */
      likely: Cite[];
      /** A follow-up commit that settles it, when one item is clearly right. */
      fix?: string;
    };

export type GapKind = Gap["kind"];

export type Trace = {
  rows: TraceRow[];
  links: Link[];
  gaps: Gap[];
  /** Commits that cite items in their trailers, as read. */
  commits: { sha: string; subject: string; cites: Cite[] }[];
  /** Commits without a trailer that a follow-up commit traced since. */
  tracedLater: { sha: string; subject: string; tracedBy: string }[];
  /** Everything read of the code and the commits. */
  code: CodeTrace;
  counts: {
    requirements: number;
    /** Requirements verified by a test, or through those derived from them. */
    tested: number;
    /** Requirements verified, a test or no test: no `untested` gap. */
    verified: number;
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
  /**
   * What some commits added and removed (`parseChanges`), by SHA: a commit
   * that only changed comments then needs no trailer, and the ids its
   * changes name are what it likely did (`needsDiff` says which to read).
   */
  diffs?: Map<string, DiffLine[]>;
  /** The lines that named an item right after some of those commits, by SHA. */
  linesAt?: Map<string, CodeLine[]>;
  /** The `qms/` folder from the root of the repository, where commits' paths start. */
  qmsFolder?: string;
};

/** The trace of a `qms/` folder and its code, with every gap in it. */
export function trace({
  tree,
  prefixes,
  references = [],
  commits = [],
  diffs,
  linesAt,
  qmsFolder = "qms",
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

  const notTested = new Set(
    untestedIds(
      rows.map((row) => row.id),
      links,
    ),
  );
  const untested: Gap[] = rows
    .filter((row) => notTested.has(row.id) && !verifiedOtherwise(row))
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

  const code = traceCode({
    lines: linesOfReferences(references),
    commits: commits.map((commit) => ({
      author: "",
      email: "",
      date: "",
      ...commit,
    })),
    diffs,
    linesAt,
    known,
    prefixes,
    qmsFolder,
  });

  const unknownInCode: Gap[] = code.unknown.flatMap((found): Gap[] =>
    "line" in found.where
      ? [
          {
            kind: "unknown-id-in-code",
            id: found.id,
            path: found.where.line.path,
            line: found.where.line.line,
            ...(found.meant && { meant: found.meant }),
          },
        ]
      : [],
  );

  // A follow-up commit that names the commit traces it again: settled.
  const unknownInCommits: Gap[] = code.unknown.flatMap((found): Gap[] => {
    if (!("commit" in found.where) || found.correctedBy) return [];
    const { sha, subject } = found.where.commit;
    const fix =
      found.meant &&
      followUpCommand({ sha }, [{ id: found.meant, relation: "implements" }]);
    return [
      {
        kind: "unknown-id-in-commit",
        id: found.id,
        sha,
        subject,
        ...(found.meant && { meant: found.meant }),
        ...(fix && { fix }),
      },
    ];
  });

  const withoutTrailer: Gap[] = code.untraced.map((commit) => {
    const fix = followUpCommand(commit, commit.likely);
    return {
      kind: "commit-without-trailer",
      sha: commit.sha,
      subject: commit.subject,
      likely: commit.likely,
      ...(fix && { fix }),
    };
  });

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
    commits: code.commits.map(({ sha, subject, cites }) => ({
      sha,
      subject,
      cites,
    })),
    tracedLater: code.tracedLater.map(({ sha, subject, tracedBy }) => ({
      sha,
      subject,
      tracedBy,
    })),
    code,
    counts: {
      requirements: rows.length,
      tested: rows.length - notTested.size,
      verified: rows.length - untested.length,
      needs: needs.length,
      validated: validated.length,
      risks: risks.length,
    },
  };
}

/** `verification: inspection` or `analysis`: verified, with no test. */
function verifiedOtherwise(row: TraceRow): boolean {
  return (VERIFICATION_METHODS as readonly string[]).includes(
    row.verification ?? "",
  );
}

/** The lines references were read from, each once. */
function linesOfReferences(references: CodeReference[]): CodeLine[] {
  const lines = new Map(
    references.map(({ path, line, text }) => [
      `${path}:${line}`,
      { path, line, text },
    ]),
  );
  return [...lines.values()];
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
