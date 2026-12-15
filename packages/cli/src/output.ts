import type { Cite, Gap, GapKind, Problem } from "@traca/qms";

export type Format = "text" | "github" | "json";

/** A finding with the file to point at, paths relative to the working folder. */
export type Finding = {
  level: "error" | "warning";
  title: string;
  message: string;
  file?: string;
  line?: number;
};

/** One annotation GitHub shows on the pull request's files. */
export function githubCommand(finding: Finding): string {
  const props = [
    finding.file && `file=${escapeProperty(finding.file)}`,
    finding.line && `line=${finding.line}`,
    `title=${escapeProperty(finding.title)}`,
  ].filter(Boolean);
  return `::${finding.level} ${props.join(",")}::${escapeData(finding.message)}`;
}

function escapeData(text: string): string {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function escapeProperty(text: string): string {
  return escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

/** `requirements/REQ-042.md:7  message`, one finding a line. */
export function textLine(finding: Finding): string {
  const where = finding.file
    ? `${finding.file}${finding.line ? `:${finding.line}` : ""}`
    : finding.title;
  return `${where}  ${finding.level}: ${finding.title}\n  ${finding.message.replace(/\n/g, "\n  ")}`;
}

/** Turns paths relative to qms/ or to the code root into paths from the working folder. */
export type Paths = {
  qms: (path: string) => string;
  code: (path: string) => string;
};

export function problemFinding(problem: Problem, paths: Paths): Finding {
  return {
    level: "error",
    title: `qms/ format: ${problem.code}`,
    message: problem.message,
    file: paths.qms(problem.path),
    line: problem.line,
  };
}

/** What each kind of gap is called, in a sentence. */
export const GAP_TITLE: Record<GapKind, string> = {
  untested: "Requirement with no test",
  "need-not-validated": "Need not validated",
  "risk-not-reduced": "Risk not reduced",
  "control-not-verified": "Risk control not verified",
  "dangling-link": "Link to nothing",
  "unknown-id-in-code": "Unknown id in the code",
  "unknown-id-in-commit": "Unknown id in a commit",
  "commit-without-trailer": "Commit without a trailer",
};

export function gapMessage(gap: Gap): string {
  const meant =
    "meant" in gap && gap.meant ? ` Did you mean ${gap.meant}?` : "";
  switch (gap.kind) {
    case "untested":
      return `No test verifies ${gap.id}. Add a test with "verifies: [${gap.id}]", or write "verification: inspection" or "analysis" if no test can.`;
    case "need-not-validated":
      return `No test validates ${gap.id}, and it names no validation method.`;
    case "risk-not-reduced":
      return `${gap.id} is ${gap.level === "alarp" ? "in the ALARP band" : "unacceptable"} and no requirement mitigates it.`;
    case "control-not-verified":
      return `${gap.id} reduces ${gap.risks.join(", ")}, but no test verifies it.`;
    case "dangling-link":
      return gap.message;
    case "unknown-id-in-code":
      return `The code names ${gap.id}, but no record has this id.${meant}`;
    case "unknown-id-in-commit":
      return `${gap.sha.slice(0, 7)} "${gap.subject}" cites ${gap.id}, but no record has this id.${meant}${fixOf(gap)}`;
    case "commit-without-trailer":
      return `${gap.sha.slice(0, 7)} "${gap.subject}" changes annotated code but has no "Implements:" or "Verifies:" trailer.${likelyOf(gap.likely)}${fixOf(gap)}`;
  }
}

/** What the code a commit changed names: a suggestion, never a link. */
function likelyOf(likely: Cite[]): string {
  const ids = [...new Set(likely.map((cite) => cite.id))];
  if (ids.length === 0) return "";
  if (ids.length === 1) return ` The code it changed names ${ids[0]}.`;
  return ` The code it changed names ${ids.join(", ")}.`;
}

function fixOf(gap: { fix?: string }): string {
  return gap.fix ? ` Trace it with: ${gap.fix}` : "";
}

export function gapFinding(gap: Gap, failing: boolean, paths: Paths): Finding {
  const at =
    "path" in gap
      ? {
          file:
            gap.kind === "unknown-id-in-code"
              ? paths.code(gap.path)
              : paths.qms(gap.path),
          ...("line" in gap && { line: gap.line }),
        }
      : {};
  return {
    level: failing ? "error" : "warning",
    title: GAP_TITLE[gap.kind],
    message: gapMessage(gap),
    ...at,
  };
}
