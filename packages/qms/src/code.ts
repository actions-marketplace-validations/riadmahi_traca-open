import type { Prefixes } from "./kinds.ts";
import { findReferences } from "./references.ts";

/** How the code and the commit messages name items. */

/** One line of a file, its path from the root of the repository. */
export type CodeLine = { path: string; line: number; text: string };

export type Cite = { id: string; relation: "implements" | "verifies" };

/** Where the code names an item: an annotation or a test name. */
export type CodeReference = CodeLine &
  Cite & { syntax: "annotation" | "test-name" };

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

const TEST_FILE =
  /(^|\/)(tests?|__tests__|specs?)\/[^/]+\.\w+$|[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs|swift)$/i;

/** Whether a file is a test: what it names, it verifies. */
export const isTestFile = (path: string) => TEST_FILE.test(path);

const DOCUMENT = /\.(md|markdown|mdx|txt|rst|adoc)$/i;

/**
 * Whether a file is code or a test, where an id is a reference: not a
 * record of the `qms/` folder, not documentation (a README quoting
 * `@req REQ-042` as an example is no annotation).
 */
export function isCodeFile(path: string, qmsFolder: string): boolean {
  if (qmsFolder && path.startsWith(`${qmsFolder}/`)) return false;
  if (path.split("/").some((folder) => SKIPPED_FOLDERS.has(folder)))
    return false;
  return !DOCUMENT.test(path);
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
  const lines = text
    .split("\n")
    .map((line, index) => ({ path, line: index + 1, text: line }));
  return codeReferences(lines, prefixes);
}

/** The items a commit message cites in its trailers (`Implements: REQ-042`). */
export function trailersOf(message: string, prefixes: Prefixes): Cite[] {
  const cites = findReferences(message, { prefixes }).flatMap((ref) =>
    ref.syntax === "trailer" && ref.relation !== "mentions"
      ? [{ id: ref.id, relation: ref.relation }]
      : [],
  );
  const seen = new Map(
    cites.map((cite) => [`${cite.relation} ${cite.id}`, cite]),
  );
  return [...seen.values()];
}
