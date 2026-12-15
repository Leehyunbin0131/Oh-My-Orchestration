// Executable structural contracts for Oh-My-Orchestration core docs and skills.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const BRIEF_FIELDS = ["BRIEF FOR", "ROLE", "GOAL", "CONTEXT", "DONE WHEN", "DO NOT", "RETURN"];
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const VENDOR_TARGET_RE = /\b(?:claudeAgent|codex|antigravity)\/[A-Za-z0-9._-]+|\b(?:claude|gpt|gemini)-[0-9][A-Za-z0-9._-]*/gi;

function stripFencedBlocks(markdown) {
  const out = [];
  let inFence = false;
  for (const line of String(markdown).split(/\r?\n/)) {
    if (/^```/.test(line.trimStart())) {
      inFence = !inFence;
      out.push("");
      continue;
    }
    out.push(inFence ? "" : line);
  }
  return out;
}

export function slugifyHeading(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N} -]/gu, "")
    .replace(/ /g, "-");
}

function headingAnchors(markdown) {
  const counts = new Map();
  const anchors = new Set();
  for (const line of stripFencedBlocks(markdown)) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slugifyHeading(m[1]);
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    anchors.add(n === 0 ? base : `${base}-${n}`);
  }
  return anchors;
}

function parseFrontmatter(markdown) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(String(markdown));
  return m ? m[1] : null;
}

export function checkSkillManifests(skillsDir) {
  const problems = [];
  const entries = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("omo-"))
    .map((d) => d.name)
    .sort();

  for (const dir of entries) {
    const expectedName = `omo:${dir.slice("omo-".length)}`;
    const skillPath = join(skillsDir, dir, "SKILL.md");
    if (!existsSync(skillPath)) {
      problems.push(`${dir}: missing SKILL.md`);
      continue;
    }
    const skillText = readFileSync(skillPath, "utf8");
    const fm = parseFrontmatter(skillText);
    if (fm === null) {
      problems.push(`${dir}/SKILL.md: missing YAML frontmatter (expected name: ${expectedName})`);
    } else {
      const nameMatch = /^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(fm);
      if (!nameMatch || nameMatch[1].trim() !== expectedName) {
        problems.push(
          `${dir}/SKILL.md: frontmatter name must be "${expectedName}" (found ${JSON.stringify(nameMatch?.[1] ?? null)})`,
        );
      }
      if (!/^disable-model-invocation:\s*true\s*$/m.test(fm)) {
        problems.push(`${dir}/SKILL.md: missing "disable-model-invocation: true" in frontmatter`);
      }
    }

    const openaiPath = join(skillsDir, dir, "agents", "openai.yaml");
    if (!existsSync(openaiPath)) {
      problems.push(`${dir}: missing agents/openai.yaml (expected allow_implicit_invocation: false)`);
    } else {
      const yaml = readFileSync(openaiPath, "utf8");
      if (!/^\s*allow_implicit_invocation:\s*false\s*$/m.test(yaml)) {
        problems.push(`${dir}/agents/openai.yaml: must set "allow_implicit_invocation: false"`);
      }
    }
  }
  return problems;
}

export function checkMarkdownLinks(filePath, text = null) {
  const problems = [];
  const content = text ?? readFileSync(filePath, "utf8");
  const lines = stripFencedBlocks(content);
  const anchorCache = new Map();

  const anchorsFor = (targetPath) => {
    const key = resolve(targetPath);
    if (!anchorCache.has(key)) {
      const targetText = key === resolve(filePath) ? content : readFileSync(targetPath, "utf8");
      anchorCache.set(key, headingAnchors(targetText));
    }
    return anchorCache.get(key);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const match of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const rawUrl = match[1];
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl)) continue;
      const hashIdx = rawUrl.indexOf("#");
      const relTarget = hashIdx === -1 ? rawUrl : rawUrl.slice(0, hashIdx);
      const fragment = hashIdx === -1 ? "" : rawUrl.slice(hashIdx + 1);
      const resolved = relTarget ? resolve(dirname(filePath), relTarget) : resolve(filePath);
      if (!existsSync(resolved)) {
        problems.push(`${filePath}:${i + 1}: broken link "${rawUrl}" (target does not exist)`);
        continue;
      }
      if (fragment) {
        if (!statSync(resolved).isFile()) {
          problems.push(`${filePath}:${i + 1}: link "${rawUrl}" points to a directory with a fragment`);
          continue;
        }
        const anchors = anchorsFor(resolved);
        if (!anchors.has(fragment)) {
          problems.push(`${filePath}:${i + 1}: broken anchor "#${fragment}" in "${rawUrl}"`);
        }
      }
    }
  }
  return problems;
}

export function checkVendorNeutralModelsMd(text, relPath = "skills/omo-mode/models.md") {
  const problems = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const m of lines[i].matchAll(VENDOR_TARGET_RE)) {
      problems.push(
        `${relPath}:${i + 1}: hardcoded vendor/model "${m[0]}" in bundled policy; remove model IDs here and configure concrete targets locally via /omo:setup`,
      );
    }
  }
  return problems;
}

export function checkLeavesMatrix(leavesText, skillsDir) {
  const problems = [];
  const leavesPath = join(skillsDir, "omo-mode", "library", "leaves.md");
  problems.push(...checkMarkdownLinks(leavesPath, leavesText));

  const principlesDir = join(skillsDir, "omo-mode", "library", "principles");
  const diskPrinciples = new Set(
    readdirSync(principlesDir)
      .filter((f) => f.startsWith("principle-") && f.endsWith(".md"))
      .map((f) => f.slice("principle-".length, -".md".length)),
  );

  // Check routing table cells for principle existence and Builder/omo-how boundary.
  const lines = String(leavesText).split(/\r?\n/);
  let inMatrix = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\|\s*Task\s*\|\s*Architect \/ Scout\s*\|\s*Builder\s*\|\s*Reviewer\s*\|/.test(line)) {
      inMatrix = true;
      continue;
    }
    if (!inMatrix) continue;
    if (!line.startsWith("|")) {
      inMatrix = false;
      continue;
    }
    if (/^\|\s*---/.test(line)) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length !== 4) {
      problems.push(`leaves.md:${i + 1}: routing matrix row must have 4 columns (found ${cells.length})`);
      continue;
    }
    const [task, , builderCell] = cells;
    if (/\bomo[-:]how\b/i.test(builderCell)) {
      problems.push(
        `leaves.md:${i + 1}: Builder column for "${task}" must not include omo:how; exploration belongs to Architect / Scout`,
      );
    }
    for (const cell of cells.slice(1)) {
      for (const m of cell.matchAll(/`principle-([a-z0-9-]+)`/g)) {
        if (!diskPrinciples.has(m[1])) {
          problems.push(`leaves.md:${i + 1}: referenced principle "principle-${m[1]}" does not exist in library/principles/`);
        }
      }
    }
  }

  // Check Principle Index 1-to-1 parity with library/principles/principle-*.md.
  const listed = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^- `([a-z0-9-]+)`\s+—/.exec(lines[i]);
    if (!m) continue;
    if (listed.has(m[1])) {
      problems.push(`leaves.md:${i + 1}: duplicate principle "${m[1]}" in Principle Index`);
    }
    listed.add(m[1]);
  }
  for (const name of [...diskPrinciples].sort()) {
    if (!listed.has(name)) {
      problems.push(`leaves.md: Principle Index is missing "${name}" (present at library/principles/principle-${name}.md)`);
    }
  }
  for (const name of [...listed].sort()) {
    if (!diskPrinciples.has(name)) {
      problems.push(`leaves.md: Principle Index lists "${name}" but library/principles/principle-${name}.md does not exist`);
    }
  }
  return problems;
}

export function checkBriefTemplates(briefText, skillsDir) {
  const problems = [];
  const blocks = [...String(briefText).matchAll(/^```text\r?\n([\s\S]*?)^```$/gm)]
    .map((m) => ({ body: m[1], index: m.index }))
    .filter(({ body }) => body.startsWith("Read ") || /^BRIEF FOR:/m.test(body));

  if (blocks.length === 0) {
    problems.push("templates/BRIEF.md: no 7-field BRIEF template blocks found");
    return problems;
  }

  for (let idx = 0; idx < blocks.length; idx += 1) {
    const { body, index } = blocks[idx];
    const startLine = briefText.slice(0, index).split(/\r?\n/).length;
    const label = `templates/BRIEF.md block #${idx + 1} (line ${startLine})`;
    const blockLines = body.split(/\r?\n/);

    if (blockLines[0] !== "Read <skills-root>/omo-mode/library/worker.md") {
      problems.push(`${label}: first line must be "Read <skills-root>/omo-mode/library/worker.md"`);
    }

    const readLines = blockLines.filter((l) => l.startsWith("Read <skills-root>/"));
    for (const rline of readLines) {
      const rel = rline.slice("Read <skills-root>/".length).trim();
      const target = join(skillsDir, rel);
      if (!existsSync(target)) {
        problems.push(`${label}: leaf path "${rel}" does not exist under skills/`);
      }
    }

    const fields = [];
    const fieldBodies = new Map();
    let currentField = null;
    for (const l of blockLines) {
      const fm = /^([A-Z ]+):\s*(.*)$/.exec(l);
      if (fm && BRIEF_FIELDS.includes(fm[1])) {
        fields.push(fm[1]);
        currentField = fm[1];
        fieldBodies.set(currentField, fm[2]);
      } else if (currentField && /^\s+\S/.test(l)) {
        fieldBodies.set(currentField, `${fieldBodies.get(currentField)} ${l.trim()}`);
      } else if (l.trim() === "") {
        currentField = null;
      }
    }

    if (JSON.stringify(fields) !== JSON.stringify(BRIEF_FIELDS)) {
      problems.push(`${label}: fields must be ${BRIEF_FIELDS.join(", ")} in order (found ${fields.join(", ") || "none"})`);
    }

    const role = (fieldBodies.get("ROLE") ?? "").toLowerCase();
    const doNot = fieldBodies.get("DO NOT") ?? "";
    if (!/spawn subagents/i.test(doNot)) {
      problems.push(`${label}: DO NOT must forbid spawning subagents`);
    }
    if (role === "builder" && readLines.some((l) => l.includes("omo-how/"))) {
      problems.push(`${label}: builder template must not attach omo-how`);
    }
    if (role.includes("reviewer") && !/edit or fix/i.test(doNot)) {
      problems.push(`${label}: reviewer template DO NOT must forbid editing or fixing`);
    }
  }
  return problems;
}

export function checkReadonlySubagent(text, filePath) {
  const problems = [];
  const fm = parseFrontmatter(text);
  if (fm === null) {
    return [`${filePath}: missing YAML frontmatter`];
  }
  const toolsMatch = /^tools:\s*\[([^\]]*)\]\s*$/m.exec(fm);
  if (!toolsMatch) {
    return [`${filePath}: frontmatter must declare tools: [...]`];
  }
  const tools = toolsMatch[1]
    .split(",")
    .map((t) => t.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  for (const tool of tools) {
    if (WRITE_TOOLS.has(tool)) {
      problems.push(`${filePath}: read-only subagent must not include write tool "${tool}"`);
    }
  }
  if (basename(filePath).startsWith("scout-") && tools.includes("Bash")) {
    problems.push(`${filePath}: read-only scout subagent must not include "Bash"`);
  }
  return problems;
}

export function checkReadmeCounts(readmeText, skillsDir) {
  const problems = [];
  const onDemandSkills = readdirSync(skillsDir, { withFileTypes: true }).filter(
    (d) => d.isDirectory() && d.name.startsWith("omo-") && d.name !== "omo-mode",
  ).length;
  const principles = readdirSync(join(skillsDir, "omo-mode", "library", "principles")).filter(
    (f) => f.startsWith("principle-") && f.endsWith(".md"),
  ).length;

  const lines = String(readmeText).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const m of lines[i].matchAll(/\b(\d+)\s+(?:on-demand\s+)?skills\b/gi)) {
      const stated = Number(m[1]);
      if (stated !== onDemandSkills) {
        problems.push(`README.md:${i + 1}: states "${m[0]}" but skills/ contains ${onDemandSkills} on-demand skills`);
      }
    }
    for (const m of lines[i].matchAll(/\b(\d+)\s+principles\b/gi)) {
      const stated = Number(m[1]);
      if (stated !== principles) {
        problems.push(
          `README.md:${i + 1}: states "${m[0]}" but skills/omo-mode/library/principles/ contains ${principles} principles`,
        );
      }
    }
  }
  return problems;
}
