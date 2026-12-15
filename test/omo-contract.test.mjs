// Run: node --test test/omo-contract.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkBriefTemplates,
  checkLeavesMatrix,
  checkMarkdownLinks,
  checkReadmeCounts,
  checkReadonlySubagent,
  checkSkillManifests,
  checkVendorNeutralModelsMd,
} from "./omo-contract.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKILLS_DIR = join(REPO_ROOT, "skills");

const CORE_MARKDOWN_FILES = [
  "README.md",
  "templates/BRIEF.md",
  "examples/claude-code-subagents/reviewer-readonly.md",
  "examples/claude-code-subagents/scout-readonly.md",
  "examples/claude-code-hooks/README.md",
  "skills/omo-mode/SKILL.md",
  "skills/omo-mode/models.md",
  "skills/omo-mode/library/worker.md",
  "skills/omo-mode/library/leaves.md",
  "skills/omo-setup/SKILL.md",
];

describe("repository structural contracts", () => {
  test("every skills/omo-* directory has matching frontmatter name, disable-model-invocation, and openai.yaml", () => {
    assert.deepEqual(checkSkillManifests(SKILLS_DIR), []);
  });

  test("all relative markdown links and anchors across core docs resolve", () => {
    const problems = [];
    for (const rel of CORE_MARKDOWN_FILES) {
      problems.push(...checkMarkdownLinks(join(REPO_ROOT, rel)));
    }
    assert.deepEqual(problems, []);
  });

  test("skills/omo-mode/models.md stays vendor-neutral with no hardcoded model assignments", () => {
    const text = readFileSync(join(SKILLS_DIR, "omo-mode", "models.md"), "utf8");
    assert.deepEqual(checkVendorNeutralModelsMd(text), []);
  });

  test("skills/omo-mode/library/leaves.md links, principles, and Builder/omo:how boundary hold", () => {
    const text = readFileSync(join(SKILLS_DIR, "omo-mode", "library", "leaves.md"), "utf8");
    assert.deepEqual(checkLeavesMatrix(text, SKILLS_DIR), []);
  });

  test("templates/BRIEF.md templates obey the 7-field handoff contract and valid leaf paths", () => {
    const text = readFileSync(join(REPO_ROOT, "templates", "BRIEF.md"), "utf8");
    assert.deepEqual(checkBriefTemplates(text, SKILLS_DIR), []);
  });

  test("examples/claude-code-subagents/*-readonly.md declare read-only tool sets", () => {
    const dir = join(REPO_ROOT, "examples", "claude-code-subagents");
    const files = readdirSync(dir).filter((f) => f.endsWith("-readonly.md"));
    assert.ok(files.length > 0);
    for (const file of files) {
      const full = join(dir, file);
      assert.deepEqual(checkReadonlySubagent(readFileSync(full, "utf8"), full), []);
    }
  });

  test("README.md stated skill and principle counts match the filesystem", () => {
    const text = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    assert.deepEqual(checkReadmeCounts(text, SKILLS_DIR), []);
  });

  test("install.sh passes bash syntax check and --help", () => {
    const syntax = spawnSync("bash", ["-n", join(REPO_ROOT, "install.sh")], { encoding: "utf8" });
    assert.equal(syntax.status, 0, syntax.stderr);
    const help = spawnSync("bash", [join(REPO_ROOT, "install.sh"), "--help"], { encoding: "utf8" });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /Usage: \.\/install\.sh/);
  });
});

describe("contract checks fail on real violations", () => {
  test("checkSkillManifests flags wrong name, missing disable-model-invocation, and implicit openai.yaml", () => {
    const dir = mkdtempSync(join(tmpdir(), "omo-contract-skills-"));
    try {
      mkdirSync(join(dir, "omo-bad", "agents"), { recursive: true });
      writeFileSync(join(dir, "omo-bad", "SKILL.md"), "---\nname: omo:wrong\n---\n# Bad\n");
      writeFileSync(join(dir, "omo-bad", "agents", "openai.yaml"), "policy:\n  allow_implicit_invocation: true\n");
      const problems = checkSkillManifests(dir);
      assert.ok(problems.some((p) => p.includes('name must be "omo:bad"')));
      assert.ok(problems.some((p) => p.includes("disable-model-invocation: true")));
      assert.ok(problems.some((p) => p.includes("allow_implicit_invocation: false")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("checkMarkdownLinks flags missing target files and missing heading anchors", () => {
    const file = join(REPO_ROOT, "README.md");
    const bad = "See [missing](./does-not-exist.md) and [bad anchor](./skills/omo-mode/SKILL.md#no-such-section).\n";
    const problems = checkMarkdownLinks(file, bad);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /does not exist/);
    assert.match(problems[1], /broken anchor/);
  });

  test("checkVendorNeutralModelsMd flags every hardcoded provider/model ID on a line", () => {
    const bad = "Use claudeAgent/claude-opus-5-5 and codex/gpt-6.3-astra.\n";
    const problems = checkVendorNeutralModelsMd(bad);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /claudeAgent\/claude-opus-5-5/);
    assert.match(problems[1], /codex\/gpt-6\.3-astra/);
    assert.match(problems[0], /\/omo:setup/);
  });

  test("checkLeavesMatrix flags omo:how in Builder, unknown principles, and Principle Index drift", () => {
    const bad = [
      "| Task | Architect / Scout | Builder | Reviewer |",
      "| --- | --- | --- | --- |",
      "| Feature | [omo:architect](../../omo-architect/SKILL.md) | [omo:how](../../omo-how/SKILL.md), `principle-fake` | [omo:interrogate](../../omo-interrogate/SKILL.md) |",
      "",
      "## Principle Index",
      "",
      "- `ghost-principle` — does not exist.",
    ].join("\n");
    const problems = checkLeavesMatrix(bad, SKILLS_DIR);
    assert.ok(problems.some((p) => p.includes("Builder column") && p.includes("omo:how")));
    assert.ok(problems.some((p) => p.includes("principle-fake")));
    assert.ok(problems.some((p) => p.includes("Principle Index is missing")));
    assert.ok(problems.some((p) => p.includes('Principle Index lists "ghost-principle"')));
  });

  test("checkBriefTemplates flags missing worker.md kickoff, bad leaf path, wrong field order, and missing subagent ban", () => {
    const bad = [
      "```text",
      "Read <skills-root>/omo-nonexistent/SKILL.md",
      "Read <skills-root>/omo-how/SKILL.md",
      "",
      "BRIEF FOR: target",
      "ROLE: builder",
      "GOAL: x",
      "DONE WHEN: y",
      "CONTEXT: z",
      "DO NOT: edit other files",
      "RETURN: summary",
      "```",
    ].join("\n");
    const problems = checkBriefTemplates(bad, SKILLS_DIR);
    assert.ok(problems.some((p) => p.includes("first line must be")));
    assert.ok(problems.some((p) => p.includes("omo-nonexistent/SKILL.md")));
    assert.ok(problems.some((p) => p.includes("fields must be")));
    assert.ok(problems.some((p) => p.includes("spawning subagents")));
    assert.ok(problems.some((p) => p.includes("builder template must not attach omo-how")));

    const badReviewer = [
      "```text",
      "Read <skills-root>/omo-mode/library/worker.md",
      "",
      "BRIEF FOR: target",
      "ROLE: Independent reviewer (read-only)",
      "GOAL: x",
      "CONTEXT: y",
      "DONE WHEN: z",
      "DO NOT: Do NOT spawn subagents.",
      "RETURN: findings",
      "```",
    ].join("\n");
    assert.ok(checkBriefTemplates(badReviewer, SKILLS_DIR).some((p) => p.includes("forbid editing or fixing")));
  });

  test("checkReadonlySubagent flags Write/Edit tools and Bash on scout", () => {
    const badReviewer = "---\nname: reviewer-readonly\ntools: [Read, Edit, Bash]\n---\n";
    const badScout = "---\nname: scout-readonly\ntools: [Read, Bash]\n---\n";
    assert.ok(checkReadonlySubagent(badReviewer, "reviewer-readonly.md").some((p) => p.includes('write tool "Edit"')));
    assert.ok(checkReadonlySubagent(badScout, "scout-readonly.md").some((p) => p.includes('must not include "Bash"')));
  });

  test("checkReadmeCounts flags stale skill and principle counts", () => {
    const problems = checkReadmeCounts("Includes 99 principles and 12 on-demand skills.\n", SKILLS_DIR);
    assert.equal(problems.length, 2);
    assert.ok(problems.some((p) => /on-demand skills/.test(p)));
    assert.ok(problems.some((p) => /principles/.test(p)));
  });
});
