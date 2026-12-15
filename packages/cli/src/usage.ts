/** A mistake in how the command was called: printed with the usage, exit code 2. */
export class UsageError extends Error {}

export const USAGE = `Usage: traca <command> [path] [options]

Commands, all offline but the last:
  check [path]      Validate the qms/ folder against the format (spec 0.1)
  trace [path]      Print the trace and its gaps
  report [path]     Export the trace matrix as Markdown or HTML
  evidence          Send CI test results to a Traca server (needs an account)

[path] is the repository (holding qms/) or the qms/ folder itself; the
current folder by default. Code is read from the folder that holds qms/.

Options:
  --format <f>      check, trace: text (default), github or json
                    report: md (default) or html
  --commits <range> trace: also read commit trailers, like origin/main..HEAD
  --fail-on <kinds> trace: gap kinds that fail the command, comma separated,
                    besides format problems and broken links, which always fail,
                    or "all" or "none" (default: dangling-link,
                    unknown-id-in-code,unknown-id-in-commit)
  --no-code         trace, report: do not read the code
  -o, --output <f>  report: write to a file instead of the terminal
  -h, --help        Show this help
  -v, --version     Show the version

Run "traca evidence --help" for the evidence options.`;
