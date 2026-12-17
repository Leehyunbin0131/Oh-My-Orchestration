// Run: node --test test/hstack-install.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const BUNDLED = readdirSync(join(REPO_ROOT, "skills")).sort();

function withHome(fn) {
  const home = mkdtempSync(join(tmpdir(), "hstack-install-"));
  const install = (extra = {}) => {
    const r = spawnSync("bash", [join(REPO_ROOT, "install.sh")], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: home, ...extra },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  try {
    fn(home, install);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function addSkill(root, dir, text, files = {}) {
  mkdirSync(join(root, dir, "library"), { recursive: true });
  writeFileSync(join(root, dir, "SKILL.md"), text);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, dir, name), body);
}

const archives = (parent) => readdirSync(parent).filter((name) => name.startsWith("hstack-legacy."));

test("a fresh install adds exactly the bundled skills to both hosts and archives nothing", () => {
  withHome((home, install) => {
    install();
    for (const host of [".claude", ".codex"]) {
      assert.deepEqual(readdirSync(join(home, host, "skills")).sort(), BUNDLED);
      assert.deepEqual(archives(join(home, host)), []);
    }
  });
});

test("an upgrade archives earlier skills with local edits and keeps unrelated ones, once", () => {
  withHome((home, install) => {
    const root = join(home, ".claude", "skills");
    addSkill(root, "omo-mode", "---\nname: omo:mode\n---\n", { "models.md": "my edit\n" });
    addSkill(root, "omo-how", "---\r\nname: omo-how\r\n---\r\n");
    addSkill(root, "my-orchestration", "# Hub-and-Spoke Director with Lazy Leaves\n", { "library/worker.md": "w\n" });
    const unrelated = {
      "omo-custom": "---\nname: omo:custom\n---\n", // not a name this project shipped
      "omo-why": "---\nname: someone-elses-why\n---\n", // shipped folder name, different skill
      "other-skill": "---\nname: other-skill\n---\n",
    };
    for (const [dir, text] of Object.entries(unrelated)) addSkill(root, dir, text);

    install();
    assert.deepEqual(readdirSync(root).sort(), [...BUNDLED, ...Object.keys(unrelated)].sort());
    for (const [dir, text] of Object.entries(unrelated)) assert.equal(readFileSync(join(root, dir, "SKILL.md"), "utf8"), text);
    const [archive, ...rest] = archives(join(home, ".claude"));
    assert.deepEqual(rest, []);
    assert.deepEqual(readdirSync(join(home, ".claude", archive)).sort(), ["my-orchestration", "omo-how", "omo-mode"]);
    assert.equal(readFileSync(join(home, ".claude", archive, "omo-mode", "models.md"), "utf8"), "my edit\n");

    install();
    assert.deepEqual(archives(join(home, ".claude")), [archive]);
  });
});

test("GEMINI_SKILLS_DIR upgrades only that directory", () => {
  withHome((home, install) => {
    const root = join(home, "project dir", ".agents", "skills");
    addSkill(root, "omo-setup", "---\nname: omo:setup\n---\n");
    install({ GEMINI_SKILLS_DIR: root });
    assert.deepEqual(readdirSync(root).sort(), BUNDLED);
    assert.equal(archives(join(root, "..")).length, 1);
    assert.equal(existsSync(join(home, ".claude")), false);
  });
});
