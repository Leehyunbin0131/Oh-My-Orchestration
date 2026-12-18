// Run: node --test test/hstack-contract.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkBriefTemplates,
  checkLeavesMatrix,
  checkLegacyBrand,
  checkLocalizedDescriptions,
  checkMarkdownLinks,
  checkReadmeCounts,
  checkReadonlySubagent,
  checkSkillManifests,
  checkVendorNeutralModelsMd,
} from "./hstack-contract.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKILLS_DIR = join(REPO_ROOT, "skills");

const CORE_MARKDOWN_FILES = [
  "README.md",
  "templates/BRIEF.md",
  "examples/claude-code-subagents/reviewer-readonly.md",
  "examples/claude-code-subagents/scout-readonly.md",
  "examples/claude-code-hooks/README.md",
  "skills/hstack-mode/SKILL.md",
  "skills/hstack-mode/models.md",
  "skills/hstack-mode/library/worker.md",
  "skills/hstack-mode/library/leaves.md",
  "skills/hstack-setup/SKILL.md",
];

describe("repository structural contracts", () => {
  test("every skills/hstack-* directory has matching frontmatter name, disable-model-invocation, and openai.yaml", () => {
    assert.deepEqual(checkSkillManifests(SKILLS_DIR), []);
  });

  test("templates/descriptions.ko.tsv has 1-to-1 parity with skills/hstack-* and single-line descriptions", () => {
    assert.deepEqual(checkLocalizedDescriptions(SKILLS_DIR, join(REPO_ROOT, "templates", "descriptions.ko.tsv")), []);
  });

  test("all relative markdown links and anchors across core docs resolve", () => {
    const problems = [];
    for (const rel of CORE_MARKDOWN_FILES) {
      problems.push(...checkMarkdownLinks(join(REPO_ROOT, rel)));
    }
    assert.deepEqual(problems, []);
  });

  test("skills/hstack-mode/models.md stays vendor-neutral with no hardcoded model assignments", () => {
    const text = readFileSync(join(SKILLS_DIR, "hstack-mode", "models.md"), "utf8");
    assert.deepEqual(checkVendorNeutralModelsMd(text), []);
  });

  test("skills/hstack-mode/library/leaves.md links, principles, and Builder/hstack:how boundary hold", () => {
    const text = readFileSync(join(SKILLS_DIR, "hstack-mode", "library", "leaves.md"), "utf8");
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

  test("the pre-rename brand appears only in allowlisted upgrade code", () => {
    const ls = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(ls.status, 0, ls.stderr);
    const files = new Map(
      ls.stdout
        .split("\0")
        .filter((path) => path && existsSync(join(REPO_ROOT, path)))
        .map((path) => [path, readFileSync(join(REPO_ROOT, path), "utf8")]),
    );
    assert.ok(files.has("README.md"));
    assert.deepEqual(checkLegacyBrand(files), []);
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
    const dir = mkdtempSync(join(tmpdir(), "hstack-contract-skills-"));
    try {
      mkdirSync(join(dir, "hstack-bad", "agents"), { recursive: true });
      writeFileSync(join(dir, "hstack-bad", "SKILL.md"), "---\nname: hstack:wrong\n---\n# Bad\n");
      writeFileSync(join(dir, "hstack-bad", "agents", "openai.yaml"), "policy:\n  allow_implicit_invocation: true\n");
      const problems = checkSkillManifests(dir);
      assert.ok(problems.some((p) => p.includes('name must be "hstack:bad"')));
      assert.ok(problems.some((p) => p.includes("disable-model-invocation: true")));
      assert.ok(problems.some((p) => p.includes("allow_implicit_invocation: false")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("checkMarkdownLinks flags missing target files and missing heading anchors", () => {
    const file = join(REPO_ROOT, "README.md");
    const bad = "See [missing](./does-not-exist.md) and [bad anchor](./skills/hstack-mode/SKILL.md#no-such-section).\n";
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
    assert.match(problems[0], /\/hstack:setup/);
  });

  test("checkLeavesMatrix flags hstack:how in Builder, unknown principles, and Principle Index drift", () => {
    const bad = [
      "| Task | Architect / Scout | Builder | Reviewer |",
      "| --- | --- | --- | --- |",
      "| Feature | [hstack:architect](../../hstack-architect/SKILL.md) | [hstack:how](../../hstack-how/SKILL.md), `principle-fake` | [hstack:interrogate](../../hstack-interrogate/SKILL.md) |",
      "",
      "## Principle Index",
      "",
      "- `ghost-principle` — does not exist.",
    ].join("\n");
    const problems = checkLeavesMatrix(bad, SKILLS_DIR);
    assert.ok(problems.some((p) => p.includes("Builder column") && p.includes("hstack:how")));
    assert.ok(problems.some((p) => p.includes("principle-fake")));
    assert.ok(problems.some((p) => p.includes("Principle Index is missing")));
    assert.ok(problems.some((p) => p.includes('Principle Index lists "ghost-principle"')));
  });

  test("checkBriefTemplates flags missing worker.md kickoff, bad leaf path, wrong field order, and missing subagent ban", () => {
    const bad = [
      "```text",
      "Read <skills-root>/hstack-nonexistent/SKILL.md",
      "Read <skills-root>/hstack-how/SKILL.md",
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
    assert.ok(problems.some((p) => p.includes("hstack-nonexistent/SKILL.md")));
    assert.ok(problems.some((p) => p.includes("fields must be")));
    assert.ok(problems.some((p) => p.includes("spawning subagents")));
    assert.ok(problems.some((p) => p.includes("builder template must not attach hstack-how")));

    const badReviewer = [
      "```text",
      "Read <skills-root>/hstack-mode/library/worker.md",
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

    const badVisual = [
      "```text",
      "Read <skills-root>/hstack-mode/library/worker.md",
      "",
      "BRIEF FOR: target",
      "ROLE: visual / asset",
      "GOAL: x",
      "CONTEXT: y",
      "DONE WHEN: z",
      "DO NOT: Do NOT spawn subagents.",
      "RETURN: summary",
      "```",
    ].join("\n");
    assert.ok(checkBriefTemplates(badVisual, SKILLS_DIR).some((p) => p.includes("visual is not a delegated role")));
  });

  test("checkReadonlySubagent flags Write/Edit tools and Bash on scout", () => {
    const badReviewer = "---\nname: reviewer-readonly\ntools: [Read, Edit, Bash]\n---\n";
    const badScout = "---\nname: scout-readonly\ntools: [Read, Bash]\n---\n";
    assert.ok(checkReadonlySubagent(badReviewer, "reviewer-readonly.md").some((p) => p.includes('write tool "Edit"')));
    assert.ok(checkReadonlySubagent(badScout, "scout-readonly.md").some((p) => p.includes('must not include "Bash"')));
  });

  test("checkLegacyBrand flags every old-brand form and stale allowlist entries, not ordinary words", () => {
    const flagged = ["/omo:mode", "skills/omo-how", "OMO_ROLE=x", "the OMO Director", "Oh-My-Orchestration", "`omo`", "my_omo_dir", "/\\bomo[-:]how/"];
    const clean = ["promote promo-code", "omometer", "agent/orchestration policy"];
    const files = new Map([["a.md", [...flagged, ...clean].join("\n")], ["skills/omo-x/SKILL.md", ""]]);
    const problems = checkLegacyBrand(files, {});
    assert.equal(problems.length, flagged.length + 1, problems.join("\n"));
    assert.ok(problems.some((p) => p.startsWith("skills/omo-x/SKILL.md: path")));

    const ok = new Map([["a.md", "legacy omo-* here"]]);
    assert.deepEqual(checkLegacyBrand(ok, { "a.md": [/legacy omo-\*/] }), []);
    assert.equal(checkLegacyBrand(ok, { "a.md": [/legacy omo-\*/, /gone/], "b.md": [] }).length, 2);
  });

  test("checkReadmeCounts flags stale skill and principle counts", () => {
    const problems = checkReadmeCounts("Includes 99 principles and 12 on-demand skills.\n", SKILLS_DIR);
    assert.equal(problems.length, 2);
    assert.ok(problems.some((p) => /on-demand skills/.test(p)));
    assert.ok(problems.some((p) => /principles/.test(p)));
  });

  test("checkLocalizedDescriptions flags missing, unknown, duplicate, and empty entries", () => {
    const tsv = [
      "# sample",
      "hstack-mode\t설명",
      "hstack-mode\t중복",
      "hstack-ghost\t없는 스킬",
      "hstack-setup\t",
    ].join("\n");
    const problems = checkLocalizedDescriptions(SKILLS_DIR, "descriptions.ko.tsv", tsv);
    assert.ok(problems.some((p) => p.includes('duplicate entry "hstack-mode"')));
    assert.ok(problems.some((p) => p.includes('unknown skill "hstack-ghost"')));
    assert.ok(problems.some((p) => p.includes('empty description for "hstack-setup"')));
    assert.ok(problems.some((p) => p.includes('missing localized description for "hstack-bro"')));
  });
});
