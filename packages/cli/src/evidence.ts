import { parseArgs } from "node:util";
import { UsageError } from "./usage.ts";

export const EVIDENCE_USAGE = `Usage: traca evidence [--junit <file>] [--sbom <file>] --sha <commit sha>

Sends test results and the dependencies of a commit to a Traca server as
evidence. This is the only command that uses the network, and the only one
that needs a Traca account.

  --junit <file>         JUnit XML report, at most 10 MB
  --sbom <file>          CycloneDX JSON SBOM, at most 10 MB: Traca keeps the
                         SOUP list in line with it
  --sha <sha>            full commit SHA (default: $GITHUB_SHA)
  --url <url>            Traca address (default: $TRACA_URL)
  --repository <name>    repository name (default: $GITHUB_REPOSITORY)

The project token is read from $TRACA_TOKEN. Pass it from a secret.`;

const MAX_BYTES = 10 * 1024 * 1024;

export type Options = {
  junit?: string;
  sbom?: string;
  sha: string;
  url: string;
  token: string;
  repository?: string;
};

type Env = Record<string, string | undefined>;

/** The options of `traca evidence`, from the arguments and the environment. */
export function readOptions(args: string[], env: Env): Options {
  const { values } = parseArgs({
    args,
    options: {
      junit: { type: "string" },
      sbom: { type: "string" },
      sha: { type: "string" },
      url: { type: "string" },
      repository: { type: "string" },
    },
  });
  const options = {
    junit: values.junit,
    sbom: values.sbom,
    sha: values.sha ?? env.GITHUB_SHA,
    url: values.url ?? env.TRACA_URL,
    token: env.TRACA_TOKEN,
    repository: values.repository ?? env.GITHUB_REPOSITORY,
  };
  const missing = [
    !options.junit && !options.sbom && "--junit or --sbom",
    !options.sha && "--sha (or $GITHUB_SHA)",
    !options.url && "--url (or $TRACA_URL)",
    !options.token && "$TRACA_TOKEN",
  ].filter(Boolean);
  if (missing.length > 0)
    throw new UsageError(`Missing ${missing.join(", ")}.\n\n${EVIDENCE_USAGE}`);
  return options as Options;
}

type Verification = "verified" | "failed" | "not-run";
type SoupGap = "not-listed" | "to-evaluate" | "version-changed" | "not-in-sbom";
type SoupLine = {
  id?: string;
  name: string;
  version?: string;
  sbomVersion?: string;
  gaps: SoupGap[];
};
type ItemVerification = { id: string; verification: Verification };

/** What Traca answers to a report. */
export type EvidenceAnswer = {
  run: null | {
    commitSha: string;
    result: "passed" | "failed";
    total: number;
    failed: number;
    skipped: number;
  };
  verification: {
    tests: ItemVerification[];
    requirements: ItemVerification[];
    unlinked: number;
  } | null;
  /** Absent from a Traca older than the SOUP list. */
  soup?: { listed: number; open: SoupLine[] } | null;
};

export type Io = {
  readFile(path: string): Promise<string>;
  fetch: typeof fetch;
};

/** Sends the evidence and returns what to print. Throws on any refusal. */
export async function sendEvidence(options: Options, io: Io): Promise<string> {
  const read = async (path: string | undefined) => {
    if (!path) return undefined;
    const text = await io.readFile(path);
    if (Buffer.byteLength(text) > MAX_BYTES)
      throw new Error(`${path} is over 10 MB.`);
    return text;
  };
  const junit = await read(options.junit);
  const sbom = await read(options.sbom);

  const response = await io.fetch(new URL("/api/evidence", options.url), {
    method: "POST",
    headers: {
      authorization: `Bearer ${options.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sha: options.sha,
      repository: options.repository,
      junit,
      sbom,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  if (!response.ok)
    throw new Error(
      `Traca refused the report (${response.status}): ${body.error ?? response.statusText}`,
    );
  return summary(body as EvidenceAnswer, options.sha);
}

const MARK: Record<Verification, string> = {
  verified: "✓",
  failed: "✗",
  "not-run": "·",
};
const WORD: Record<Verification, string> = {
  verified: "verified",
  failed: "not verified, a test failed",
  "not-run": "no test result",
};

/** A short, readable account of what the report verified. */
export function summary(answer: EvidenceAnswer, commitSha: string): string {
  const sha = commitSha.slice(0, 7);
  return [
    ...(answer.run ? testLines(answer, sha) : []),
    ...(answer.soup !== undefined ? soupLines(answer.soup, sha) : []),
  ].join("\n\n");
}

function testLines({ run, verification }: EvidenceAnswer, sha: string) {
  if (!run) return [];
  const counts = [`${run.failed} failed`, `${run.skipped} skipped`].join(", ");
  const recorded = `Traca recorded ${run.total} tests on ${sha}: ${run.result} (${counts}).`;
  if (!verification)
    return [
      `${recorded}\nTraca cannot read ${sha} in the project's repository yet: no coverage computed.`,
    ];
  const { requirements, tests, unlinked } = verification;
  const verified = requirements.filter((r) => r.verification === "verified");
  return [
    recorded,
    [
      `Requirements verified at ${sha}: ${verified.length} of ${requirements.length}`,
      ...requirements.map(
        (r) => `  ${MARK[r.verification]} ${r.id} ${WORD[r.verification]}`,
      ),
    ].join("\n"),
    [
      `Tests: ${tests.map((t) => `${MARK[t.verification]} ${t.id}`).join("  ")}`,
      `${unlinked} test cases are linked to no test item.`,
    ].join("\n"),
  ];
}

const SOUP_WORD: Record<SoupGap, (line: SoupLine) => string> = {
  "not-listed": () => "not listed yet: add it in Traca",
  "to-evaluate": () => "to evaluate: write its risk and usage notes",
  "version-changed": (line) =>
    `the SBOM has ${line.sbomVersion ?? "no version"}`,
  "not-in-sbom": () => "no longer in the SBOM: kept in the list",
};

function soupLines(soup: EvidenceAnswer["soup"], sha: string) {
  if (!soup)
    return [
      `Traca kept the SBOM of ${sha}, but cannot read ${sha} in the project's repository yet: no SOUP list compared.`,
    ];
  const { listed, open } = soup;
  if (open.length === 0)
    return [`SOUP at ${sha}: ${listed} listed, every one evaluated.`];
  return [
    [
      `SOUP at ${sha}: ${listed} listed, ${open.length} SOUP to evaluate`,
      ...open.map((line) => {
        const name = [line.id, line.name, line.version].filter(Boolean);
        const words = line.gaps.map((gap) => SOUP_WORD[gap](line));
        return `  · ${name.join(" ")}: ${words.join("; ")}`;
      }),
    ].join("\n"),
  ];
}
