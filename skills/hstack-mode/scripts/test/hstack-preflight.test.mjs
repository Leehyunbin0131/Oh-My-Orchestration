// Run: node --test skills/hstack-mode/scripts/test/hstack-preflight.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { classifyRisk, detectProjectChecks, loadLocalSheet, scanVerifySkills } from "../hstack-common.mjs";
import { formatPreflightSummary, main as preflightMain, runPreflight } from "../hstack-preflight.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("../hstack-preflight.mjs", import.meta.url));

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "hstack-preflight-test-"));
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

describe("classifyRisk", () => {
  test("classifies docs-only changes as R0 fast path", () => {
    const r = classifyRisk(["README.md", "docs/guide.md"]);
    assert.equal(r.risk, "R0");
    assert.equal(r.approval_required, false);
    assert.equal(r.fast_path, true);
    assert.equal(r.review_required, false);
    assert.equal(r.executor, "director");
  });

  test("classifies 1 source + 1 test in one package as R1 fast path", () => {
    const r = classifyRisk(["packages/tui/src/wheel-scroll.ts", "packages/tui/test/wheel-scroll.test.ts"]);
    assert.equal(r.risk, "R1");
    assert.equal(r.approval_required, false);
    assert.equal(r.fast_path, true);
    assert.equal(r.review_required, false);
    assert.equal(r.executor, "director");
  });

  test("classifies multi-source cohesive package work as R2 medium review, Director executor", () => {
    const r = classifyRisk([
      "packages/tui/src/components/loader.ts",
      "packages/tui/src/components/cancellable-loader.ts",
      "packages/tui/test/loader-lifecycle.test.ts",
    ]);
    assert.equal(r.risk, "R2");
    assert.equal(r.fast_path, false);
    assert.equal(r.review_required, true);
    assert.equal(r.review_effort, "medium");
    assert.equal(r.executor, "director");
  });

  test("escalates security/auth domain R2 to high review effort and large edits to builder", () => {
    const sec = classifyRisk(["src/auth/token.ts", "src/auth/session.ts"]);
    assert.equal(sec.risk, "R2");
    assert.equal(sec.review_effort, "high");

    const large = classifyRisk(Array.from({ length: 10 }, (_, i) => `src/mod-${i}.ts`));
    assert.equal(large.risk, "R2");
    assert.equal(large.executor, "builder");
  });

  test("detects all R3 sensitive path classes and prevents unapproved downgrade", () => {
    for (const sensitive of [
      ".env",
      ".env.production",
      "migrations/001_init.sql",
      "db/schema.sql",
      ".github/workflows/deploy.yml",
      "Dockerfile",
      "Dockerfile.prod",
      "docker-compose.yml",
      "terraform/main.tf",
      "k8s/deployment.yaml",
      "secrets/signing.key",
    ]) {
      const r = classifyRisk([sensitive, "src/app.ts"], { riskOverride: "R1" });
      assert.equal(r.risk, "R3", `expected R3 for ${sensitive}`);
      assert.equal(r.approval_required, true, `expected approval_required for ${sensitive}`);
      assert.equal(r.fast_path, false);
      assert.equal(r.review_effort, "xhigh");
      assert.ok(r.sensitive_files.some((s) => s.path === sensitive));
    }

    const approved = classifyRisk([".env"], { approveR3: true });
    assert.equal(approved.risk, "R3");
    assert.equal(approved.approval_required, false);
    assert.equal(approved.approved_r3, true);
  });
});

describe("loadLocalSheet", () => {
  test("falls back to the pre-rename sheet only while the new one is missing", () => {
    withTempDir((dir) => {
      const env = { HOME: dir };
      const write = (name, text) => {
        mkdirSync(join(dir, ".config", name), { recursive: true });
        writeFileSync(join(dir, ".config", name, "models.md"), text);
      };
      assert.equal(loadLocalSheet({ env }).status, "missing");
      assert.equal(loadLocalSheet({ env }).path, join(dir, ".config", "hstack", "models.md"));

      write("oh-my-orchestration", "reviewer: old/rev\n"); // legacy
      assert.equal(loadLocalSheet({ env }).roles.reviewer, "old/rev");
      assert.equal(loadLocalSheet({ env }).path, join(dir, ".config", "oh-my-orchestration", "models.md")); // legacy
      assert.equal(loadLocalSheet({ sheetPath: join(dir, "nope.md"), env }).status, "missing");

      write("hstack", "reviewer: new/rev\n");
      assert.equal(loadLocalSheet({ env }).roles.reviewer, "new/rev");

      writeFileSync(join(dir, ".config", "hstack", "models.md"), "a\0b");
      assert.equal(loadLocalSheet({ env }).status, "error");
    });
  });

  test("reads UTF-8, UTF-16LE, honors absolute XDG_CONFIG_HOME, and handles missing/corrupt sheets", () => {
    withTempDir((dir) => {
      const xdg = join(dir, "xdg");
      const sheetDir = join(xdg, "hstack");
      mkdirSync(sheetDir, { recursive: true });
      const sheetFile = join(sheetDir, "models.md");
      writeFileSync(
        sheetFile,
        "# hstack-sheet: 1\n# budget: medium\narchitect: prov/arch effort=high\nbuilder: inherit-parent\nvisual: legacy/vis effort=low\nreviewer: other/rev\n",
      );

      const loaded = loadLocalSheet({ env: { XDG_CONFIG_HOME: xdg, HOME: dir } });
      assert.equal(loaded.present, true);
      assert.equal(loaded.status, "ok");
      assert.equal(loaded.budget, "medium");
      assert.equal(loaded.roles.architect, "prov/arch effort=high");
      assert.equal(loaded.roles.builder, "inherit-parent");
      assert.equal(loaded.roles.reviewer, "other/rev");
      assert.equal("visual" in loaded.roles, false);

      // UTF-16LE BOM support
      const u16Path = join(dir, "u16.md");
      const u16Body = Buffer.from("reviewer: codex/model-x\n", "utf16le");
      writeFileSync(u16Path, Buffer.concat([Buffer.from([0xff, 0xfe]), u16Body]));
      const u16Loaded = loadLocalSheet({ sheetPath: u16Path });
      assert.equal(u16Loaded.present, true);
      assert.equal(u16Loaded.roles.reviewer, "codex/model-x");

      // Missing sheet returns clean non-error missing status
      const missing = loadLocalSheet({ sheetPath: join(dir, "does-not-exist.md") });
      assert.equal(missing.present, false);
      assert.equal(missing.status, "missing");

      // NUL byte is rejected cleanly
      const nulPath = join(dir, "nul.md");
      writeFileSync(nulPath, Buffer.from("reviewer: a/b\0\n"));
      const nulLoaded = loadLocalSheet({ sheetPath: nulPath });
      assert.equal(nulLoaded.status, "error");
      assert.match(nulLoaded.error, /NUL byte/);
    });
  });
});

describe("detectProjectChecks", () => {
  test("auto-detects Node, TypeScript, Biome, Python, Go, Rust and falls back gracefully when absent", () => {
    // Graceful fallback on empty dir
    withTempDir((dir) => {
      const res = detectProjectChecks(dir);
      assert.equal(res.fallback, true);
      assert.deepEqual(res.detected, []);
    });

    // Node + pnpm + tsconfig + biome
    withTempDir((dir) => {
      writeFileSync(join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ scripts: { test: "node --test", lint: "biome check ." } }),
      );
      writeFileSync(join(dir, "tsconfig.build.json"), "{}\n");
      mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
      writeFileSync(join(dir, "node_modules", ".bin", "tsc"), "#!/bin/sh\n");

      const res = detectProjectChecks(dir);
      assert.equal(res.fallback, false);
      assert.ok(res.detected.some((c) => c.kind === "test" && c.command === "pnpm test"));
      assert.ok(res.detected.some((c) => c.kind === "lint" && c.command === "pnpm lint"));
      assert.ok(res.detected.some((c) => c.kind === "typecheck" && c.command.includes("tsc --noEmit -p tsconfig.build.json")));
    });

    // Python / Go / Rust
    withTempDir((dir) => {
      writeFileSync(join(dir, "pyproject.toml"), "[tool.pytest.ini_options]\n[tool.ruff]\n[tool.mypy]\n");
      const py = detectProjectChecks(dir);
      assert.ok(py.detected.some((c) => c.command === "pytest"));
      assert.ok(py.detected.some((c) => c.command === "ruff check ."));
      assert.ok(py.detected.some((c) => c.command === "mypy ."));
    });

    withTempDir((dir) => {
      writeFileSync(join(dir, "go.mod"), "module example.com/app\n");
      const go = detectProjectChecks(dir);
      assert.ok(go.detected.some((c) => c.command === "go test ./..."));
      assert.ok(go.detected.some((c) => c.command === "go vet ./..."));
    });

    withTempDir((dir) => {
      writeFileSync(join(dir, "Cargo.toml"), "[package]\nname = 'app'\n");
      const rs = detectProjectChecks(dir);
      assert.ok(rs.detected.some((c) => c.command === "cargo test"));
      assert.ok(rs.detected.some((c) => c.command === "cargo clippy --all-targets"));
    });

    // Monorepo sub-package scoping: never leaks root `npm test` when targeting a sub-package,
    // and narrows node --test to the targeted test file(s).
    withTempDir((dir) => {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest run", check: "biome check ." } }));
      mkdirSync(join(dir, "packages", "tui", "src"), { recursive: true });
      mkdirSync(join(dir, "packages", "tui", "test"), { recursive: true });
      writeFileSync(
        join(dir, "packages", "tui", "package.json"),
        JSON.stringify({ scripts: { test: "node --test test/*.test.ts" } }),
      );
      writeFileSync(join(dir, "packages", "tui", "src", "foo.ts"), "export const x = 1;\n");
      writeFileSync(join(dir, "packages", "tui", "test", "foo.test.ts"), "export {};\n");

      const res = detectProjectChecks(dir, ["packages/tui/src/foo.ts", "packages/tui/test/foo.test.ts"]);
      assert.ok(res.detected.every((c) => c.cwd === "packages/tui"), `unexpected root check: ${JSON.stringify(res.detected)}`);
      assert.ok(
        res.detected.some((c) => c.kind === "test" && c.command === "node --test test/foo.test.ts"),
        `expected targeted test command, got: ${JSON.stringify(res.detected)}`,
      );
    });
  });
});

describe("scanVerifySkills (cross-harness)", () => {
  test("scans .claude, .agents, .codex, .kiro verify-* skills, matches features, and flags path drift", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src", "login.ts"), "export function login() {}\n");

      // .claude/skills/verify-web with features, helper, and one drifted path
      const claudeSkill = join(dir, ".claude", "skills", "verify-web");
      mkdirSync(join(claudeSkill, "features"), { recursive: true });
      mkdirSync(join(claudeSkill, "scripts"), { recursive: true });
      writeFileSync(
        join(claudeSkill, "SKILL.md"),
        [
          "---",
          "name: verify-web",
          "description: Drive web UI locally",
          "---",
          "# Verify Web",
          "## Launch",
          "Start server from `src/login.ts`.",
          "## Doctor",
          "Check health.",
          "## Drive",
          "Run helper.",
          "## Evidence",
          "Save logs.",
          "## Cleanup",
          "Stop server.",
        ].join("\n"),
      );
      writeFileSync(
        join(claudeSkill, "features", "login.md"),
        "# Login\nCovers `src/login.ts` and legacy `src/deleted-auth.ts`.\n",
      );
      const helper = join(claudeSkill, "scripts", "drive.sh");
      writeFileSync(helper, "#!/bin/sh\necho ok\n");
      chmodSync(helper, 0o755);

      // .codex/skills/verify-cli
      const codexSkill = join(dir, ".codex", "skills", "verify-cli");
      mkdirSync(codexSkill, { recursive: true });
      writeFileSync(join(codexSkill, "SKILL.md"), "---\nname: verify-cli\n---\n# CLI\n");

      const found = scanVerifySkills(dir, ["src/login.ts"]);
      assert.equal(found.length, 2);
      const web = found.find((v) => v.name === "verify-web");
      assert.ok(web);
      assert.equal(web.harness_dir, ".claude/skills");
      assert.equal(web.skill_md, ".claude/skills/verify-web/SKILL.md");
      assert.deepEqual(web.sections, ["Launch", "Doctor", "Drive", "Evidence", "Cleanup"]);
      assert.deepEqual(web.matched_features, [".claude/skills/verify-web/features/login.md"]);
      assert.deepEqual(web.helpers, [".claude/skills/verify-web/scripts/drive.sh"]);
      assert.deepEqual(web.drift_candidates, ["src/deleted-auth.ts"]);

      const cli = found.find((v) => v.name === "verify-cli");
      assert.ok(cli);
      assert.equal(cli.harness_dir, ".codex/skills");
    });
  });
});

describe("hstack-preflight CLI", () => {
  test("exits 2 on unapproved R3 (.env + deploy.yml / migrations), exits 0 with --approve-r3, leaves files untouched", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
      mkdirSync(join(dir, "migrations"), { recursive: true });
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, ".env"), "API_KEY=secret\n");
      writeFileSync(join(dir, ".github", "workflows", "deploy.yml"), "name: deploy\n");
      writeFileSync(join(dir, "migrations", "001_init.sql"), "CREATE TABLE users (id INT);\n");
      writeFileSync(join(dir, "src", "app.ts"), "export const x = 1;\n");

      const r1 = spawnSync(
        process.execPath,
        [SCRIPT_PATH, "--cwd", dir, "--files", ".env,.github/workflows/deploy.yml,src/app.ts", "--format", "json"],
        { encoding: "utf8" },
      );
      assert.equal(r1.status, 2);
      assert.match(r1.stderr, /BLOCKED \[R3\]/);
      const parsed = JSON.parse(r1.stdout);
      assert.equal(parsed.classification.risk, "R3");
      assert.equal(parsed.classification.approval_required, true);
      assert.equal(parsed.classification.sensitive_files.length, 2);

      // DB migration case
      const r2 = spawnSync(
        process.execPath,
        [SCRIPT_PATH, "--cwd", dir, "--files", "migrations/001_init.sql,src/app.ts"],
        { encoding: "utf8" },
      );
      assert.equal(r2.status, 2);
      assert.match(r2.stdout, /risk=R3 \| approval_required=true/);

      // Approved R3 exits 0
      const r3 = spawnSync(
        process.execPath,
        [SCRIPT_PATH, "--cwd", dir, "--files", ".env", "--approve-r3", "--format", "json"],
        { encoding: "utf8" },
      );
      assert.equal(r3.status, 0);
      assert.equal(JSON.parse(r3.stdout).classification.approval_required, false);

      // No file modified
      assert.equal(readFileSync(join(dir, ".env"), "utf8"), "API_KEY=secret\n");
    });
  });

  test("works in non-git dir with --save-state and emits /hstack:create-verification-skill hint when no checks or verify-* exist", () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src", "util.ts"), "export const v = 1;\n");
      const stateFile = join(dir, "state.json");

      const res = runPreflight({ cwd: dir, files: ["src/util.ts"], saveState: stateFile });
      assert.equal(res.is_git, false);
      assert.equal(res.checks.fallback, true);
      assert.ok(res.hints.some((h) => h.skill === "/hstack:create-verification-skill"));
      const snap = JSON.parse(readFileSync(stateFile, "utf8"));
      assert.equal(snap.partial, true);
      assert.equal(snap.files["src/util.ts"], "export const v = 1;\n");

      const summary = formatPreflightSummary(res);
      assert.match(summary, /PREFLIGHT \| risk=R1/);
      assert.match(summary, /\/hstack:create-verification-skill/);
    });
  });

  test("auto-detects dirty files in a git repo when --files is omitted", () => {
    withTempDir((dir) => {
      initGitRepo(dir);
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src", "a.ts"), "export const a = 1;\n");
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
      writeFileSync(join(dir, "src", "a.ts"), "export const a = 2;\n");

      const res = runPreflight({ cwd: dir });
      assert.equal(res.is_git, true);
      assert.deepEqual(res.target_files, ["src/a.ts"]);
      assert.equal(res.classification.risk, "R1");
    });
  });

  test("handles --help (exit 0) and bad flags (exit 1)", () => {
    let stdout = "";
    let stderr = "";
    const out = { write: (s) => (stdout += s) };
    const err = { write: (s) => (stderr += s) };
    assert.equal(preflightMain(["--help"], out, err), 0);
    assert.match(stdout, /usage: hstack-preflight\.mjs/);
    assert.equal(preflightMain(["--bogus"], out, err), 1);
    assert.match(stderr, /unknown flag/);
  });
});
