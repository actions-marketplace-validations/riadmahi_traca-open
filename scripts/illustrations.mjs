// Renders the terminal pictures of the README from the real command line, so
// they never show output the tools do not print. Run `pnpm build` first.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = join(root, "packages/cli/dist/bin.js");
const assets = join(root, "docs/assets");

function traca(args, cwd) {
  try {
    return execFileSync("node", [cli, ...args], { cwd, encoding: "utf8" });
  } catch (error) {
    return error.stdout; // trace exits with 1 on purpose in the broken copy
  }
}

const escape = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Traca's ink and paper, as on its site: a coral prompt, sage checks.
const COLORS = {
  night: "#26251f",
  text: "#f4f3ec",
  dim: "rgba(244, 243, 236, 0.62)",
  prompt: "#ef7d4b",
  ok: "#bfd1b0",
  bad: "#ff9a7b",
  warn: "#f6dc7f",
  path: "#b7d0fa",
};

/** Wraps long lines at `width` characters, keeping their indent. */
function wrap(line, width) {
  if (line.length <= width) return [line];
  const indent = line.match(/^\s*/)[0] + "  ";
  const out = [];
  let rest = line;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(" ", width);
    if (cut <= indent.length) cut = width;
    out.push(rest.slice(0, cut));
    rest = indent + rest.slice(cut).trimStart();
  }
  out.push(rest);
  return out;
}

function colorOf(line) {
  if (line.startsWith("> ")) return COLORS.text;
  if (/^✓/.test(line)) return COLORS.ok;
  if (/^✗/.test(line)) return COLORS.bad;
  if (/ warning: /.test(line)) return COLORS.warn;
  if (/ error: /.test(line)) return COLORS.bad;
  if (/^\s{4}verified by/.test(line)) return COLORS.dim;
  return COLORS.text;
}

function terminal(command, output, { width = 92, title }) {
  const lines = [`> ${command}`, ...output.trimEnd().split("\n")].flatMap(
    (line) => wrap(line, width),
  );
  const charWidth = 8.4;
  const lineHeight = 21;
  const w = Math.ceil(width * charWidth + 48);
  const h = lines.length * lineHeight + 84;
  const rows = lines
    .map((line, i) => {
      const y = 70 + i * lineHeight;
      // Paths before "  warning:" or "  error:" read in their own color.
      const match = /^(\S+?)( {2}(?:warning|error): .*)$/.exec(line);
      if (match)
        return `<text x="24" y="${y}"><tspan fill="${COLORS.path}">${escape(match[1])}</tspan><tspan fill="${colorOf(line)}">${escape(match[2])}</tspan></text>`;
      if (line.startsWith("> "))
        return `<text x="24" y="${y}" fill="${COLORS.text}"><tspan fill="${COLORS.prompt}">&gt;</tspan>${escape(line.slice(1))}</text>`;
      return `<text x="24" y="${y}" fill="${colorOf(line)}">${escape(line)}</text>`;
    })
    .join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escape(title)}">
  <title>${escape(title)}</title>
  <rect width="${w}" height="${h}" fill="${COLORS.night}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" fill="none" stroke="rgba(255, 255, 255, 0.1)"/>
  <path d="M0 40.5 H${w}" stroke="rgba(255, 255, 255, 0.1)"/>
  <circle cx="22" cy="20" r="5" fill="rgba(255, 255, 255, 0.2)"/>
  <circle cx="37" cy="20" r="5" fill="rgba(255, 255, 255, 0.2)"/>
  <circle cx="52" cy="20" r="5" fill="rgba(255, 255, 255, 0.2)"/>
  <g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" xml:space="preserve">
  ${rows}
  </g>
</svg>
`;
}

writeFileSync(
  join(assets, "traca-trace.svg"),
  terminal("traca trace examples", traca(["trace", "examples"], root), {
    title:
      "Output of traca trace on the example: each requirement with the tests that verify it, then the gaps",
  }),
);

writeFileSync(
  join(assets, "traca-check.svg"),
  terminal("traca check examples", traca(["check", "examples"], root), {
    width: 60,
    title: "Output of traca check on the example: 9 items read, no problems",
  }),
);

// A copy of the example with two mistakes, as a pull request might bring.
const broken = mkdtempSync(join(tmpdir(), "traca-illustration-"));
cpSync(join(root, "examples"), broken, { recursive: true });
writeFileSync(
  join(broken, "src/battery.py"),
  "# @req REQ-03\ndef battery_low(level: int) -> bool:\n    return level < 15\n",
);
writeFileSync(
  join(broken, "qms/tests/TEST-003.md"),
  "---\nid: TEST-003\ntitle: Battery warning below 15 %\nlinks:\n  verifies: [REQ-004]\n---\n",
);
writeFileSync(
  join(assets, "traca-trace-errors.svg"),
  terminal(
    "traca trace",
    traca(["trace"], broken).split("\n\n").slice(-4).join("\n\n"),
    {
      title:
        "traca trace failing on a link to a requirement that does not exist and on a mistyped id in the code",
    },
  ),
);

console.log(
  "Wrote docs/assets/traca-trace.svg, traca-check.svg, traca-trace-errors.svg",
);
