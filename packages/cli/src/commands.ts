import { relative, sep } from "node:path";
import {
  allPrefixes,
  FORMAT_VERSION,
  fileReferences,
  needsDiff,
  prefixesOf,
  trace,
  validateTree,
  type Gap,
  type GapKind,
  type Trace,
  type Tree,
} from "@traca/qms";
import {
  GAP_TITLE,
  gapFinding,
  githubCommand,
  problemFinding,
  textLine,
  type Finding,
  type Format,
  type Paths,
} from "./output.ts";
import { renderReport, type ReportFormat } from "./report.ts";
import {
  readChanges,
  readCode,
  readCommits,
  readQms,
  type Place,
} from "./repository.ts";
import { UsageError } from "./usage.ts";

/** What a command prints, and the exit code it ends with. */
export type Outcome = { output: string; exitCode: number };

export const GAP_KINDS = Object.keys(GAP_TITLE) as GapKind[];

/** Broken by mistake rather than not done yet: these fail `trace` by default. */
export const DEFAULT_FAIL_ON: GapKind[] = [
  "dangling-link",
  "unknown-id-in-code",
  "unknown-id-in-commit",
];

export function parseFailOn(value: string | undefined): Set<GapKind> {
  if (value === undefined) return new Set(DEFAULT_FAIL_ON);
  if (value === "none") return new Set();
  if (value === "all") return new Set(GAP_KINDS);
  const kinds = value
    .split(",")
    .map((kind) => kind.trim())
    .filter(Boolean);
  const unknown = kinds.filter((kind) => !GAP_KINDS.includes(kind as GapKind));
  if (unknown.length > 0)
    throw new UsageError(
      `Unknown gap kind ${unknown.join(", ")}. The kinds are: ${GAP_KINDS.join(", ")}, or all, or none.`,
    );
  return new Set(kinds as GapKind[]);
}

function pathsFrom(place: Place, cwd: string): Paths {
  const from = (folder: string) => (path: string) =>
    relative(cwd, `${folder}/${path}`).split(sep).join("/");
  return { qms: from(place.qms), code: from(place.root) };
}

async function readTree(place: Place): Promise<Tree> {
  return validateTree(await readQms(place.qms));
}

/** `traca check`: the files against the format. */
export async function check(
  place: Place,
  { format, cwd }: { format: Format; cwd: string },
): Promise<Outcome> {
  const tree = await readTree(place);
  const paths = pathsFrom(place, cwd);
  const findings = tree.problems.map((problem) =>
    problemFinding(problem, paths),
  );
  const exitCode = findings.length > 0 ? 1 : 0;
  if (format === "json")
    return {
      output: JSON.stringify(
        {
          format: FORMAT_VERSION,
          items: tree.items.length,
          problems: tree.problems.map((problem) => ({
            ...problem,
            path: paths.qms(problem.path),
          })),
        },
        null,
        2,
      ),
      exitCode,
    };
  const summary =
    findings.length === 0
      ? `${tree.items.length} items read, no problems (qms/ format ${FORMAT_VERSION}).`
      : `${tree.items.length} items read, ${findings.length} ${findings.length === 1 ? "problem" : "problems"} to fix.`;
  return { output: render(findings, format, summary), exitCode };
}

export type TraceOptions = {
  format: Format;
  cwd: string;
  commits?: string;
  failOn: Set<GapKind>;
  code: boolean;
};

export async function buildTrace(
  place: Place,
  { commits, code }: { commits?: string; code: boolean },
): Promise<{ tree: Tree; trace: Trace }> {
  const tree = await readTree(place);
  const prefixes = prefixesOf(tree.config.data);
  const references = code
    ? (await readCode(place)).flatMap((file) =>
        fileReferences(file.path, file.text, prefixes),
      )
    : [];
  const history = commits ? await readCommits(place.root, commits) : [];
  const qmsFolder = relative(place.root, place.qms).split(sep).join("/");
  const known = new Set(tree.items.map((item) => item.data.id));
  const explained = history
    .filter((commit) => needsDiff(commit, { known, prefixes, qmsFolder }))
    .slice(0, DIFFS)
    .map((commit) => commit.sha);
  const { diffs, linesAt } = code
    ? await readChanges(
        place,
        explained,
        `(${allPrefixes(prefixes).join("|")})[-_][0-9]+`,
      )
    : {};
  return {
    tree,
    trace: trace({
      tree,
      prefixes,
      references,
      commits: history,
      diffs,
      linesAt,
      qmsFolder,
    }),
  };
}

/** How many commits' changes are read, newest first, to explain them. */
const DIFFS = 40;

/** `traca trace`: the trace and its gaps. */
export async function traceCommand(
  place: Place,
  options: TraceOptions,
): Promise<Outcome> {
  const { tree, trace: result } = await buildTrace(place, options);
  const paths = pathsFrom(place, options.cwd);
  // A broken link is a format problem too, so it fails whatever --fail-on says.
  const fails = (gap: Gap) =>
    options.failOn.has(gap.kind) || gap.kind === "dangling-link";
  const failing = result.gaps.filter(fails);
  const exitCode = failing.length > 0 || tree.problems.length > 0 ? 1 : 0;
  if (options.format === "json") {
    // `code` repeats the rows' references and the commits, in full.
    const shown: Partial<Trace> = { ...result };
    delete shown.code;
    return {
      output: JSON.stringify(
        { format: FORMAT_VERSION, ...shown, problems: tree.problems },
        null,
        2,
      ),
      exitCode,
    };
  }

  // A broken link is both a format problem and a gap: show it once, as the gap.
  const ownProblems = tree.problems.filter(
    (problem) =>
      problem.code !== "unknown-reference" && problem.code !== "forbidden-link",
  );
  const findings = [
    ...ownProblems.map((problem) => problemFinding(problem, paths)),
    ...result.gaps.map((gap) => gapFinding(gap, fails(gap), paths)),
  ];
  const { counts } = result;
  const summary = [
    `Requirements verified: ${counts.verified} of ${counts.requirements}.`,
    `Needs validated: ${counts.validated} of ${counts.needs}.`,
    `Risks: ${counts.risks}.`,
    ownProblems.length > 0
      ? `Format problems: ${ownProblems.length} (run traca check).`
      : "",
    `Gaps: ${result.gaps.length}${failing.length ? `, ${failing.length} failing` : ""}.`,
  ]
    .filter(Boolean)
    .join("\n");
  if (options.format === "github")
    return { output: render(findings, "github", summary), exitCode };
  return {
    output: [matrixText(result), render(findings, "text", summary)].join(
      "\n\n",
    ),
    exitCode,
  };
}

/** `traca report`: the matrix as a document. */
export async function reportCommand(
  place: Place,
  { format, code }: { format: ReportFormat; code: boolean },
): Promise<Outcome> {
  const { tree, trace: result } = await buildTrace(place, { code });
  return {
    output: renderReport(result, { project: tree.config.data.project, format }),
    exitCode: 0,
  };
}

function matrixText(result: Trace): string {
  if (result.rows.length === 0) return "No requirements.";
  return result.rows
    .map((row) => {
      const verified = [
        ...row.verifiedBy,
        ...(row.decomposedInto.length
          ? [`through ${row.decomposedInto.join(", ")}`]
          : []),
        ...(row.verification ? [`by ${row.verification}`] : []),
      ];
      const mark = verified.length ? "✓" : "✗";
      const extra = [
        row.mitigates.length && `mitigates ${row.mitigates.join(", ")}`,
        row.implementedAt.length && `${row.implementedAt.length} in code`,
        row.testedAt.length && `${row.testedAt.length} in tests`,
      ].filter(Boolean);
      return `${mark} ${row.id} ${row.title}\n    verified by: ${verified.join(", ") || "nothing"}${extra.length ? ` · ${extra.join(" · ")}` : ""}`;
    })
    .join("\n");
}

function render(findings: Finding[], format: Format, summary: string): string {
  if (format === "github")
    return [...findings.map(githubCommand), summary].join("\n");
  return [...findings.map(textLine), summary].join("\n\n");
}
