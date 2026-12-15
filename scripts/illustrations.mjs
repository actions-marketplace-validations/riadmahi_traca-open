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

const COLORS = {
  text: "#d6dbe1",
  dim: "#8b949e",
  prompt: "#7ee787",
  ok: "#56d364",
  bad: "#ff7b72",
  warn: "#e3b341",
  path: "#79c0ff",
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
  if (line.startsWith("$ ")) return COLORS.prompt;
  if (/^✓/.test(line)) return COLORS.ok;
  if (/^✗/.test(line)) return COLORS.bad;
  if (/ warning: /.test(line)) return COLORS.warn;
  if (/ error: /.test(line)) return COLORS.bad;
  if (/^\s{4}verified by/.test(line)) return COLORS.dim;
  return COLORS.text;
}

function terminal(command, output, { width = 92, title }) {
  const lines = [`$ ${command}`, ...output.trimEnd().split("\n")].flatMap(
    (line) => wrap(line, width),
  );
  const charWidth = 8.4;
  const lineHeight = 21;
  const w = Math.ceil(width * charWidth + 48);
  const h = lines.length * lineHeight + 76;
  const rows = lines
    .map((line, i) => {
      const y = 62 + i * lineHeight;
      // Paths before "  warning:" or "  error:" read in their own color.
      const match = /^(\S+?)( {2}(?:warning|error): .*)$/.exec(line);
      if (match)
        return `<text x="24" y="${y}"><tspan fill="${COLORS.path}">${escape(match[1])}</tspan><tspan fill="${colorOf(line)}">${escape(match[2])}</tspan></text>`;
      return `<text x="24" y="${y}" fill="${colorOf(line)}">${escape(line)}</text>`;
    })
    .join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escape(title)}">
  <title>${escape(title)}</title>
  <rect width="${w}" height="${h}" rx="12" fill="#0d1117"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="11.5" fill="none" stroke="#30363d"/>
  <circle cx="22" cy="20" r="6" fill="#3d444d"/>
  <circle cx="42" cy="20" r="6" fill="#3d444d"/>
  <circle cx="62" cy="20" r="6" fill="#3d444d"/>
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
