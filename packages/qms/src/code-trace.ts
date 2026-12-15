import { codeChanges, onlyComments } from "./code-controls.ts";
import {
  codeReferences,
  isCodeFile,
  isTestFile,
  isTraceable,
  commitRefOf,
  onlyRequirementOf,
  only,
  trailersOf,
  unique,
  uniqueCites,
  type Cite,
  type CodeLine,
  type CodeReference,
  type CommitRef,
  type CommitText,
  type DiffLine,
} from "./code.ts";
import { closestId } from "./references.ts";
import type { Prefixes } from "./kinds.ts";

/**
 * The code side of the trace: what the code, the tests and the commit
 * messages say about the items, read from Git. `@req`
 * annotations and test names show where an item lives in the code; commit
 * trailers (`Implements:`, `Verifies:`) say which commit did it. A commit
 * that changes traced code without a trailer, or an id that does not exist,
 * breaks the trace silently: both are found here.
 */

/** A commit whose trailers cite items. */
export type TracedCommit = CommitRef & {
  cites: Cite[];
  /** Earlier commits a follow-up names: it records their links. */
  traces: string[];
  /** It changes no file: it only records links. */
  empty: boolean;
};

/** A commit that changed traced code without a trailer. */
export type UntracedCommit = CommitRef & {
  /** What its changes make obvious: a suggestion, never a link. */
  likely: Cite[];
};

/**
 * A commit that changed traced code without a trailer, linked afterwards by
 * a follow-up commit: settled, yet the missing trailer stays on record.
 */
export type TracedLaterCommit = CommitRef & {
  /** The follow-up commit that traced it. */
  tracedBy: string;
  /** What the follow-up says it did. */
  cites: Cite[];
};

/**
 * A commit that changed the software, outside the records: every one is in
 * the journal, linked or not.
 */
export type CodeChange = CommitRef & {
  /**
   * The requirements whose code it changed in behaviour, under an `@req`
   * the code had before it (`changedControls`): what a risk review follows.
   * Undefined when it touched annotated code no diff was read of.
   */
  requirements?: string[];
};

/** An id cited in a trailer, an annotation or a test name that no item has. */
export type UnknownId = {
  id: string;
  /** The id was reserved for a change still in review: it exists, not here yet. */
  proposed: boolean;
  /** The item it most likely means. */
  meant?: string;
  where: { commit: CommitRef } | { line: CodeLine };
  /** A later commit that names this one and traces it again. */
  correctedBy?: string;
  /**
   * When this id was reserved, after the commit cited it by mistake: once
   * the reserved item is merged, the old citation would read as a link.
   */
  collides?: Date;
};

export type CodeTrace = {
  references: CodeReference[];
  /** Newest first. */
  commits: TracedCommit[];
  untraced: UntracedCommit[];
  tracedLater: TracedLaterCommit[];
  unknown: UnknownId[];
  /** Newest first. */
  changes: CodeChange[];
};

export type CodeInput = {
  /** The lines that may name an item, at the commit read (`isCodeFile`). */
  lines: CodeLine[];
  /** Recent commits, newest first, and older ones with a trailer. */
  commits: CommitText[];
  /** What some commits added and removed (`needsDiff`), by SHA. */
  diffs?: Map<string, DiffLine[]>;
  /** The lines that named an item right after those commits, by SHA. */
  linesAt?: Map<string, CodeLine[]>;
  /** The code files some commits changed, as they stood before, by SHA. */
  before?: Map<string, Map<string, string>>;
  /** The ids of the items at the commit read. */
  known: Set<string>;
  /** Ids reserved for changes not merged yet: a tool that hands out ids knows them. */
  proposed?: Set<string>;
  /** When each of them was reserved. */
  reservedAt?: Map<string, Date>;
  prefixes: Prefixes;
  /** The folder of the records, from the root of the repository. */
  qmsFolder: string;
};

/** What the code and the commits say about the items. */
export function traceCode(input: CodeInput): CodeTrace {
  const { known, prefixes, qmsFolder } = input;
  const proposed = input.proposed ?? new Set<string>();
  const references = codeReferences(input.lines, prefixes);
  const tracedPaths = new Set(references.map((ref) => ref.path));
  const knownIds = [...known];
  const traced = input.commits.flatMap((commit): TracedCommit[] => {
    const cites = trailersOf(commit.message, prefixes);
    if (cites.length === 0) return [];
    const empty = commit.files.length === 0;
    // Only a follow-up that changes nothing traces the commits it names: a
    // commit that changes code and mentions an older one in passing does not.
    const traces = empty
      ? input.commits
          .filter((other) => other.sha !== commit.sha && names(commit, other))
          .map((other) => other.sha)
      : [];
    return [{ ...commitRefOf(commit), cites, traces, empty }];
  });
  const tracedBy = new Map<string, string>();
  for (const commit of traced)
    for (const sha of commit.traces)
      if (!tracedBy.has(sha)) tracedBy.set(sha, commit.sha);

  const isUseful = (cite: Cite) =>
    known.has(cite.id) && isTraceable(cite.id, prefixes);

  // What a commit's diff newly cites: on lines it added, not on lines it removed.
  const newlyCited = (sha: string): Cite[] => {
    const diff = input.diffs?.get(sha) ?? [];
    const before = new Set(
      codeReferences(
        diff.filter((line) => !line.added),
        prefixes,
      ).map((cite) => `${cite.relation} ${cite.id}`),
    );
    return uniqueCites(
      codeReferences(
        diff.filter((line) => line.added),
        prefixes,
      ).filter(
        (cite) => isUseful(cite) && !before.has(`${cite.relation} ${cite.id}`),
      ),
    );
  };

  // The ids named right above each block of code a commit changed: the
  // function it touched. Not in tests: a new test under an old one is not it.
  const around = (sha: string): Cite[] => {
    const named = codeReferences(input.linesAt?.get(sha) ?? [], prefixes);
    return uniqueCites(
      (input.diffs?.get(sha) ?? [])
        .filter((line) => line.hunk && !isTestFile(line.path))
        .flatMap((hunk) => {
          const above = named.filter(
            (ref) => ref.path === hunk.path && ref.line <= hunk.line,
          );
          const nearest = Math.max(...above.map((ref) => ref.line));
          return above.filter((ref) => ref.line === nearest && isUseful(ref));
        }),
    );
  };

  // Commits that changed traced code with no trailer, whether a follow-up
  // traced them since or not.
  const noTrailer = input.commits.filter((commit) => {
    if (commit.parents.length > 1) return false;
    if (trailersOf(commit.message, prefixes).length > 0) return false;
    const code = commit.files.filter((path) => isCodeFile(path, qmsFolder));
    // A change to comments alone changes no behaviour: no trailer is due.
    const diff = input.diffs?.get(commit.sha);
    if (diff && onlyComments(diff.filter((line) => code.includes(line.path))))
      return false;
    return (
      code.some((path) => tracedPaths.has(path)) ||
      newlyCited(commit.sha).length > 0
    );
  });
  const citesOf = new Map(traced.map((commit) => [commit.sha, commit.cites]));
  const tracedLater = noTrailer.flatMap((commit): TracedLaterCommit[] => {
    const by = tracedBy.get(commit.sha);
    return by
      ? [{ ...commitRefOf(commit), tracedBy: by, cites: citesOf.get(by)! }]
      : [];
  });

  const untraced = noTrailer.flatMap((commit): UntracedCommit[] => {
    if (tracedBy.has(commit.sha)) return [];
    const code = commit.files.filter((path) => isCodeFile(path, qmsFolder));
    const guesses = [
      newlyCited(commit.sha),
      around(commit.sha),
      onlyRequirementOf(references, code, prefixes),
    ];
    return [
      {
        ...commitRefOf(commit),
        likely: guesses.find((cites) => cites.length > 0) ?? [],
      },
    ];
  });

  const unknown: UnknownId[] = [
    ...traced.flatMap((commit) =>
      unique(
        commit.cites.map((cite) => cite.id).filter((id) => !known.has(id)),
      ).map((id): UnknownId => {
        const other = (cites: Cite[]) =>
          only(
            cites
              .filter((cite) => !commit.cites.some((c) => c.id === cite.id))
              .map((cite) => cite.id),
          );
        const meant =
          other(newlyCited(commit.sha)) ??
          other(around(commit.sha)) ??
          closestId(id, knownIds);
        const correctedBy = tracedBy.get(commit.sha);
        const reserved = input.reservedAt?.get(id);
        const collides =
          proposed.has(id) && reserved && new Date(commit.date) < reserved
            ? reserved
            : undefined;
        return {
          id,
          proposed: proposed.has(id),
          ...(meant && { meant }),
          where: { commit: commitRefOf(commit) },
          ...(correctedBy && { correctedBy }),
          ...(collides && { collides }),
        };
      }),
    ),
    ...references
      .filter((reference) => !known.has(reference.id))
      .map((reference): UnknownId => {
        const meant = closestId(reference.id, knownIds);
        return {
          id: reference.id,
          proposed: proposed.has(reference.id),
          ...(meant && { meant }),
          where: {
            line: {
              path: reference.path,
              line: reference.line,
              text: reference.text,
            },
          },
        };
      }),
  ];

  const changes = codeChanges(input, references, isUseful);

  return {
    references,
    commits: traced,
    untraced,
    tracedLater,
    unknown,
    changes,
  };
}

/**
 * Every id the code and the history cite, whether an item has it or not:
 * an id to hand out must not be one of them, or an old typo becomes a link.
 */
export function citedIds(trace: CodeTrace): string[] {
  return unique([
    ...trace.references.map((reference) => reference.id),
    ...trace.commits.flatMap((commit) => commit.cites.map((cite) => cite.id)),
    ...trace.unknown.map((found) => found.id),
  ]);
}

/** Whether `later`'s message names `earlier` by its SHA (7 characters or more). */
function names(later: CommitText, earlier: CommitText): boolean {
  if (new Date(later.date) < new Date(earlier.date)) return false;
  const short = earlier.sha.slice(0, 7);
  return new RegExp(`(?<![0-9a-f])${short}[0-9a-f]*(?![0-9a-z])`, "i").test(
    later.message,
  );
}

/**
 * The Git command of a follow-up commit that traces one: history is kept,
 * never rewritten. Its message names the commit, so the trace ties them.
 * Only when one item is clearly right: a blank id helps no one, and a guess
 * among several, pasted as is, makes a false link.
 */
export function followUpCommand(
  commit: Pick<CommitRef, "sha">,
  cites: Cite[],
): string | undefined {
  if (new Set(cites.map((cite) => cite.id)).size !== 1) return undefined;
  const id = cites[0].id;
  const trailers = (["implements", "verifies"] as const)
    .filter((relation) => cites.some((cite) => cite.relation === relation))
    .map((relation) =>
      relation === "implements" ? `Implements: ${id}` : `Verifies: ${id}`,
    );
  const short = commit.sha.slice(0, 7);
  return `git commit --allow-empty -m "chore: trace ${short}" -m "${trailers.join("\n")}"`;
}
