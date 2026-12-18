#!/usr/bin/env node
// Pull the shared factory into this repository: `npm run factory:sync [-- <options>]`.
//
// The factory (the conveyor in scripts/factory/, its agents, skills, design docs and conformance specs) lives in its
// own repository so that several repositories can use it. This script copies the files under that repository's
// `factory/` directory into this one at the same paths, and records in factory.lock.json which commit they came from
// and the hash of every file it wrote. Those files are "managed": change them in the factory repository and sync again,
// never here, or the next sync refuses to overwrite them.
//
// Options:
//   --ref <branch|tag|sha>   what to pull (default: the lock's `ref`, else main)
//   --repo <owner/name>      where to pull from (default: the lock's `repo`); recorded in the lock
//   --source <dir>           pull from a local checkout of the factory repository instead of cloning (for its developers)
//   --init                   also copy the factory's templates/ files that this repository does not have yet
//   --force                  overwrite managed files that were edited here (their edits are lost)
//   --check                  change nothing; exit 1 when a managed file was edited or removed here
//
// Repository-owned files (factory.config.json, CLAUDE.md, .claude/repo-profile.md, scripts/check-task.sh,
// scripts/check-spec.sh, scripts/guard-bash.sh, docs/factory/extension-points.md, docs/factory/reviews/) are never
// touched, except that --init creates the ones that are missing from the factory's templates.
//
// The last line is always `FACTORY-SYNC: <OK|FAIL|DRIFT> <detail>`. No dependency beyond Node and git.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOCK = "factory.lock.json";
const say = (line) => process.stdout.write(`${line}\n`);
const finish = (verdict, detail, code) => {
  say(`FACTORY-SYNC: ${verdict} ${detail}`);
  process.exit(code);
};

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

function parseArgs(argv) {
  const out = { flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--ref", "--repo", "--source"].includes(a)) out.values[a.slice(2)] = argv[++i];
    else if (["--init", "--force", "--check"].includes(a)) out.flags.add(a.slice(2));
    else finish("FAIL", `unknown-argument ${a}`, 2);
  }
  return out;
}

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function walk(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, base));
    else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}

function readLock(root) {
  const p = path.join(root, LOCK);
  if (!fs.existsSync(p)) return { repo: null, ref: "main", commit: null, files: {} };
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

/** Managed files whose content here differs from what the last sync wrote, or that were removed. */
function drift(root, lock) {
  const changed = [];
  for (const [file, hash] of Object.entries(lock.files ?? {})) {
    const p = path.join(root, file);
    if (!fs.existsSync(p)) changed.push(`${file} (removed)`);
    else if (sha256(p) !== hash) changed.push(`${file} (edited)`);
  }
  return changed;
}

function fetchSource(repo, ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-sync-"));
  const url = /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}.git` : repo;
  // A branch or tag clones shallow; a commit id needs a fetch of that commit.
  let r = git(["clone", "--quiet", "--depth", "1", "--branch", ref, url, dir]);
  if (!r.ok) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    r = git(["init", "--quiet"], dir);
    if (r.ok) r = git(["fetch", "--quiet", "--depth", "1", url, ref], dir);
    if (r.ok) r = git(["checkout", "--quiet", "FETCH_HEAD"], dir);
  }
  if (!r.ok) finish("FAIL", `fetch-failed ${repo}@${ref}: ${r.err.split("\n")[0]}`, 1);
  return dir;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const top = git(["rev-parse", "--show-toplevel"]);
  if (!top.ok) finish("FAIL", "not-a-git-repo", 1);
  const root = top.out;
  const lock = readLock(root);

  if (args.flags.has("check")) {
    const changed = drift(root, lock);
    for (const c of changed) say(`  ${c}`);
    if (changed.length > 0) finish("DRIFT", `${changed.length} managed file(s) differ from ${lock.repo ?? "the factory"}@${(lock.commit ?? "?").slice(0, 12)}; move the change to the factory repository`, 1);
    finish("OK", `${Object.keys(lock.files ?? {}).length} managed file(s) match ${(lock.commit ?? "?").slice(0, 12)}`, 0);
  }

  const repo = args.values.repo ?? lock.repo;
  const ref = args.values.ref ?? lock.ref ?? "main";
  if (args.values.source === undefined && !repo) finish("FAIL", "no-factory-repo (pass --repo <owner/name> once; it is then kept in the lock)", 2);

  const changed = drift(root, lock).filter((c) => c.endsWith("(edited)"));
  if (changed.length > 0 && !args.flags.has("force")) {
    for (const c of changed) say(`  ${c}`);
    finish("FAIL", `local-edits: ${changed.length} managed file(s) were edited here; move the change to the factory repository, or pass --force to drop it`, 1);
  }

  const source = args.values.source ? path.resolve(args.values.source) : fetchSource(repo, ref);
  const done = (verdict, detail, code) => {
    if (!args.values.source) fs.rmSync(source, { recursive: true, force: true });
    finish(verdict, detail, code);
  };
  {
    const payload = path.join(source, "factory");
    if (!fs.existsSync(payload)) done("FAIL", "not-a-factory (the source has no factory/ directory)", 1);
    const commit = git(["rev-parse", "HEAD"], source).out || null;

    const incoming = walk(payload);
    const files = {};
    let wrote = 0;
    for (const rel of incoming) {
      const from = path.join(payload, rel);
      const to = path.join(root, rel);
      const before = fs.existsSync(to) ? sha256(to) : null;
      const after = sha256(from);
      if (before !== after) {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
        fs.chmodSync(to, fs.statSync(from).mode);
        wrote += 1;
        say(`  ${before === null ? "add" : "update"} ${rel}`);
      }
      files[rel] = after;
    }
    // Files the factory no longer ships are removed, but only the ones a sync wrote.
    let removed = 0;
    for (const rel of Object.keys(lock.files ?? {})) {
      if (rel in files) continue;
      const p = path.join(root, rel);
      if (fs.existsSync(p)) {
        fs.rmSync(p);
        removed += 1;
        say(`  remove ${rel}`);
      }
    }

    let created = 0;
    if (args.flags.has("init")) {
      const templates = path.join(source, "templates");
      for (const rel of walk(templates)) {
        const to = path.join(root, rel);
        if (fs.existsSync(to) || rel in files) continue;
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(path.join(templates, rel), to);
        created += 1;
        say(`  create ${rel} (template: yours to edit)`);
      }
    }

    const next = {
      $comment: "Written by `npm run factory:sync`. The files listed are managed by the factory repository: change them there, then sync.",
      repo: repo ?? lock.repo,
      ref,
      commit,
      syncedAt: new Date().toISOString(),
      files,
    };
    fs.writeFileSync(path.join(root, LOCK), `${JSON.stringify(next, null, 2)}\n`);
    done("OK", `${(commit ?? "local").slice(0, 12)}: ${wrote} written, ${removed} removed, ${created} created, ${incoming.length} managed`, 0);
  }
}

main();
