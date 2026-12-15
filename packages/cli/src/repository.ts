import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import {
  CONFIG_PATH,
  FOLDER,
  isCodeFile,
  KINDS,
  SKIPPED_FOLDERS,
  type Commit,
  type RepositoryFile,
} from "@traca/qms";

const run = promisify(execFile);

/** Code files larger than this are not read: generated, not written. */
const MAX_CODE_BYTES = 1024 * 1024;

export type Place = {
  /** The `qms/` folder, absolute. */
  qms: string;
  /** The folder that holds it, where the code is read. */
  root: string;
};

/**
 * Where the records are: `path` is either a repository holding `qms/`, or
 * the `qms/` folder itself (it has a `traca.yml` or a folder of items).
 */
export function locate(path = "."): Place {
  const at = resolve(path);
  if (!existsSync(at) || !statSync(at).isDirectory())
    throw new Error(`${at} is not a folder.`);
  if (isDirectory(join(at, "qms"))) return { qms: join(at, "qms"), root: at };
  const looksLikeQms =
    existsSync(join(at, CONFIG_PATH)) ||
    KINDS.some((kind) => isDirectory(join(at, FOLDER[kind])));
  if (looksLikeQms) return { qms: at, root: resolve(at, "..") };
  throw new Error(
    `No qms/ folder in ${at}. Pass the repository that holds qms/, or the qms/ folder itself.`,
  );
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/** Every file of the `qms/` folder, paths relative to it, `/`-separated. */
export async function readQms(qms: string): Promise<RepositoryFile[]> {
  const paths = await walk(
    qms,
    (name) => name !== ".git" && name !== "node_modules",
  );
  const files = paths.filter(
    (path) => path.endsWith(".md") || path === CONFIG_PATH,
  );
  return Promise.all(
    files.map(async (path) => ({
      path,
      text: await readFile(join(qms, path), "utf8"),
    })),
  );
}

/**
 * The code around the records: the files Git tracks under `root` when it is
 * in a repository, else every file under it, dependencies and build output
 * left out. Binary and very large files are skipped.
 */
export async function readCode(place: Place): Promise<RepositoryFile[]> {
  const qmsFolder = toPosix(relative(place.root, place.qms));
  const paths =
    (await gitFiles(place.root)) ??
    (await walk(place.root, (name) => !SKIPPED_FOLDERS.has(name)));
  const files = await Promise.all(
    paths
      .filter((path) => isCodeFile(path, qmsFolder))
      .map(async (path) => {
        const full = join(place.root, path);
        if (!existsSync(full) || statSync(full).size > MAX_CODE_BYTES)
          return undefined;
        const buffer = await readFile(full);
        if (buffer.subarray(0, 8000).includes(0)) return undefined;
        return { path, text: buffer.toString("utf8") };
      }),
  );
  return files.filter((file): file is RepositoryFile => !!file);
}

async function gitFiles(root: string): Promise<string[] | undefined> {
  try {
    const { stdout } = await run(
      "git",
      [
        "-C",
        root,
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
        ".",
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    );
    return stdout.split("\0").filter(Boolean);
  } catch {
    return undefined;
  }
}

/**
 * The commits of a range, like `origin/main..HEAD`, newest first. Their
 * file paths are made relative to `root`, as the code's are.
 */
export async function readCommits(
  root: string,
  range: string,
): Promise<Commit[]> {
  if (range.startsWith("-"))
    throw new Error(`"${range}" is not a range of commits.`);
  const { stdout: shown } = await run("git", [
    "-C",
    root,
    "rev-parse",
    "--show-prefix",
  ]);
  const prefix = shown.trim().replace(/\/$/, "");
  const { stdout } = await run(
    "git",
    [
      "-C",
      root,
      "log",
      "--format=%x1e%H%x1f%P%x1f%s%x1f%B%x1f",
      "--name-only",
      range,
      "--",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout
    .split("\x1e")
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const [sha, parents, subject, message, rest = ""] = chunk.split("\x1f");
      const files = rest
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((path) => !prefix || path.startsWith(`${prefix}/`))
        .map((path) => (prefix ? path.slice(prefix.length + 1) : path));
      return {
        sha,
        parents: parents.split(" ").filter(Boolean),
        subject,
        message,
        files,
      };
    });
}

async function walk(
  root: string,
  keep: (name: string) => boolean,
  at = "",
): Promise<string[]> {
  const entries = await readdir(join(root, at), { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => keep(entry.name))
      .map((entry) => {
        const path = at ? `${at}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return walk(root, keep, path);
        return entry.isFile() ? [path] : [];
      }),
  );
  return nested.flat().sort();
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}
