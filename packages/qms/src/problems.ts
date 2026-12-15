import type * as z from "zod";
import type { YamlPath } from "./yaml-text.ts";

export type ProblemCode =
  | "missing-front-matter"
  | "invalid-yaml"
  | "invalid-field"
  | "unknown-field"
  | "unknown-kind"
  | "misplaced-file"
  | "unknown-prefix"
  | "duplicate-id"
  | "unknown-reference"
  | "forbidden-link"
  | "step-not-verified";

/** Something to fix in a file, said in plain words, with the line to look at. */
export type Problem = {
  code: ProblemCode;
  path: string;
  line: number;
  message: string;
};

export type Parsed<T> =
  { ok: true; value: T } | { ok: false; problems: Problem[] };

export function yamlProblem(path: string, line: number, code: string): Problem {
  const message =
    code === "DUPLICATE_KEY"
      ? "This field is written twice. Keep only one of them."
      : 'Traca cannot read this line. Check the indentation, and that each field reads "name: value" and each list [A, B] is closed.';
  return { code: "invalid-yaml", path, line, message };
}

/**
 * Turns a schema issue into problems. An unknown field gets its own message,
 * written by `unknownField`, because only the caller knows which fields fit.
 */
export function schemaProblems(
  path: string,
  issue: z.core.$ZodIssue,
  lineOf: (path: YamlPath) => number,
  unknownField: (parent: YamlPath, key: string) => string,
): Problem[] {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => ({
      code: "unknown-field",
      path,
      line: lineOf([...issue.path, key]),
      message: unknownField(issue.path, key),
    }));
  }
  return [
    {
      code: "invalid-field",
      path,
      line: lineOf(issue.path),
      message: issue.message,
    },
  ];
}
