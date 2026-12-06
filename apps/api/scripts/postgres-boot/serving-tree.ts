/*
 * #121 - WHICH CODE IS SERVING, MEASURED FROM THE SERVING TREE ITSELF.
 *
 * A harness answer is a statement about the code that produced it, so the harness states that code's
 * git commit - read with `git rev-parse HEAD` IN ITS OWN TREE at boot, never taken from an argument or
 * an environment variable. The Fable re-check of PR #119 is why: record-replay.mjs took the pinned ref
 * as an ARGUMENT, so a generator serving a dirty tree recorded under a clean commit's name.
 *
 * DIRTY is measured too: `git status --porcelain` over the serving code (apps/api, and the repository's
 * package.json and lockfile), tracked changes AND untracked files (ignored files are not code the tree
 * holds). A dirty tree is SERVED - a plant is a dirty tree by design - but it is never anonymous: the
 * identity says `dirty: true` and names the paths, every comparator report carries it, and the
 * recording generator (record-replay.mjs record) refuses to record from it.
 *
 * Measured from `fromDir` (the serving file's own directory), so the answer does not depend on the cwd
 * the server was started from. A tree git cannot read is a boot failure, not a missing field.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

export type ServingTree = {
  /** `git rev-parse HEAD` in the serving tree, 40 hex. */
  sha: string;
  /** Tracked changes or untracked files in the serving code. */
  dirty: boolean;
  /** `git status --porcelain` lines over the serving code (at most 50), so a dirty tree is named. */
  dirtyPaths: string[];
  dirtyPathCount: number;
  /** The serving code's paths, relative to the repository root. */
  scope: string[];
  measuredWith: string;
  measuredAt: string;
};

export function measureServingTree(fromDir: string): ServingTree {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: fromDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  const toplevel = git("rev-parse", "--show-toplevel").trim();
  const sha = git("rev-parse", "HEAD").trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`git rev-parse HEAD in ${fromDir} answered ${JSON.stringify(sha)}, not a commit`);
  // The serving code: the apps/api package this file belongs to, and the workspace's manifest + lockfile.
  let apiDir = path.resolve(fromDir);
  while (!fs.existsSync(path.join(apiDir, "package.json"))) {
    const up = path.dirname(apiDir);
    if (up === apiDir) throw new Error(`no package.json above ${fromDir}`);
    apiDir = up;
  }
  const rel = (p: string) => path.relative(toplevel, p).split(path.sep).join("/") || ".";
  const scope = [rel(apiDir), "package.json", "pnpm-lock.yaml"];
  const status = execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all", "--", ...scope.map((s) => `:(top)${s}`)], {
    cwd: fromDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = status.split(/\r?\n/).filter(Boolean);
  return {
    sha,
    dirty: lines.length > 0,
    dirtyPaths: lines.slice(0, 50),
    dirtyPathCount: lines.length,
    scope,
    measuredWith: `git rev-parse HEAD; git status --porcelain=v1 --untracked-files=all -- ${scope.join(" ")} (in the serving tree, at boot)`,
    measuredAt: new Date().toISOString(),
  };
}

/** A one-line statement of the tree, for a boot log. */
export function servingTreeLine(t: ServingTree): string {
  return `serving tree: git ${t.sha}${t.dirty ? ` DIRTY (${t.dirtyPathCount} path(s): ${t.dirtyPaths.slice(0, 5).join("; ")}${t.dirtyPathCount > 5 ? "; ..." : ""})` : " clean"}`;
}
