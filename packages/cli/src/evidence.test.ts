import { describe, expect, test, vi } from "vitest";
import {
  type EvidenceAnswer,
  readOptions,
  sendEvidence,
  summary,
} from "./evidence.ts";
import { UsageError } from "./usage.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";
const env = { TRACA_TOKEN: "traca_x", TRACA_URL: "https://traca.example.com" };

describe("readOptions", () => {
  test("reads the flags, the token from the environment", () => {
    expect(readOptions(["--junit", "junit.xml", "--sha", sha], env)).toEqual({
      junit: "junit.xml",
      sbom: undefined,
      sha,
      url: "https://traca.example.com",
      token: "traca_x",
      repository: undefined,
    });
  });

  test("falls back on what GitHub Actions sets", () => {
    const options = readOptions(["--junit", "j.xml"], {
      ...env,
      GITHUB_SHA: sha,
      GITHUB_REPOSITORY: "acme/pump",
    });
    expect(options).toMatchObject({ sha, repository: "acme/pump" });
  });

  test("names what is missing", () => {
    expect(() => readOptions([], {})).toThrow(
      /Missing --junit or --sbom, --sha \(or \$GITHUB_SHA\), --url \(or \$TRACA_URL\), \$TRACA_TOKEN/,
    );
    expect(() => readOptions([], env)).toThrow(UsageError);
  });

  test("takes an SBOM without a JUnit report", () => {
    expect(
      readOptions(["--sbom", "bom.json", "--sha", sha], env),
    ).toMatchObject({ sbom: "bom.json", junit: undefined });
  });
});

const answer: EvidenceAnswer = {
  run: { commitSha: sha, result: "failed", total: 3, failed: 1, skipped: 0 },
  verification: {
    tests: [
      { id: "TEST-001", verification: "failed" },
      { id: "TEST-002", verification: "verified" },
    ],
    requirements: [
      { id: "REQ-001", verification: "failed" },
      { id: "REQ-002", verification: "verified" },
      { id: "REQ-003", verification: "not-run" },
    ],
    unlinked: 1,
  },
};

describe("sendEvidence", () => {
  const options = {
    junit: "junit.xml",
    sha,
    url: "https://traca.example.com",
    token: "traca_x",
  };

  test("posts the report with the token and prints what it verified", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json(answer, { status: 201 }));
    const printed = await sendEvidence(options, {
      readFile: async () => "<testsuites/>",
      fetch,
    });

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe("https://traca.example.com/api/evidence");
    expect(init.headers.authorization).toBe("Bearer traca_x");
    expect(JSON.parse(init.body)).toEqual({ sha, junit: "<testsuites/>" });
    expect(printed).toContain("REQ-001 not verified, a test failed");
  });

  test("fails with Traca's reason when the report is refused", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: "Send a valid project token" }, { status: 401 }),
      );
    await expect(
      sendEvidence(options, { readFile: async () => "<testsuites/>", fetch }),
    ).rejects.toThrow(
      "Traca refused the report (401): Send a valid project token",
    );
  });

  test("refuses a file over 10 MB without sending it", async () => {
    const fetch = vi.fn();
    await expect(
      sendEvidence(options, {
        readFile: async () => "x".repeat(10 * 1024 * 1024 + 1),
        fetch,
      }),
    ).rejects.toThrow("over 10 MB");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("sendEvidence with an SBOM", () => {
  test("sends the SBOM and prints the SOUP to evaluate", async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json(
        {
          run: null,
          verification: null,
          soup: {
            listed: 3,
            open: [
              {
                name: "left-pad",
                version: "1.3.0",
                gaps: ["not-listed"],
              },
              {
                id: "SOUP-001",
                name: "lodash",
                version: "4.17.21",
                sbomVersion: "4.17.22",
                gaps: ["to-evaluate", "version-changed"],
              },
            ],
          },
        },
        { status: 201 },
      ),
    );
    const printed = await sendEvidence(
      {
        sbom: "bom.json",
        sha,
        url: "https://traca.example.com",
        token: "traca_x",
      },
      { readFile: async () => '{"bomFormat":"CycloneDX"}', fetch },
    );

    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      sha,
      sbom: '{"bomFormat":"CycloneDX"}',
    });
    expect(printed).toBe(
      [
        "SOUP at 0123456: 3 listed, 2 SOUP to evaluate",
        "  · left-pad 1.3.0: not listed yet: add it in Traca",
        "  · SOUP-001 lodash 4.17.21: to evaluate: write its risk and usage notes; the SBOM has 4.17.22",
      ].join("\n"),
    );
  });

  test("says when every SOUP is evaluated", () => {
    expect(
      summary(
        { run: null, verification: null, soup: { listed: 2, open: [] } },
        sha,
      ),
    ).toBe("SOUP at 0123456: 2 listed, every one evaluated.");
  });
});

describe("summary", () => {
  test("lists each requirement's state at the commit", () => {
    expect(summary(answer, sha)).toBe(
      [
        "Traca recorded 3 tests on 0123456: failed (1 failed, 0 skipped).",
        "",
        "Requirements verified at 0123456: 1 of 3",
        "  ✗ REQ-001 not verified, a test failed",
        "  ✓ REQ-002 verified",
        "  · REQ-003 no test result",
        "",
        "Tests: ✗ TEST-001  ✓ TEST-002",
        "1 test cases are linked to no test item.",
      ].join("\n"),
    );
  });

  test("says when Traca cannot read the commit", () => {
    expect(summary({ ...answer, verification: null }, sha)).toContain(
      "no coverage computed",
    );
  });
});
