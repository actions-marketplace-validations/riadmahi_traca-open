import {
  Document,
  isMap,
  isNode,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
} from "yaml";

export type YamlPath = readonly PropertyKey[];

export type ParsedYaml = {
  data: unknown;
  /** 1-based line of the value at `path`, or of its closest parent that exists. */
  lineOf: (path: YamlPath) => number;
  errors: { line: number; code: string }[];
};

export function readYaml(text: string): ParsedYaml {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  const lineAt = (offset: number) => Math.max(1, lines.linePos(offset).line);
  return {
    data: doc.errors.length === 0 ? doc.toJS() : undefined,
    lineOf: (path) => lineAt(offsetOf(doc, path)),
    errors: doc.errors.map((error) => ({
      line: lineAt(error.pos[0]),
      code: error.code,
    })),
  };
}

function offsetOf(doc: Document, path: YamlPath): number {
  let node: unknown = doc.contents;
  let offset = isNode(node) ? (node.range?.[0] ?? 0) : 0;
  for (const key of path) {
    if (isMap(node)) {
      const pair = node.items.find(
        (item) => isScalar(item.key) && item.key.value === key,
      );
      if (!pair || !isScalar(pair.key)) break;
      offset = pair.key.range?.[0] ?? offset;
      node = pair.value;
    } else if (isSeq(node) && typeof key === "number" && node.items[key]) {
      node = node.items[key];
      offset = isNode(node) ? (node.range?.[0] ?? offset) : offset;
    } else {
      break;
    }
  }
  return offset;
}

const STRINGIFY = { flowCollectionPadding: false } as const;

/**
 * Writes `data` as YAML. When `source` already holds the same data it is
 * returned untouched, so an unchanged file round-trips byte for byte; when
 * the data changed, only the changed values are rewritten and the comments,
 * key order and list styles of the rest are kept.
 */
export function writeYaml(source: string | undefined, data: object): string {
  if (source === undefined) return new Document(data).toString(STRINGIFY);
  const doc = parseDocument(source);
  if (deepEqual(doc.toJS() ?? {}, data)) return source;
  update(doc, [], data);
  return doc.toString(STRINGIFY);
}

function update(doc: Document, path: YamlPath, value: unknown): void {
  if (value === undefined) {
    doc.deleteIn(path);
    return;
  }
  const node: unknown = path.length ? doc.getIn(path, true) : doc.contents;
  if (deepEqual(isNode(node) ? node.toJSON() : node, value)) return;

  if (isMap(node) && isRecord(value)) {
    for (const pair of [...node.items]) {
      const key = isScalar(pair.key) ? pair.key.value : pair.key;
      if (value[String(key)] === undefined) node.delete(key);
    }
    for (const [key, child] of Object.entries(value)) {
      update(doc, [...path, key], child);
    }
    return;
  }
  if (isScalar(node) && !isRecord(value) && !Array.isArray(value)) {
    node.value = value;
    return;
  }
  const created = doc.createNode(value);
  if (isSeq(node) && isSeq(created)) created.flow = node.flow;
  if (path.length) doc.setIn(path, created);
  else doc.contents = created;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = (record: Record<string, unknown>) =>
      Object.keys(record).filter((key) => record[key] !== undefined);
    const keysA = keys(a);
    return (
      keysA.length === keys(b).length &&
      keysA.every((key) => deepEqual(a[key], b[key]))
    );
  }
  return false;
}
