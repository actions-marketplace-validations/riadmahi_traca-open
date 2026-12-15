import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  check,
  parseFailOn,
  reportCommand,
  traceCommand,
  type Outcome,
} from "./commands.ts";
import { EVIDENCE_USAGE, readOptions, sendEvidence } from "./evidence.ts";
import type { Format } from "./output.ts";
import type { ReportFormat } from "./report.ts";
import { locate } from "./repository.ts";
import { USAGE, UsageError } from "./usage.ts";

const VERSION = "0.2.0";

export async function main(
  argv: string[],
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<Outcome> {
  const [command, ...rest] = argv;
  if (
    !command ||
    command === "-h" ||
    command === "--help" ||
    command === "help"
  )
    return { output: USAGE, exitCode: command ? 0 : 2 };
  if (command === "-v" || command === "--version")
    return { output: VERSION, exitCode: 0 };

  if (command === "evidence") {
    if (rest.includes("--help") || rest.includes("-h"))
      return { output: EVIDENCE_USAGE, exitCode: 0 };
    const options = readOptions(rest, env);
    const output = await sendEvidence(options, {
      readFile: (path) => readFile(path, "utf8"),
      fetch,
    });
    return { output, exitCode: 0 };
  }

  if (!["check", "trace", "report"].includes(command))
    throw new UsageError(`Unknown command "${command}".\n\n${USAGE}`);

  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      format: { type: "string" },
      commits: { type: "string" },
      "fail-on": { type: "string" },
      "no-code": { type: "boolean", default: false },
      output: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return { output: USAGE, exitCode: 0 };
  if (positionals.length > 1)
    throw new UsageError(`Pass one path at most.\n\n${USAGE}`);
  const place = locate(resolve(cwd, positionals[0] ?? "."));

  if (command === "report") {
    const format = (values.format ?? "md") as ReportFormat;
    if (!["md", "html"].includes(format))
      throw new UsageError('The report format is "md" or "html".');
    const outcome = await reportCommand(place, {
      format,
      code: !values["no-code"],
    });
    if (values.output) {
      await writeFile(values.output, outcome.output);
      return { output: `Wrote ${values.output}.`, exitCode: 0 };
    }
    return outcome;
  }

  const format = (values.format ?? "text") as Format;
  if (!["text", "github", "json"].includes(format))
    throw new UsageError('The format is "text", "github" or "json".');
  if (command === "check") return check(place, { format, cwd });
  return traceCommand(place, {
    format,
    cwd,
    commits: values.commits,
    failOn: parseFailOn(values["fail-on"]),
    code: !values["no-code"],
  });
}
