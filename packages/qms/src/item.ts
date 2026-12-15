import * as z from "zod";
import {
  DEFAULT_PREFIXES,
  FOLDER,
  isLinkType,
  KINDS,
  kindOfId,
  kindOfPath,
  LABEL,
  LINK_RULES,
  type Kind,
  type Prefixes,
} from "./kinds.ts";
import {
  schemaProblems,
  yamlProblem,
  type Parsed,
  type Problem,
} from "./problems.ts";
import { FRONT_MATTER_SCHEMA, type FrontMatter } from "./schemas.ts";
import { isRecord, readYaml, writeYaml, type YamlPath } from "./yaml-text.ts";

/** The text of a file as it was read, kept so it can be written back unchanged. */
export type ItemSource = { open: string; frontMatter: string; close: string };

type ItemOf<K extends Kind> = {
  kind: K;
  /** Relative to the `qms/` folder, e.g. `requirements/REQ-042.md`. */
  path: string;
  data: FrontMatter[K];
  /** The Markdown after the front matter, exactly as written. */
  body: string;
  source?: ItemSource;
};

export type Item = { [K in Kind]: ItemOf<K> }[Kind];

const OPEN = /^---[ \t]*\r?\n/;
const CLOSE = /^---[ \t]*(?:\r?\n|$)/m;

function splitFrontMatter(text: string) {
  const open = OPEN.exec(text);
  if (!open) return undefined;
  const rest = text.slice(open[0].length);
  const close = CLOSE.exec(rest);
  if (!close) return undefined;
  return {
    source: {
      open: open[0],
      frontMatter: rest.slice(0, close.index),
      close: close[0],
    },
    body: rest.slice(close.index + close[0].length),
  };
}

/** The fields of a file's front matter, when it has one that reads as fields. */
export function readFrontMatter(
  text: string,
): Record<string, unknown> | undefined {
  const parts = splitFrontMatter(text);
  if (!parts) return undefined;
  const yaml = readYaml(parts.source.frontMatter);
  return yaml.errors.length === 0 && isRecord(yaml.data)
    ? yaml.data
    : undefined;
}

/** Front matter starts on the second line of the file, after the opening `---`. */
const FRONT_MATTER_LINE = 1;

export function parseItem(
  path: string,
  text: string,
  prefixes: Prefixes = DEFAULT_PREFIXES,
): Parsed<Item> {
  const parts = splitFrontMatter(text);
  if (!parts) {
    return failure({
      code: "missing-front-matter",
      path,
      line: 1,
      message:
        'Traca cannot find the id and title of this file. Start it with a block between two "---" lines, with "id:" and "title:" inside.',
    });
  }

  const yaml = readYaml(parts.source.frontMatter);
  const lineOf = (at: YamlPath) => yaml.lineOf(at) + FRONT_MATTER_LINE;
  if (yaml.errors.length > 0) {
    return {
      ok: false,
      problems: yaml.errors.map((error) =>
        yamlProblem(path, error.line + FRONT_MATTER_LINE, error.code),
      ),
    };
  }

  const data = yaml.data ?? {};
  if (!isRecord(data)) {
    return failure({
      code: "invalid-field",
      path,
      line: FRONT_MATTER_LINE + 1,
      message:
        'The block between the two "---" lines must hold fields, one "name: value" per line, starting with "id:" and "title:".',
    });
  }
  const kind = kindOfId(data.id, prefixes) ?? kindOfPath(path);
  if (!kind) {
    return failure({
      code: "unknown-kind",
      path,
      line: lineOf(["id"]),
      message: `Traca cannot tell what this file is. Put it in ${KINDS.map((k) => `${FOLDER[k]}/`).join(", ")}, with an id that starts with ${KINDS.map((k) => prefixes[k]).join(", ")}.`,
    });
  }

  const result = FRONT_MATTER_SCHEMA[kind].safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      problems: result.error.issues.flatMap((issue) =>
        schemaProblems(path, issue, lineOf, (parent, key) =>
          unknownFieldMessage(kind, parent, key),
        ),
      ),
    };
  }

  return {
    ok: true,
    value: {
      kind,
      path,
      data: result.data,
      body: parts.body,
      source: parts.source,
    } as Item,
  };
}

export function serializeItem(item: Item): string {
  const { open, close } = item.source ?? { open: "---\n", close: "---\n" };
  const yaml = writeYaml(item.source?.frontMatter, item.data);
  const body =
    item.source || item.body.startsWith("\n") ? item.body : `\n${item.body}`;
  return `${open}${yaml}${close}${body}`;
}

/** 1-based line, in the whole file, of a front matter field of the item. */
export function itemLine(item: Item, path: YamlPath): number {
  if (!item.source) return 1;
  return readYaml(item.source.frontMatter).lineOf(path) + FRONT_MATTER_LINE;
}

function unknownFieldMessage(
  kind: Kind,
  parent: YamlPath,
  key: string,
): string {
  if (isLinkType(key)) {
    const rule = LINK_RULES[key];
    if (rule.from === kind && parent.length === 0) {
      return `Write "${key}" under "links:", like:\nlinks:\n  ${key}: [${DEFAULT_PREFIXES[rule.to]}-001]`;
    }
    if (rule.from !== kind) {
      return `A ${LABEL[kind].one} does not ${rule.verb} anything: ${LABEL[rule.from].many} ${rule.verb} ${LABEL[rule.to].many}. Remove "${key}" here and list this link in the ${LABEL[rule.from].one} instead.`;
    }
  }
  const fields = fieldsAt(FRONT_MATTER_SCHEMA[kind], parent);
  const where = parent.length ? `under "${parent.join(".")}"` : "here";
  return `Traca does not know the field "${key}". Check its spelling. The fields allowed ${where} are: ${fields.join(", ")}.`;
}

function fieldsAt(schema: z.ZodType, path: YamlPath): string[] {
  let current: unknown = schema;
  for (const key of path) {
    if (current instanceof z.ZodOptional) current = current.unwrap();
    current =
      current instanceof z.ZodObject ? current.shape[String(key)] : undefined;
  }
  if (current instanceof z.ZodOptional) current = current.unwrap();
  return current instanceof z.ZodObject ? Object.keys(current.shape) : [];
}

function failure(problem: Problem): Parsed<never> {
  return { ok: false, problems: [problem] };
}
