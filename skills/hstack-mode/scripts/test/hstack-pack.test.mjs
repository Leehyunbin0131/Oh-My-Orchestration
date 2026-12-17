// Run: node --test skills/hstack-mode/scripts/test/hstack-pack.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runPreflight } from "../hstack-preflight.mjs";
import { formatReviewPacket, main as packMain, runPack } from "../hstack-pack.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("../hstack-pack.mjs", import.meta.url));

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "hstack-pack-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function initGitRepo(dir) {
  spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "Test"], { cwd: dir, encoding: "utf8" });
}

describe("hstack-pack R3 & scope gates (exit 2)", () => {
  test("blocks unapproved R3 edits (.env, deploy.yml, 001_init.sql) with exit 2 before running checks", () => {
    withTempDir((dir) => {
      initGitRepo(dir);
      mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
      mkdirSync(join(dir, "migrations"), { recursive: true });
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, ".env"), "KEY=old\n");
      writeFileSync(join(dir, ".github", "workflows", "deploy.yml"), "name: old\n");
      writeFileSync(join(dir, "migrations", "001_init.sql"), "CREATE TABLE t (id INT);\n");
      writeFileSync(join(dir, "src", "app.ts"), "export const x = 1;\n");
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

      // Modify sensitive file + add a canary check that MUST NOT run
      writeFileSync(join(dir, ".env"), "KEY=new\n");
      const marker = join(dir, "check-ran.txt");
      const r = spawnSync(
        process.execPath,
        [SCRIPT_PATH, "--cwd", dir, "--check", `echo ran > "${marker}"`],
        { encoding: "utf8" },
      );
      assert.equal(r.status, 2);
      assert.match(r.stderr, /BLOCKED \[R3\]/);
      assert.equal(spawnSync("test", ["-e", marker]).status, 1, "check command must not run when blocked");

      // Approving R3 allows packing
      const ok = spawnSync(
        process.execPath,
        [SCRIPT_PATH, "--cwd", dir, "--approve-r3", "--skip-checks", "--format", "json"],
        { encoding: "utf8" },
      );
      assert.equal(ok.status, 0);
      assert.equal(JSON.parse(ok.stdout).classification.risk, "R3");
    });
  });

  test("blocks out-of-scope file modifications with exit 2 when --allow is specified", () => {
    withTempDir((dir) => {
      initGitRepo(dir);
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, "other"), { recursive: true });
      writeFileSync(join(dir, "src", "a.ts"), "export const a = 1;\n");
      writeFileSync(join(dir, "other", "b.ts"), "export const b = 1;\n");
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

      writeFileSync(join(dir, "other", "b.ts"), "export const b = 2;\n");
      const r = spawnSync(process.execPath, [SCRIPT_PATH, "--cwd", dir, "--allow", "src", "--skip-checks"], {
        encoding: "utf8",
      });
      assert.equal(r.status, 2);
      assert.match(r.stderr, /BLOCKED \[SCOPE\]/);
      assert.match(r.stderr, /other\/b\.ts/);
    });
  });
});

describe("hstack-pack git initial vs rereview, callers, and artifact exclusion", () => {
  test("assembles compact packet with direct callers, excludes lockfiles, and slices rereview diff", () => {
    withTempDir((dir) => {
      initGitRepo(dir);
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, "test"), { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "demo", scripts: { test: "node --test test/math.test.mjs" } }));
      writeFileSync(join(dir, "package-lock.json"), "{}\n");
      writeFileSync(join(dir, "src", "math.mjs"), "export function add(a, b) { return a + b; }\n");
      writeFileSync(join(dir, "src", "app.mjs"), "import { add } from './math.mjs';\nexport const total = add(1, 2);\n");
      writeFileSync(
        join(dir, "test", "math.test.mjs"),
        "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/math.mjs';\ntest('add', () => assert.equal(add(1, 2), 3));\n",
      );
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-q", "-m", "base"], { cwd: dir });
      const baseSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();

      // Initial implementation commit + lockfile churn
      writeFileSync(
        join(dir, "src", "math.mjs"),
        "export function add(a, b) { return a + b; }\nexport function multiply(a, b) { return a * b; }\n",
      );
      writeFileSync(
        join(dir, "src", "app.mjs"),
        "import { add, multiply } from './math.mjs';\nexport const total = add(1, 2) + multiply(2, 3);\n",
      );
      writeFileSync(join(dir, "package-lock.json"), '{"lockfileVersion": 3}\n');
      writeFileSync(
        join(dir, "test", "math.test.mjs"),
        "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add, multiply } from '../src/math.mjs';\ntest('add', () => assert.equal(add(1, 2), 3));\ntest('mul', () => assert.equal(multiply(2, 3), 6));\n",
      );

      const initial = runPack({ cwd: dir, base: baseSha });
      assert.equal(initial.blocked, false);
      assert.equal(initial.exit_code, 0);
      assert.equal(initial.checks.all_passed, true);
      assert.deepEqual(initial.excluded_files, ["package-lock.json"]);
      assert.ok(initial.callers.multiply?.some((c) => c.location.startsWith("src/app.mjs:")));
      assert.equal(initial.smoke_warnings.length, 0);

      // Commit review checkpoint, then make a targeted fix for rereview
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-q", "-m", "initial-impl"], { cwd: dir });
      const reviewSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();

      writeFileSync(
        join(dir, "src", "math.mjs"),
        "export function add(a, b) { return a + b; }\nexport function multiply(a, b) { return Number(a) * Number(b); }\n",
      );

      const rereview = runPack({
        cwd: dir,
        mode: "rereview",
        since: reviewSha,
        findings: "F1: coerce numeric operands",
      });
      assert.equal(rereview.exit_code, 0);
      assert.equal(rereview.mode, "rereview");
      assert.deepEqual(
        rereview.files.map((f) => f.path),
        ["src/math.mjs"],
        "rereview must slice strictly to files modified since review checkpoint",
      );
      const md = formatReviewPacket(rereview);
      assert.match(md, /# hstack Review Packet \(rereview\)/);
      assert.match(md, /Findings under re-review: F1/);
      assert.doesNotMatch(md, /src\/app\.mjs \[modified\]/);
    });
  });
});

describe("hstack-pack non-git snapshots (--base dir, --state/checkpoint, --files)", () => {
  test("computes exact diffs from --base directory and --state -> --save-checkpoint -> rereview", () => {
    withTempDir((dir) => {
      const baseDir = join(dir, "base");
      const workDir = join(dir, "work");
      mkdirSync(join(baseDir, "src"), { recursive: true });
      mkdirSync(join(workDir, "src"), { recursive: true });
      writeFileSync(join(baseDir, "src", "calc.mjs"), "export function calc(x) {\n  return x + 1;\n}\n");
      writeFileSync(join(workDir, "src", "calc.mjs"), "export function calc(x) {\n  return x + 1;\n}\n");

      // Save pre-edit baseline state via hstack-preflight
      const stateFile = join(dir, "state.json");
      const cpFile = join(dir, "checkpoint.json");
      runPreflight({ cwd: workDir, files: ["src/calc.mjs"], saveState: stateFile });

      // Edit workdir (non-git)
      writeFileSync(join(workDir, "src", "calc.mjs"), "export function calc(x) {\n  return x + 2;\n}\n");

      // 1. --base <dir> diff
      const byBase = runPack({ cwd: workDir, base: baseDir, skipChecks: true });
      assert.equal(byBase.exit_code, 0);
      assert.match(byBase.diff_source, /^dir:/);
      assert.equal(byBase.files.length, 1);
      assert.match(byBase.files[0].diff, /-  return x \+ 1;\n\+  return x \+ 2;/);

      // 2. --state diff + save checkpoint for rereview
      const byState = runPack({ cwd: workDir, state: stateFile, saveCheckpoint: cpFile, skipChecks: true });
      assert.equal(byState.files.length, 1);
      assert.match(byState.files[0].diff, /\+  return x \+ 2;/);

      // Apply fix after initial review and pack rereview from checkpoint
      writeFileSync(join(workDir, "src", "calc.mjs"), "export function calc(x) {\n  return x + 3;\n}\n");
      const re = runPack({ cwd: workDir, mode: "rereview", state: cpFile, skipChecks: true });
      assert.equal(re.files.length, 1);
      assert.match(re.files[0].diff, /-  return x \+ 2;\n\+  return x \+ 3;/);
      assert.doesNotMatch(re.files[0].diff, /return x \+ 1/);

      // 3. Standalone --files without git/base/state (graceful fallback checks)
      const standalone = runPack({ cwd: workDir, files: ["src/calc.mjs"] });
      assert.equal(standalone.diff_source, "files-only");
      assert.equal(standalone.checks.fallback, true);
      assert.equal(standalone.exit_code, 0);
    });
  });

  test("produces exact minimal hunks for large (>2,500-line) non-git files via git diff --no-index", () => {
    withTempDir((dir) => {
      const baseDir = join(dir, "base");
      const workDir = join(dir, "work");
      mkdirSync(join(baseDir, "src"), { recursive: true });
      mkdirSync(join(workDir, "src"), { recursive: true });

      const baseLines = Array.from({ length: 2600 }, (_, i) => `export const line_${i + 1} = ${i + 1};`);
      const workLines = [...baseLines];
      workLines[19] = "export const line_20 = 2000; // edited near top";
      workLines[2579] = "export const line_2580 = 258000; // edited near bottom";

      writeFileSync(join(baseDir, "src", "huge.ts"), baseLines.join("\n") + "\n");
      writeFileSync(join(workDir, "src", "huge.ts"), workLines.join("\n") + "\n");

      const res = runPack({ cwd: workDir, base: baseDir, skipChecks: true });
      assert.equal(res.exit_code, 0);
      assert.equal(res.files.length, 1);
      assert.equal(res.files[0].added, 2);
      assert.equal(res.files[0].deleted, 2);
      assert.equal(res.files[0].hunk_ranges.length, 2);
    });
  });
});

describe("hstack-pack static smoke warnings and verify-* cross-harness attachment", () => {
  test("warns on untested export, uncleaned timer/listener, debug log, empty catch, and unsafe Error interpolation", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(
        join(dir, "src", "risky.mjs"),
        [
          "export function brandNewApi(limit) {",
          "  if (limit < 0) throw new RangeError(`Bad limit: ${limit}`);",
          "  console.log('debug');",
          "  setInterval(() => {}, 1000);",
          "  globalThis.addEventListener('tick', () => {});",
          "  try { return limit; } catch (e) {}",
          "}",
        ].join("\n") + "\n",
      );

      const res = runPack({ cwd: dir, files: ["src/risky.mjs"], skipChecks: true, repeatDefects: ["empty-catch"] });
      const rules = new Set(res.smoke_warnings.map((w) => w.rule));
      assert.ok(rules.has("missing-test-for-export"));
      assert.ok(rules.has("unsafe-error-interpolation"));
      assert.ok(rules.has("debug-statement"));
      assert.ok(rules.has("uncleaned-timer"));
      assert.ok(rules.has("uncleaned-listener"));
      assert.ok(rules.has("empty-catch"));
      assert.ok(res.hints.some((h) => h.skill === "/hstack:correct"));
    });
  });

  test("attaches .claude/skills/verify-<app>/ paths and --evidence content to the review packet", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, ".claude", "skills", "verify-demo", "features"), { recursive: true });
      writeFileSync(join(dir, "src", "search.mjs"), "export function search(q) { return q; }\n");
      writeFileSync(
        join(dir, ".claude", "skills", "verify-demo", "SKILL.md"),
        "---\nname: verify-demo\ndescription: Verify demo app\n---\n## Launch\n## Doctor\n## Drive\n## Evidence\n## Cleanup\n",
      );
      writeFileSync(join(dir, ".claude", "skills", "verify-demo", "features", "search.md"), "# Search\nTests `src/search.mjs`.\n");
      const evPath = join(dir, "evidence.log");
      writeFileSync(evPath, "DOCTOR: OK\nDRIVE search: PASS\nCLEANUP: OK\n");

      const res = runPack({
        cwd: dir,
        files: ["src/search.mjs"],
        skipChecks: true,
        evidence: [evPath],
      });
      assert.equal(res.verify_skills.length, 1);
      assert.deepEqual(res.verify_skills[0].matched_features, [".claude/skills/verify-demo/features/search.md"]);
      assert.equal(res.evidence[0].exists, true);
      assert.match(res.evidence[0].excerpt, /DRIVE search: PASS/);

      const packet = formatReviewPacket(res);
      assert.match(packet, /Skill `verify-demo` \(\.claude\/skills\): `\.claude\/skills\/verify-demo\/SKILL\.md`/);
      assert.match(packet, /DRIVE search: PASS/);
    });
  });

  test("returns exit 1 and failure excerpt when a check fails, and exit 0 on --help", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src", "a.mjs"), "export const a = 1;\n");
      let stdout = "";
      let stderr = "";
      const out = { write: (s) => (stdout += s) };
      const err = { write: (s) => (stderr += s) };

      assert.equal(packMain(["--help"], out, err), 0);
      assert.match(stdout, /usage: hstack-pack\.mjs/);

      stdout = "";
      stderr = "";
      const code = packMain(
        ["--cwd", dir, "--files", "src/a.mjs", "--check", "node -e \"console.error('AssertionError: boom'); process.exit(1)\""],
        out,
        err,
      );
      assert.equal(code, 1);
      assert.match(stdout, /FAIL \(exit 1/);
      assert.match(stdout, /AssertionError: boom/);

      // --out writes full review packet to disk and emits compact summary only on stdout
      stdout = "";
      stderr = "";
      const packetPath = join(dir, "tmp-out", "packet.md");
      const outCode = packMain(
        ["--cwd", dir, "--files", "src/a.mjs", "--skip-checks", "--out", packetPath],
        out,
        err,
      );
      assert.equal(outCode, 0);
      assert.match(stdout, /^PACK\s+\| mode=initial/);
      assert.match(stdout, /PACKET\s+\| .*packet\.md/);
      assert.doesNotMatch(stdout, /## Compact Unified Diff/);
      const written = readFileSync(packetPath, "utf8");
      assert.match(written, /# hstack Review Packet \(initial\)/);
      assert.match(written, /## Compact Unified Diff/);
    });
  });
});
