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
  const install = (extra = {}, args = []) => {
    const r = spawnSync("bash", [join(REPO_ROOT, "install.sh"), ...args], {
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

test("--lang ko installs Korean descriptions idempotently without modifying repo sources", () => {
  withHome((home, install) => {
    const root = join(home, "ko-skills");
    const repoModeBefore = readFileSync(join(REPO_ROOT, "skills", "hstack-mode", "SKILL.md"), "utf8");

    install({ GEMINI_SKILLS_DIR: root }, ["--lang", "ko"]);
    const installedMode = readFileSync(join(root, "hstack-mode", "SKILL.md"), "utf8");
    const installedSetup = readFileSync(join(root, "hstack-setup", "SKILL.md"), "utf8");
    assert.match(installedMode, /^name: hstack:mode$/m);
    assert.match(installedMode, /^disable-model-invocation: true$/m);
    assert.match(installedMode, /^description: "리스크 분류·적재적소 위임·실제 표면 검증·교차 모델 리뷰로 엔지니어링 작업을 끝까지 책임지고 진행합니다\."$/m);
    assert.match(installedSetup, /^description: "이 머신에서 hstack이 역할별\(Architect·Builder·Reviewer\)로 사용할 T3 위임 모델과 추론 예산을 설정합니다\."$/m);
    assert.equal(readFileSync(join(REPO_ROOT, "skills", "hstack-mode", "SKILL.md"), "utf8"), repoModeBefore);

    install({ GEMINI_SKILLS_DIR: root }, ["--lang=ko"]);
    const backups = readdirSync(join(root, "hstack-mode")).filter((f) => f.startsWith("SKILL.md.bak."));
    assert.deepEqual(backups, []);
  });
});

test("HSTACK_LANG and --lang override/validation work as expected", () => {
  withHome((home, install) => {
    const root = join(home, "lang-env");
    install({ GEMINI_SKILLS_DIR: root, HSTACK_LANG: "ko" });
    assert.match(
      readFileSync(join(root, "hstack-bro", "SKILL.md"), "utf8"),
      /^description: "직전 메시지를 전문 용어와 장황한 표현 없이 사람이 바로 이해할 수 있는 쉬운 말로 다시 설명합니다\."$/m,
    );

    install({ GEMINI_SKILLS_DIR: root, HSTACK_LANG: "ko" }, ["--lang", "en"]);
    assert.match(
      readFileSync(join(root, "hstack-bro", "SKILL.md"), "utf8"),
      /^description: "Restate the last message in plain language with no jargon"$/m,
    );

    const bad = spawnSync("bash", [join(REPO_ROOT, "install.sh"), "--lang", "fr"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: home },
    });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /unsupported language 'fr'/);
  });
});

test("install updates ~/.gemini/config/skills automatically when ~/.gemini/config exists", () => {
  withHome((home, install) => {
    mkdirSync(join(home, ".gemini", "config"), { recursive: true });
    install({}, ["--lang", "ko"]);
    const geminiMode = readFileSync(join(home, ".gemini", "config", "skills", "hstack-mode", "SKILL.md"), "utf8");
    assert.match(geminiMode, /^description: "리스크 분류·적재적소 위임·실제 표면 검증·교차 모델 리뷰로 엔지니어링 작업을 끝까지 책임지고 진행합니다\."$/m);
  });
});
