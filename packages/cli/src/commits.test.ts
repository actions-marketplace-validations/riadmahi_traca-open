import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { main } from "./main.ts";

function git(root: string, ...args: string[]) {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Ada Example",
      "-c",
      "user.email=ada@example.com",
      ...args,
    ],
    { cwd: root, stdio: "ignore" },
  );
}

test("--commits reads trailers and finds commits without one", async () => {
  const root = mkdtempSync(join(tmpdir(), "traca-git-"));
  mkdirSync(join(root, "qms/requirements"), { recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(
    join(root, "qms/requirements/REQ-001.md"),
    "---\nid: REQ-001\ntitle: A\n---\n",
  );
  writeFileSync(
    join(root, "src/a.ts"),
    "// @req REQ-001\nexport const a = 1;\n",
  );
  git(root, "init", "-q", "-b", "main");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "feat: a\n\nImplements: REQ-001");
  writeFileSync(
    join(root, "src/a.ts"),
    "// @req REQ-001\nexport const a = 2;\n",
  );
  git(root, "commit", "-q", "-am", "fix: a\n\nImplements: REQ-002");
  writeFileSync(
    join(root, "src/a.ts"),
    "// @req REQ-001\nexport const a = 3;\n",
  );
  git(root, "commit", "-q", "-am", "fix: a again");

  const outcome = await main(
    ["trace", "--commits", "HEAD~2..HEAD", "--format", "json"],
    {},
    root,
  );
  const gaps = JSON.parse(outcome.output).gaps;
  expect(
    gaps.map((gap: { kind: string; id?: string }) => [gap.kind, gap.id]),
  ).toEqual([
    ["untested", "REQ-001"],
    ["unknown-id-in-commit", "REQ-002"],
    ["commit-without-trailer", undefined],
  ]);
  expect(outcome.exitCode).toBe(1);
});

test("--commits reads what commits changed: comments need no trailer, follow-ups trace", async () => {
  const root = mkdtempSync(join(tmpdir(), "traca-git-"));
  mkdirSync(join(root, "qms/requirements"), { recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(
    join(root, "qms/requirements/REQ-001.md"),
    "---\nid: REQ-001\ntitle: A\n---\n",
  );
  const write = (text: string) => writeFileSync(join(root, "src/a.ts"), text);
  write("// @req REQ-001\nexport const a = 1;\n");
  git(root, "init", "-q", "-b", "main");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "feat: a\n\nImplements: REQ-001");
  write("// @req REQ-001\n// One, for now.\nexport const a = 1;\n");
  git(root, "commit", "-q", "-am", "docs: say why");
  write("// @req REQ-001\n// One, for now.\nexport const a = 2;\n");
  git(root, "commit", "-q", "-am", "fix: two");

  const trace = async () =>
    JSON.parse(
      (
        await main(
          ["trace", "--commits", "HEAD~2..HEAD", "--format", "json"],
          {},
          root,
        )
      ).output,
    );
  const untraced = (await trace()).gaps.filter(
    (gap: { kind: string }) => gap.kind === "commit-without-trailer",
  );
  expect(untraced).toEqual([
    expect.objectContaining({
      subject: "fix: two",
      likely: [{ id: "REQ-001", relation: "implements" }],
      fix: expect.stringContaining("Implements: REQ-001"),
    }),
  ]);

  const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  git(
    root,
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    `chore: trace ${sha}\n\nImplements: REQ-001`,
  );
  const after = JSON.parse(
    (
      await main(
        ["trace", "--commits", "HEAD~3..HEAD", "--format", "json"],
        {},
        root,
      )
    ).output,
  );
  expect(
    after.gaps.filter((gap: { kind: string }) => gap.kind.includes("commit")),
  ).toEqual([]);
  expect(after.tracedLater).toHaveLength(1);
});

test("refuses a range that reads as an option", async () => {
  const root = mkdtempSync(join(tmpdir(), "traca-git-"));
  mkdirSync(join(root, "qms"));
  await expect(
    main(["trace", "--commits=--output=x"], {}, root),
  ).rejects.toThrow(/not a range/);
});
