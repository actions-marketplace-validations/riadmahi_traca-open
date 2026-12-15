import type { Prefixes } from "./kinds.ts";
import { findReferences } from "./references.ts";

/** How the code and the commit messages name items: the parts `traceCode` reads. */

/** One line of a file, its path from the root of the repository. */
export type CodeLine = { path: string; line: number; text: string };

/**
 * A line a commit added or removed: an added line is numbered in the file
 * after the commit, a removed one in the file before. A `hunk` line has no
 * text: it marks where a block of changes starts in the file after the
 * commit, and `from` where it starts before (after line `from` when the
 * block only adds).
 */
export type DiffLine = CodeLine & {
  added: boolean;
  hunk?: true;
  from?: number;
};

/** A commit as Git keeps it, with its message and the files it changed. */
export type CommitText = {
  sha: string;
  parents: string[];
  author: string;
  email: string;
  /** ISO 8601, as `git log --format=%aI` gives it. */
  date: string;
  subject: string;
  message: string;
  files: string[];
};

export type Cite = { id: string; relation: "implements" | "verifies" };

/** Where the code names an item: an annotation or a test name. */
export type CodeReference = CodeLine &
  Cite & { syntax: "annotation" | "test-name" };

export type CommitRef = Pick<
  CommitText,
  "sha" | "author" | "email" | "date" | "subject"
>;

/** Folders that hold no code of the project: dependencies, build output. */
export const SKIPPED_FOLDERS = new Set([
  "node_modules",
  ".git",
  "vendor",
  "dist",
  "build",
  "out",
  ".next",
  "coverage",
  "target",
  ".venv",
  "venv",
  "__pycache__",
]);

/** Whether a path goes through a folder of dependencies or build output. */
export function isSkipped(path: string): boolean {
  return path.split("/").some((folder) => SKIPPED_FOLDERS.has(folder));
}

const TEST_FILE =
  /(^|\/)(tests?|__tests__|specs?)\/[^/]+\.\w+$|[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs|swift)$/i;

/** Whether a file is a test: what it names, it verifies. */
export const isTestFile = (path: string) => TEST_FILE.test(path);

const DOCUMENT = /\.(md|markdown|mdx|txt|rst|adoc)$/i;

/**
 * Whether a file is code or a test, where an id is a reference: not a
 * record of the `qms/` folder, not documentation (a README quoting
 * `@req REQ-042` as an example is no annotation). Dependencies and build
 * output are left out by whoever lists the files (`isSkipped`).
 */
export function isCodeFile(path: string, qmsFolder: string): boolean {
  return !isRecord(path, qmsFolder) && !DOCUMENT.test(path);
}

/** Whether a path is a file of the `qms/` folder. */
export function isRecord(path: string, qmsFolder: string): boolean {
  return !!qmsFolder && path.startsWith(`${qmsFolder}/`);
}

/** The annotations and test names in some lines of code. */
export function codeReferences(
  lines: CodeLine[],
  prefixes: Prefixes,
): CodeReference[] {
  const found = lines.flatMap((line) =>
    findReferences(line.text, {
      source: isTestFile(line.path) ? "test" : "code",
      prefixes,
    }).flatMap((ref): CodeReference[] =>
      ref.relation === "mentions" || ref.syntax === "text"
        ? []
        : [
            {
              ...line,
              id: ref.id,
              relation: ref.relation,
              syntax: ref.syntax as CodeReference["syntax"],
            },
          ],
    ),
  );
  // `it("@req REQ-042 …")` is an annotation and a test name: one reference.
  const key = (ref: CodeReference) =>
    `${ref.path}:${ref.line} ${ref.relation} ${ref.id}`;
  const seen = new Set<string>();
  return found.filter((ref) => !seen.has(key(ref)) && !!seen.add(key(ref)));
}

/** The references in a whole file, read line by line. */
export function fileReferences(
  path: string,
  text: string,
  prefixes: Prefixes,
): CodeReference[] {
  return codeReferences(linesOf(path, text), prefixes);
}

/** A file as numbered lines. */
export function linesOf(path: string, text: string): CodeLine[] {
  return text
    .split("\n")
    .map((line, index) => ({ path, line: index + 1, text: line }));
}

/** The items a commit message cites in its trailers (`Implements: REQ-042`). */
export function trailersOf(message: string, prefixes: Prefixes): Cite[] {
  return uniqueCites(
    findReferences(message, { prefixes }).flatMap((ref) =>
      ref.syntax === "trailer" && ref.relation !== "mentions"
        ? [{ id: ref.id, relation: ref.relation }]
        : [],
    ),
  );
}

/**
 * Whether what a commit changed is needed to explain it: a commit without
 * a trailer that changed code, or one whose trailer cites an unknown id.
 */
export function needsDiff(
  commit: CommitText,
  {
    known,
    prefixes,
    qmsFolder,
  }: { known: Set<string>; prefixes: Prefixes; qmsFolder: string },
): boolean {
  if (commit.parents.length > 1) return false;
  const cites = trailersOf(commit.message, prefixes);
  if (cites.length > 0) return cites.some((cite) => !known.has(cite.id));
  return commit.files.some((path) => isCodeFile(path, qmsFolder));
}

/** Requirements and risks: what a trailer says a commit implements or verifies. */
export function isTraceable(id: string, prefixes: Prefixes): boolean {
  const prefix = id.slice(0, id.lastIndexOf("-"));
  return (
    prefix === prefixes.requirement ||
    prefix === prefixes.risk ||
    (prefixes.levels ?? []).some((level) => level.prefix === prefix)
  );
}

export function only(ids: string[]): string | undefined {
  const distinct = unique(ids);
  return distinct.length === 1 ? distinct[0] : undefined;
}

export function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}

export function uniqueCites(cites: Cite[]): Cite[] {
  const seen = new Map(
    cites.map((cite) => [`${cite.relation} ${cite.id}`, cite]),
  );
  return [...seen.values()].map(({ id, relation }) => ({ id, relation }));
}

export function commitRefOf({
  sha,
  author,
  email,
  date,
  subject,
}: CommitRef): CommitRef {
  return { sha, author, email, date, subject };
}

/** The one requirement the files' code implements, when there is only one. */
export function onlyRequirementOf(
  references: CodeReference[],
  paths: string[],
  prefixes: Prefixes,
): Cite[] {
  const id = only(
    references
      .filter(
        (reference) =>
          reference.relation === "implements" &&
          paths.includes(reference.path) &&
          isTraceable(reference.id, prefixes),
      )
      .map((reference) => reference.id),
  );
  return id ? [{ id, relation: "implements" }] : [];
}

/**
 * The lines a `git show -U0` adds and removes that match `wanted`, and the
 * start of each block of changes.
 */
export function parseChanges(output: string, wanted: RegExp): DiffLine[] {
  const lines: DiffLine[] = [];
  let path = "";
  let removedAt = 0;
  let addedAt = 0;
  for (const line of output.split("\n")) {
    // A deleted file is `+++ /dev/null`: its lines keep the old path.
    if (line.startsWith("--- ") || line.startsWith("+++ ")) {
      const named = line.slice(4);
      if (named !== "/dev/null") path = named.replace(/^[ab]\//, "");
      continue;
    }
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      removedAt = Number(hunk[1]);
      addedAt = Number(hunk[2]);
      lines.push({
        path,
        line: addedAt,
        from: removedAt,
        text: "",
        added: true,
        hunk: true,
      });
      continue;
    }
    const added = line.startsWith("+");
    if (!added && !line.startsWith("-")) continue;
    const text = line.slice(1);
    if (wanted.test(text))
      lines.push({ path, line: added ? addedAt : removedAt, text, added });
    if (added) addedAt++;
    else removedAt++;
  }
  return lines;
}
