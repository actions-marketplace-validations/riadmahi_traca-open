import {
  codeReferences,
  commitRefOf,
  isTestFile,
  isRecord,
  unique,
  type Cite,
  type CodeReference,
  type DiffLine,
} from "./code.ts";
import type { CodeChange, CodeInput } from "./code-trace.ts";
import type { Prefixes } from "./kinds.ts";

/**
 * Which requirements' code a commit changed in behaviour, judged from its
 * diff against the files as they stood before it. A line counts only under
 * an `@req` the file already had: the commit that first writes or first
 * annotates a control does not change it. Comments, blank
 * lines and whitespace change nothing, nor do tests.
 */
export function changedControls(
  diff: DiffLine[],
  /** The text of each changed file before the commit; absent for a new file. */
  before: Map<string, string>,
  prefixes: Prefixes,
): string[] {
  const ids: string[] = [];
  for (const [path, lines] of Map.groupBy(diff, (line) => line.path)) {
    const text = before.get(path);
    if (text === undefined || isTestFile(path)) continue;
    const scopes = scopesOf(text.split("\n"), path, prefixes);
    for (const hunk of hunksOf(lines)) {
      if (!changesBehaviour(path, hunk.removed, hunk.added)) continue;
      // An insertion after line N sits between N and N + 1.
      const positions =
        hunk.removed.length > 0
          ? hunk.removed.map((line) => line.line)
          : [hunk.from + 0.5];
      for (const scope of scopes)
        if (positions.some((at) => at > scope.start && at <= scope.last))
          ids.push(...scope.ids);
    }
  }
  return unique(ids).sort();
}

/** Whether a commit's diff only touched comments, blank lines or spacing. */
export function onlyComments(diff: DiffLine[]): boolean {
  return [...Map.groupBy(diff, (line) => line.path)].every(([path, lines]) =>
    hunksOf(lines).every(
      (hunk) =>
        // A block whose lines were not read tells nothing.
        hunk.removed.length + hunk.added.length > 0 &&
        !changesBehaviour(path, hunk.removed, hunk.added),
    ),
  );
}

/**
 * Every commit that changed the software, outside the records, with
 * the requirements whose code it changed. Undefined when it touched
 * annotated code whose diff was not read: never guessed.
 */
export function codeChanges(
  input: CodeInput,
  references: CodeReference[],
  isUseful: (cite: Cite) => boolean,
): CodeChange[] {
  const { prefixes, qmsFolder } = input;
  const annotated = new Set(
    references
      .filter((ref) => ref.relation === "implements")
      .map((ref) => ref.path),
  );
  return input.commits.flatMap((commit): CodeChange[] => {
    if (commit.parents.length > 1) return [];
    if (!commit.files.some((path) => !isRecord(path, qmsFolder))) return [];
    const diff = input.diffs?.get(commit.sha);
    const before = input.before?.get(commit.sha);
    const touchesControls = commit.files.some(
      (path) => annotated.has(path) && !isTestFile(path),
    );
    const requirements =
      diff && before
        ? changedControls(diff, before, prefixes).filter(
            (id) =>
              isUseful({ id, relation: "implements" }) &&
              !id.startsWith(`${prefixes.risk}-`),
          )
        : touchesControls
          ? undefined
          : [];
    return [{ ...commitRefOf(commit), ...(requirements && { requirements }) }];
  });
}

type Scope = { start: number; last: number; ids: string[] };

/**
 * Where each annotation applies: from its line through the declaration
 * under it, until a line indented no deeper than the annotation starts
 * something else. A closing bracket still belongs to the declaration.
 */
function scopesOf(lines: string[], path: string, prefixes: Prefixes): Scope[] {
  const annotations = Map.groupBy(
    codeReferences(
      lines.map((text, index) => ({ path, line: index + 1, text })),
      prefixes,
    ).filter((ref) => ref.relation === "implements"),
    (ref) => ref.line,
  );
  return [...annotations].map(([start, refs]) => {
    const depth = indent(lines[start - 1]);
    let last = start;
    let inDeclaration = false;
    for (let index = start; index < lines.length; index++) {
      const line = lines[index];
      if (line.trim() === "" || isComment(line, path)) continue;
      if (inDeclaration && indent(line) <= depth && !/^\s*[)\]}]/.test(line))
        break;
      inDeclaration = true;
      last = index + 1;
    }
    return { start, last, ids: unique(refs.map((ref) => ref.id)) };
  });
}

type Hunk = { from: number; removed: DiffLine[]; added: DiffLine[] };

function hunksOf(lines: DiffLine[]): Hunk[] {
  const hunks: Hunk[] = [];
  for (const line of lines) {
    if (line.hunk)
      hunks.push({ from: line.from ?? line.line, removed: [], added: [] });
    else {
      if (hunks.length === 0)
        hunks.push({ from: line.line, removed: [], added: [] });
      hunks.at(-1)![line.added ? "added" : "removed"].push(line);
    }
  }
  return hunks;
}

/**
 * Whether a block of changes does more than edit comments or spacing: the
 * code it removed and the code it added differ once those are set aside.
 */
export function changesBehaviour(
  path: string,
  removed: Pick<DiffLine, "text">[],
  added: Pick<DiffLine, "text">[],
): boolean {
  const code = (lines: Pick<DiffLine, "text">[]) =>
    lines
      .map((line) => withoutComment(line.text, path))
      .join("")
      .replace(/\s+/g, "");
  return code(removed) !== code(added);
}

const HASH_COMMENTS =
  /\.(py|rb|sh|bash|zsh|ya?ml|toml|r|pl|ps1|cmake)$|(^|\/)(Makefile|Dockerfile)$/i;

function isComment(line: string, path: string): boolean {
  return withoutComment(line, path).trim() === "";
}

/** The code of a line, its comment taken away. Strings are not parsed: close enough. */
function withoutComment(text: string, path: string): string {
  const trimmed = text.trim();
  if (/^(\/\/|\/\*|\*)/.test(trimmed)) return "";
  const hash = HASH_COMMENTS.test(path);
  if (hash && trimmed.startsWith("#")) return "";
  return text
    .replace(/\/\*.*?\*\//g, "")
    .replace(/(^|[\s;{}),])\/\/.*$/, "$1")
    .replace(hash ? /(^|\s)#.*$/ : /$^/, "$1");
}

function indent(line: string): number {
  return /^\s*/.exec(line)![0].length;
}
