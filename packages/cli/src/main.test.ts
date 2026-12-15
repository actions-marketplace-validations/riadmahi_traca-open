import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { main } from "./main.ts";
import { UsageError } from "./usage.ts";

const repository = fileURLToPath(new URL("../../..", import.meta.url));

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "traca-cli-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe("traca check", () => {
  test("passes on the example", async () => {
    const outcome = await main(["check", "examples"], {}, repository);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.output).toMatch(/no problems/);
  });

  test("accepts the qms/ folder itself", async () => {
    const outcome = await main(["check", "examples/qms"], {}, repository);
    expect(outcome.exitCode).toBe(0);
  });

  test("fails and points at the line, as GitHub annotations", async () => {
    const root = project({
      "qms/risks/RISK-001.md":
        "---\nid: RISK-001\ntitle: Stops\nseverity: 9\n---\n",
    });
    const outcome = await main(["check", ".", "--format", "github"], {}, root);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.output).toMatch(
      /^::error file=qms\/risks\/RISK-001\.md,line=4,title=qms\/ format%3A invalid-field::The severity is a number from 1/m,
    );
  });

  test("says where it looked when there is no qms/ folder", async () => {
    const root = project({ "README.md": "# Nothing here\n" });
    await expect(main(["check"], {}, root)).rejects.toThrow(/No qms\/ folder/);
  });
});

describe("traca trace", () => {
  test("lists the gaps of the example as warnings, and passes", async () => {
    const outcome = await main(["trace", "examples"], {}, repository);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.output).toContain("✗ REQ-003 Warn when the battery is low");
    expect(outcome.output).toContain("warning: Requirement with no test");
    expect(outcome.output).toContain("Requirements verified: 2 of 3.");
  });

  test("fails on an id the code names that no record has", async () => {
    const root = project({
      "qms/requirements/REQ-001.md": "---\nid: REQ-001\ntitle: A\n---\n",
      "src/a.ts": "// @req REQ-010\nexport {};\n",
    });
    const outcome = await main(["trace", "--format", "github"], {}, root);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.output).toContain(
      "::error file=src/a.ts,line=1,title=Unknown id in the code::The code names REQ-010, but no record has this id.",
    );
  });

  test("--fail-on all fails on any gap, none on nothing", async () => {
    const all = await main(
      ["trace", "examples", "--fail-on", "all"],
      {},
      repository,
    );
    expect(all.exitCode).toBe(1);
    const root = project({
      "qms/requirements/REQ-001.md": "---\nid: REQ-001\ntitle: A\n---\n",
      "src/a.ts": "// @req REQ-010\n",
    });
    const none = await main(["trace", "--fail-on", "none"], {}, root);
    expect(none.exitCode).toBe(0);
  });

  test("refuses an unknown gap kind", async () => {
    await expect(
      main(["trace", "examples", "--fail-on", "typos"], {}, repository),
    ).rejects.toThrow(UsageError);
  });

  test("prints JSON", async () => {
    const outcome = await main(
      ["trace", "examples", "--format", "json"],
      {},
      repository,
    );
    const json = JSON.parse(outcome.output);
    expect(json.format).toBe("0.1");
    expect(json.gaps.map((gap: { kind: string }) => gap.kind)).toEqual([
      "untested",
      "control-not-verified",
    ]);
  });
});

describe("traca report", () => {
  test("writes the matrix as Markdown", async () => {
    const outcome = await main(["report", "examples"], {}, repository);
    expect(outcome.output).toContain("# Trace matrix: Oxy home oxygen monitor");
    expect(outcome.output).toContain(
      "| REQ-002 | Alarm on low oxygen saturation |  | RISK-001 | TEST-002 | src/alarm.py:7 | tests/test_alarm.py:4, tests/test_alarm.py:9 |",
    );
  });

  test("escapes HTML", async () => {
    const root = project({
      "qms/requirements/REQ-001.md":
        '---\nid: REQ-001\ntitle: "<b>bold</b>"\n---\n',
    });
    const outcome = await main(["report", "--format", "html"], {}, root);
    expect(outcome.output).toContain("&lt;b&gt;bold&lt;/b&gt;");
    expect(outcome.output).not.toContain("<b>bold");
  });
});

describe("usage", () => {
  test("an unknown command is a usage error", async () => {
    await expect(main(["upload"], {}, repository)).rejects.toThrow(UsageError);
  });

  test("help and version", async () => {
    expect((await main(["--help"], {}, repository)).output).toMatch(/^Usage/);
    // The printed version follows the package's, so a release bumps both.
    const { version } = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect((await main(["--version"], {}, repository)).output).toBe(version);
  });
});

describe("a broken link", () => {
  test("is reported once by trace, and still fails it", async () => {
    const root = project({
      "qms/tests/TEST-001.md":
        "---\nid: TEST-001\ntitle: T\nlinks:\n  verifies: [REQ-004]\n---\n",
    });
    const outcome = await main(
      ["trace", "--format", "github", "--fail-on", "none"],
      {},
      root,
    );
    expect(outcome.output.match(/^::error .*REQ-004/gm)).toHaveLength(1);
    expect(outcome.exitCode).toBe(1);
  });
});
