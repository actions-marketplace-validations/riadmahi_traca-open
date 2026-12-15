import { CONFIG_PATH, parseConfig, prefixesOf, type Config } from "./config.ts";
import { itemLine, parseItem, type Item } from "./item.ts";
import {
  FOLDER,
  formatId,
  kindOfId,
  kindOfPath,
  LABEL,
  LINK_RULES,
  prefixOfId,
  type Kind,
  type LevelPlace,
  type LinkType,
  type Prefixes,
} from "./kinds.ts";
import { writtenLinks } from "./links.ts";
import type { Problem } from "./problems.ts";
import { unlistedStepRequirements } from "./test-steps.ts";

/** A file of the `qms/` folder; `path` is relative to it, e.g. `risks/RISK-007.md`. */
export type RepositoryFile = { path: string; text: string };

export type Tree = { config: Config; items: Item[]; problems: Problem[] };

/** Folders Traca does not read as items: free-form documents and its own records. */
const NOT_ITEMS = ["documents", ".traca"];

export function validateTree(files: RepositoryFile[]): Tree {
  const { config, problems } = readConfig(
    files.find((candidate) => candidate.path === CONFIG_PATH)?.text,
  );
  const prefixes = prefixesOf(config.data);

  const items: Item[] = [];
  const unreadable: Problem[] = [];
  for (const file of files) {
    const read = readFile(file, prefixes);
    if (read.item) items.push(read.item);
    else unreadable.push(...read.problems.slice(0, 1));
    problems.push(...read.problems);
  }
  problems.push(...treeProblems(items.map(factsOf), prefixes, unreadable));
  return { config, items, problems };
}

/** `traca.yml`, when there is one, and what is wrong in it. */
export function readConfig(text: string | undefined): {
  config: Config;
  problems: Problem[];
} {
  if (text === undefined) return { config: { data: {} }, problems: [] };
  const parsed = parseConfig(text);
  if (parsed.ok) return { config: parsed.value, problems: [] };
  return { config: { data: {}, source: text }, problems: parsed.problems };
}

/**
 * One file read on its own: the item it holds, if any, and the problems the
 * file shows by itself. What depends on the other files is `treeProblems`.
 */
export function readFile(
  file: RepositoryFile,
  prefixes: Prefixes,
): { item?: Item; problems: Problem[] } {
  if (!isItemCandidate(file.path)) return { problems: [] };
  const parsed = parseItem(file.path, file.text, prefixes);
  if (parsed.ok)
    return {
      item: parsed.value,
      problems: [
        ...placementProblems(parsed.value, prefixes),
        ...stepProblems(parsed.value, prefixes),
      ],
    };
  // A Markdown file outside the item folders is a free note unless it carries an item id.
  if (kindOfPath(file.path) || carriesItemId(file, prefixes))
    return { problems: parsed.problems };
  return { problems: [] };
}

/** What the checks across files need of one item, kept once per file. */
export type ItemFacts = {
  path: string;
  id: string;
  kind: Kind;
  /** The line of its `id:`. */
  idLine: number;
  /** The links it writes, each with its line. */
  links: { type: LinkType; to: string; line: number }[];
};

export function factsOf(item: Item): ItemFacts {
  return {
    path: item.path,
    id: item.data.id,
    kind: item.kind,
    idLine: itemLine(item, ["id"]),
    links: writtenLinks(item).map(({ type, to, index }) => ({
      type,
      to,
      line: itemLine(item, ["links", type, index]),
    })),
  };
}

/** Problems only the whole folder shows: an id used twice, a link to nothing. */
export function treeProblems(
  items: ItemFacts[],
  prefixes: Prefixes,
  /** The first problem of each file Traca could not read as an item. */
  unreadable: Problem[] = [],
): Problem[] {
  return [...duplicateIds(items, prefixes), ...linkProblems(items, unreadable)];
}

/** The id a file is named after: `risks/RISK-004.md` is RISK-004. */
function idOfPath(path: string): string {
  return path.split("/").at(-1)!.replace(/\.md$/, "");
}

/** A Markdown file Traca may read as an item: not a document, not its own records. */
export function isItemCandidate(path: string): boolean {
  return path.endsWith(".md") && !NOT_ITEMS.includes(path.split("/")[0]);
}

/** An item id in the file name or on an `id:` line, even when the front matter is broken. */
function carriesItemId(file: RepositoryFile, prefixes: Prefixes): boolean {
  const name = file.path.split("/").at(-1)!.replace(/\.md$/, "");
  const idLine = /^id:\s*["']?([^\s"'#]+)/m.exec(file.text)?.[1];
  return Boolean(kindOfId(name, prefixes) ?? kindOfId(idLine, prefixes));
}

/** A step that names a requirement the test's `verifies:` leaves out. */
function stepProblems(item: Item, prefixes: Prefixes): Problem[] {
  if (item.kind !== "test") return [];
  const { steps = [], links } = item.data as {
    steps?: { action: string; expected?: string }[];
    links?: { verifies?: string[] };
  };
  return unlistedStepRequirements(steps, links?.verifies ?? [], prefixes).map(
    ({ step, requirement }) => ({
      code: "step-not-verified",
      path: item.path,
      line: itemLine(item, ["steps", step - 1]),
      message: `Step ${step} checks ${requirement}, but ${item.data.id} does not list it in "verifies". Add ${requirement} to links: verifies, or take it out of the step.`,
    }),
  );
}

function placementProblems(item: Item, prefixes: Prefixes): Problem[] {
  if (item.kind === "requirement" && prefixes.levels)
    return levelPlacementProblems(item, prefixes.levels);
  const { id } = item.data;
  const at = (message: string, code: Problem["code"] = "misplaced-file") => ({
    code,
    path: item.path,
    line: itemLine(item, ["id"]),
    message,
  });
  const folder = FOLDER[item.kind];
  const label = LABEL[item.kind];

  if (kindOfId(id, prefixes) !== item.kind) {
    return [
      at(
        `${id} sits in ${folder}/, but ${label.many} have ids starting with ${prefixes[item.kind]}. Rename it ${prefixes[item.kind]}-…, or set another prefix for ${label.many} in traca.yml.`,
        "unknown-prefix",
      ),
    ];
  }
  if (item.path.split("/")[0] !== folder) {
    return [
      at(
        `${id} is a ${label.one}, but it sits outside ${folder}/. Move it to ${folder}/${id}.md so everyone finds it.`,
      ),
    ];
  }
  if (!item.path.endsWith(`/${id}.md`)) {
    return [
      at(
        `This file holds ${id} but is named ${item.path.split("/").at(-1)}. Rename it ${id}.md so everyone finds it by its id.`,
      ),
    ];
  }
  return [];
}

/** With levels declared, a requirement sits in the folder of its level. */
function levelPlacementProblems(
  item: Item,
  levels: readonly LevelPlace[],
): Problem[] {
  const { id } = item.data;
  const at = (message: string, code: Problem["code"] = "misplaced-file") => ({
    code,
    path: item.path,
    line: itemLine(item, ["id"]),
    message,
  });
  const level = levels.find((found) => found.prefix === prefixOfId(id));
  if (!level)
    return [
      at(
        `${id} sits in requirements/, but each level of requirements has its own prefix: ${levels.map((found) => found.prefix).join(", ")}. Rename it with the prefix of its level, or add its level to traca.yml.`,
        "unknown-prefix",
      ),
    ];
  if (!item.path.startsWith(`${level.folder}/`))
    return [
      at(
        `${id} belongs to ${level.name}, kept in ${level.folder}/. Move it to ${level.folder}/${id}.md so everyone finds it.`,
      ),
    ];
  if (!item.path.endsWith(`/${id}.md`))
    return [
      at(
        `This file holds ${id} but is named ${item.path.split("/").at(-1)}. Rename it ${id}.md so everyone finds it by its id.`,
      ),
    ];
  return [];
}

function duplicateIds(items: ItemFacts[], prefixes: Prefixes): Problem[] {
  const byId = Map.groupBy(items, (item) => item.id);
  return [...byId].flatMap(([id, same]) => {
    if (same.length < 2) return [];
    const kind = same[0].kind;
    const prefix = prefixOfId(id) || prefixes[kind];
    const next = formatId(prefix, nextNumber(items, prefix));
    const paths = same.map((item) => item.path).join(", ");
    return same.map((item) => ({
      code: "duplicate-id" as const,
      path: item.path,
      line: item.idLine,
      message: `${id} is used by ${same.length} files (${paths}). Each ${LABEL[kind].one} needs its own id: give one of them the next free id, ${next}.`,
    }));
  });
}

function nextNumber(items: ItemFacts[], prefix: string): number {
  const numbers = items
    .map((item) => item.id)
    .filter((id) => id.startsWith(`${prefix}-`))
    .map((id) => Number(id.slice(prefix.length + 1)));
  return Math.max(0, ...numbers) + 1;
}

function linkProblems(items: ItemFacts[], unreadable: Problem[]): Problem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const broken = new Map(unreadable.map((p) => [idOfPath(p.path), p]));
  return items.flatMap((item) =>
    item.links.flatMap(({ type, to, line }) => {
      const rule = LINK_RULES[type];
      const problem = (code: Problem["code"], message: string) => ({
        code,
        path: item.path,
        line,
        message,
      });
      const target = byId.get(to);
      const unread = broken.get(to);
      if (!target && unread)
        return [
          problem(
            "unknown-reference",
            `${item.id} ${type} ${to}. ${to} exists but cannot be read (see ${unread.path}:${unread.line}).`,
          ),
        ];
      if (!target) {
        return [
          problem(
            "unknown-reference",
            `${item.id} ${type} ${to}, but there is no ${LABEL[rule.to].one} ${to}. Check the id, or create ${FOLDER[rule.to]}/${to}.md.`,
          ),
        ];
      }
      if (target.kind !== rule.to) {
        return [
          problem(
            "forbidden-link",
            `${item.id} ${type} ${to}, but ${to} is a ${LABEL[target.kind].one}: ${LABEL[rule.from].many} can only ${rule.verb} ${LABEL[rule.to].many}. Link ${item.id} to a ${LABEL[rule.to].one} instead.`,
          ),
        ];
      }
      return [];
    }),
  );
}
