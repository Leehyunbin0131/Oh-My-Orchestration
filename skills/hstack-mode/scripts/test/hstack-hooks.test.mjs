// Run: node --test skills/hstack-mode/scripts/test/hstack-hooks.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { matchSensitivePath as commonMatchSensitive } from "../hstack-common.mjs";
import {
  evaluatePreToolUse,
  matchSensitivePath as hookMatchSensitive,
} from "../../../../examples/claude-code-hooks/pre-edit-guard.mjs";
import { evaluatePostToolUse } from "../../../../examples/claude-code-hooks/post-edit-check.mjs";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const HOOKS_DIR = join(REPO_ROOT, "examples", "claude-code-hooks");
const PRE_GUARD_PATH = join(HOOKS_DIR, "pre-edit-guard.mjs");
const POST_CHECK_PATH = join(HOOKS_DIR, "post-edit-check.mjs");
const SETTINGS_EXAMPLE_PATH = join(HOOKS_DIR, "settings.example.json");

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "hstack-hooks-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("pre-edit-guard.mjs (PreToolUse)", () => {
  test("sensitive path rules stay in parity with hstack-common.mjs", () => {
    const cases = [
      ".env",
      ".env.local",
      "migrations/001_init.sql",
      "db/schema.sql",
      ".github/workflows/deploy.yml",
      "Dockerfile",
      "docker-compose.prod.yaml",
      "terraform/prod.tf",
      "k8s/ingress.yml",
      "secrets/cert.pem",
      "src/app.ts",
      "README.md",
      "test/unit.test.mjs",
    ];
    for (const p of cases) {
      assert.equal(Boolean(hookMatchSensitive(p)), Boolean(commonMatchSensitive(p)), `parity mismatch on ${p}`);
    }
  });

  test("blocks unapproved Write/Edit/MultiEdit and mutating Bash on R3 files with exit 2", () => {
    withTempDir((dir) => {
      for (const payload of [
        { tool_name: "Edit", tool_input: { file_path: join(dir, ".env") }, cwd: dir },
        { tool_name: "Write", tool_input: { file_path: join(dir, ".github/workflows/deploy.yml") }, cwd: dir },
        { tool_name: "MultiEdit", tool_input: { edits: [{ file_path: join(dir, "migrations/001_init.sql") }] }, cwd: dir },
        { tool_name: "Bash", tool_input: { command: "echo SECRET=1 >> .env" }, cwd: dir },
        { tool_name: "Bash", tool_input: { command: "sed -i 's/a/b/' .github/workflows/deploy.yml" }, cwd: dir },
        { tool_name: "Bash", tool_input: { command: "rm migrations/001_init.sql" }, cwd: dir },
        { tool_name: "Bash", tool_input: { command: "git push --force origin main" }, cwd: dir },
      ]) {
        const res = spawnSync(process.execPath, [PRE_GUARD_PATH], {
          input: JSON.stringify(payload),
          encoding: "utf8",
          env: { PATH: process.env.PATH },
        });
        assert.equal(res.status, 2, `expected exit 2 for ${JSON.stringify(payload)}`);
        assert.match(res.stderr, /BLOCKED \[R3\]/);
      }

      // Read-only Bash inspection on R3 files is allowed
      const readRes = evaluatePreToolUse(
        { tool_name: "Bash", tool_input: { command: "sha256sum .env migrations/001_init.sql" }, cwd: dir },
        {},
      );
      assert.equal(readRes.allow, true);
      assert.equal(readRes.exitCode, 0);

      // Approved R3 edit is allowed
      const approved = evaluatePreToolUse(
        { tool_name: "Edit", tool_input: { file_path: join(dir, ".env") }, cwd: dir },
        { HSTACK_APPROVE_R3: "1" },
      );
      assert.equal(approved.allow, true);
      assert.equal(approved.exitCode, 0);
    });
  });

  test("blocks write tools and mutating Bash in read-only role sessions (Reviewer/Scout)", () => {
    const editBlocked = evaluatePreToolUse(
      { tool_name: "Edit", tool_input: { file_path: "src/app.ts" } },
      { HSTACK_ROLE: "reviewer" },
    );
    assert.equal(editBlocked.allow, false);
    assert.equal(editBlocked.exitCode, 2);
    assert.match(editBlocked.message, /READONLY/);

    const bashBlocked = evaluatePreToolUse(
      { tool_name: "Bash", tool_input: { command: "echo hi > src/app.ts" } },
      { HSTACK_ROLE: "scout" },
    );
    assert.equal(bashBlocked.allow, false);
    assert.equal(bashBlocked.exitCode, 2);

    const bashAllowed = evaluatePreToolUse(
      { tool_name: "Bash", tool_input: { command: "node --test test/app.test.mjs" } },
      { HSTACK_ROLE: "reviewer" },
    );
    assert.equal(bashAllowed.allow, true);
    assert.equal(bashAllowed.exitCode, 0);
  });

  test("guards unbounded Read on >400-line files while allowing ranged or small reads", () => {
    withTempDir((dir) => {
      const big = join(dir, "big.ts");
      const small = join(dir, "small.ts");
      writeFileSync(big, Array.from({ length: 450 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n");
      writeFileSync(small, "export const ok = 1;\n");

      const blocked = evaluatePreToolUse({ tool_name: "Read", tool_input: { file_path: big }, cwd: dir }, {});
      assert.equal(blocked.allow, false);
      assert.equal(blocked.exitCode, 2);
      assert.match(blocked.message, /450 lines \(>400\)/);

      const ranged = evaluatePreToolUse(
        { tool_name: "Read", tool_input: { file_path: big, offset: 1, limit: 80 }, cwd: dir },
        {},
      );
      assert.equal(ranged.allow, true);

      const smallRead = evaluatePreToolUse({ tool_name: "Read", tool_input: { file_path: small }, cwd: dir }, {});
      assert.equal(smallRead.allow, true);
    });
  });
});

describe("post-edit-check.mjs (PostToolUse)", () => {
  test("emits zero bytes and exits 0 on valid JS/ESM file; emits stderr and exits 2 on syntax error", () => {
    withTempDir((dir) => {
      const good = join(dir, "good.mjs");
      const bad = join(dir, "bad.mjs");
      writeFileSync(good, "export const x = 42;\n");
      writeFileSync(bad, "export const x = (;\n");

      const okRes = spawnSync(process.execPath, [POST_CHECK_PATH], {
        input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: good }, cwd: dir }),
        encoding: "utf8",
      });
      assert.equal(okRes.status, 0);
      assert.equal(okRes.stdout, "");
      assert.equal(okRes.stderr, "");

      const errRes = spawnSync(process.execPath, [POST_CHECK_PATH], {
        input: JSON.stringify({ tool_name: "Edit", tool_input: { file_path: bad }, cwd: dir }),
        encoding: "utf8",
      });
      assert.equal(errRes.status, 2);
      assert.match(errRes.stderr, /post-edit-check \[node-syntax\] failed/);
    });
  });

  test("handles custom HSTACK_POST_EDIT_CMD with spaces in file path safely", () => {
    withTempDir((dir) => {
      const spacedDir = join(dir, "dir with spaces");
      mkdirSync(spacedDir, { recursive: true });
      const f = join(spacedDir, "a b.txt");
      writeFileSync(f, "ok\n");
      const res = evaluatePostToolUse(
        { tool_name: "Write", tool_input: { file_path: f }, cwd: dir },
        { HSTACK_POST_EDIT_CMD: "test -f {file}" },
      );
      assert.equal(res.ok, true);
      assert.equal(res.exitCode, 0);
    });
  });
});

describe("pre-rename environment variables", () => {
  const edit = (file_path) => ({ tool_name: "Edit", tool_input: { file_path } });

  test("still apply when the HSTACK_ name is unset, and lose to it when set", () => {
    const guard = (file, env) => evaluatePreToolUse(edit(file), env).allow;
    assert.equal(guard("src/app.ts", { OMO_ROLE: "reviewer" }), false); // legacy
    assert.equal(guard("src/app.ts", { OMO_READONLY: "1" }), false); // legacy
    assert.equal(guard(".env", { OMO_APPROVE_R3: "1" }), true); // legacy
    assert.equal(guard("src/app.ts", { HSTACK_ROLE: "builder", OMO_ROLE: "reviewer" }), true); // legacy
    assert.equal(guard(".env", { HSTACK_APPROVE_R3: "0", OMO_APPROVE_R3: "1" }), false); // legacy

    withTempDir((dir) => {
      const file = join(dir, "a.txt");
      writeFileSync(file, "1\n2\n3\n");
      const read = { tool_name: "Read", tool_input: { file_path: file }, cwd: dir };
      assert.equal(evaluatePreToolUse(read, { OMO_MAX_UNBOUNDED_READ_LINES: "2" }).allow, false); // legacy
      const post = { ...edit(file), cwd: dir };
      assert.equal(evaluatePostToolUse(post, { OMO_POST_EDIT_CMD: "false" }).ok, false); // legacy
      assert.equal(evaluatePostToolUse(post, { HSTACK_POST_EDIT_CMD: "true", OMO_POST_EDIT_CMD: "false" }).ok, true); // legacy
    });
  });
});

describe("settings.example.json", () => {
  test("parses cleanly and registers PreToolUse and PostToolUse hooks", () => {
    const cfg = JSON.parse(readFileSync(SETTINGS_EXAMPLE_PATH, "utf8"));
    assert.ok(Array.isArray(cfg.hooks?.PreToolUse) && cfg.hooks.PreToolUse.length > 0);
    assert.ok(Array.isArray(cfg.hooks?.PostToolUse) && cfg.hooks.PostToolUse.length > 0);
    assert.match(JSON.stringify(cfg.hooks.PreToolUse), /pre-edit-guard\.mjs/);
    assert.match(JSON.stringify(cfg.hooks.PostToolUse), /post-edit-check\.mjs/);
  });
});
