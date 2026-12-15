import { DEFAULT_PREFIXES, KINDS, type Kind, type Prefixes } from "./kinds.ts";

/** What the text says about the item it names. */
export type Relation = "implements" | "verifies" | "mentions";

/** How the reference was written, so a message can quote it back. */
export type Syntax = "trailer" | "annotation" | "test-name" | "text";

export type Reference = {
  id: string;
  kind: Kind;
  relation: Relation;
  syntax: Syntax;
  /** 1-based line of the text the reference is on. */
  line: number;
};

/**
 * Where the text comes from. It decides which syntaxes count:
 * - `message`: a commit message or pull request body, in Markdown. Trailers
 *   (`Implements: REQ-042`) count, fenced code blocks are skipped.
 * - `code`: a source file. `@req` / `@risk` annotations implement the item.
 * - `test`: a test file. Annotations and test names verify the item.
 */
export type Source = "message" | "code" | "test";

export type ReferenceOptions = { source?: Source; prefixes?: Prefixes };

const TRAILERS: Record<string, Relation> = {
  implements: "implements",
  verifies: "verifies",
};

const ANNOTATION_KIND: Record<string, Kind> = {
  req: "requirement",
  risk: "risk",
};

const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+|\bwww\.\S+/gi;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const TEST_TITLE =
  /\b(?:it|test|describe)(?:\.\w+)*\s*\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g;

/**
 * The item references in a text coming from Git: a commit message, a pull
 * request body, a source or a test file. Ids are recognized only with the
 * project's prefixes and only as whole tokens: `REQ-0420x`, `xREQ-042`, a URL
 * or a file path are not references. A false link is worse than a missing one.
 */
export function findReferences(
  text: string,
  { source = "message", prefixes = DEFAULT_PREFIXES }: ReferenceOptions = {},
): Reference[] {
  const patterns = patternsFor(prefixes);
  const kindOf = (id: string): Kind => {
    const prefix = id.slice(0, id.lastIndexOf("-"));
    return (
      KINDS.find((kind) => prefixes[kind] === prefix) ??
      // A level of requirements: SYS-001 is a requirement too.
      "requirement"
    );
  };

  const lines = text.split("\n");
  const skipped = source === "message" ? fencedLines(lines) : new Set<number>();

  return lines.flatMap((raw, index) => {
    if (skipped.has(index)) return [];
    const line = raw.replace(URL, (url) => " ".repeat(url.length));
    const at = (id: string, relation: Relation, syntax: Syntax): Reference => ({
      id,
      kind: kindOf(id),
      relation,
      syntax,
      line: index + 1,
    });
    const idsIn = (part: string) =>
      [...part.matchAll(patterns.id)].map((match) => match[0]);

    if (source === "message") {
      const trailer = patterns.trailer.exec(line);
      const relation = trailer && TRAILERS[trailer[1].toLowerCase()];
      if (trailer && relation) {
        return idsIn(trailer[2]).map((id) => at(id, relation, "trailer"));
      }
    }

    const found: { ref: Reference; start: number }[] = [];
    const taken: [number, number][] = [];
    const take = (match: RegExpMatchArray, refs: Reference[]) => {
      if (refs.length === 0) return;
      found.push(...refs.map((ref) => ({ ref, start: match.index! })));
      taken.push([match.index!, match.index! + match[0].length]);
    };

    if (source !== "message") {
      const relation = source === "test" ? "verifies" : "implements";
      for (const match of line.matchAll(patterns.annotation)) {
        const kind = ANNOTATION_KIND[match[1]];
        const ids = idsIn(match[2]).filter((id) => kindOf(id) === kind);
        take(
          match,
          ids.map((id) => at(id, relation, "annotation")),
        );
      }
    }

    if (source === "test") {
      for (const match of line.matchAll(patterns.testFunction)) {
        take(match, [at(`${match[1]}-${match[2]}`, "verifies", "test-name")]);
      }
      for (const match of line.matchAll(TEST_TITLE)) {
        const ids = idsIn(match[2]);
        take(
          match,
          ids.map((id) => at(id, "verifies", "test-name")),
        );
      }
    }

    for (const match of line.matchAll(patterns.id)) {
      const start = match.index;
      if (taken.some(([from, to]) => start >= from && start < to)) continue;
      found.push({ ref: at(match[0], "mentions", "text"), start });
    }
    return found.sort((a, b) => a.start - b.start).map(({ ref }) => ref);
  });
}

/** Every id prefix of the project, the requirement levels' included. */
export function allPrefixes(prefixes: Prefixes): string[] {
  return [
    ...new Set([
      ...KINDS.map((kind) => prefixes[kind]),
      ...(prefixes.levels ?? []).map((level) => level.prefix),
    ]),
  ];
}

function patternsFor(prefixes: Prefixes) {
  // Prefixes are capital letters and digits (traca.yml validates them).
  const prefix = `(?:${allPrefixes(prefixes).join("|")})`;
  // Glued to a word, a path, an address or a version, it is not an id.
  const id = `(?<![\\w@/-])${prefix}-\\d+(?![\\w@/-]|\\.\\w)`;
  return {
    id: new RegExp(id, "g"),
    trailer: /^\s*([A-Za-z-]+)\s*:(.*)$/,
    annotation: new RegExp(
      `(?<![\\w@])@(req|risk)[ \\t]+(${id}(?:[ \\t]*,[ \\t]*${id})*)`,
      "g",
    ),
    testFunction: new RegExp(
      `(?<!\\w)test_(${prefix})_(\\d+)(?![\\dA-Za-z])`,
      "g",
    ),
  };
}

/** Indexes of the lines inside fenced code blocks, fences included. */
function fencedLines(lines: string[]): Set<number> {
  const skipped = new Set<number>();
  let open: string | undefined;
  lines.forEach((line, index) => {
    const fence = FENCE.exec(line)?.[1];
    if (open === undefined) {
      if (fence) {
        open = fence;
        skipped.add(index);
      }
      return;
    }
    skipped.add(index);
    if (fence && fence[0] === open[0] && fence.length >= open.length) {
      open = undefined;
    }
  });
  return skipped;
}

/**
 * The id an unknown one most likely means: same prefix and number
 * (`REQ-0012` for `REQ-012`), or one character away. None when unsure.
 */
export function closestId(id: string, ids: string[]): string | undefined {
  const [prefix, number] = splitId(id);
  const sameNumber = ids.find((other) => {
    const [p, n] = splitId(other);
    return p === prefix && n === number;
  });
  if (sameNumber) return sameNumber;
  const near = ids.filter((other) => distance(other, id) === 1);
  return near.length === 1 ? near[0] : undefined;
}

function splitId(id: string): [string, number] {
  const dash = id.lastIndexOf("-");
  return [id.slice(0, dash), Number(id.slice(dash + 1))];
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[b.length];
}
