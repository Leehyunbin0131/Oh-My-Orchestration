#!/usr/bin/env node
// Deterministic pre-review gate, verification batch runner, static smoke checker,
// and Compact Review Packet builder for hstack:mode (0 LLM tokens).
//
// Exit codes:
//   0: gate passed, checks passed (or skipped/none detected), packet printed
//   1: usage/IO error, or one or more verification checks failed (packet still printed)
//   2: hard policy block (unapproved R3 sensitive file or out-of-scope modification)
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPhase3Hints,
  classifyRisk,
  computeUnifiedDiff,
  detectGitRoot,
  detectProjectChecks,
  findPackageDirsForFiles,
  isBinaryBuffer,
  isExcludedDiffPath,
  isTestFilePath,
  loadStateSnapshot,
  matchSensitivePath,
  nativeRealpathSync,
  normalizeRelPath,
  saveStateSnapshot,
  scanVerifySkills,
  toPosixPath,
  walkProjectFiles,
} from "./hstack-common.mjs";

const USAGE = `usage: hstack-pack.mjs [--cwd <dir>] [--mode <initial|rereview>] [--base <ref|dir>]
                    [--since <ref>] [--state <file>] [--save-checkpoint <file>]
                    [--out <packet-file>] [--files <path[,path...]>]
                    [--allow <prefix[,prefix...]>] [--approve-r3]
                    [--check <cmd>] [--skip-checks] [--evidence <path>]
                    [--findings <text>] [--repeat-defect <class>]
                    [--max-diff-lines <n>] [--format <packet|json>] [file ...]`;

class UsageError extends Error {}

const JS_TS_KEYWORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "constructor",
  "super",
  "this",
  "new",
  "typeof",
  "delete",
  "await",
  "import",
  "export",
  "from",
  "default",
  "async",
  "function",
  "class",
  "const",
  "let",
  "var",
  "true",
  "false",
  "null",
  "undefined",
  "void",
  "throw",
  "try",
  "finally",
  "else",
  "case",
  "break",
  "continue",
  "yield",
  "static",
  "public",
  "private",
  "protected",
  "readonly",
  "get",
  "set",
  "test",
  "describe",
  "it",
  "before",
  "after",
  "beforeEach",
  "afterEach",
  "expect",
  "assert",
  "toString",
  "valueOf",
]);

function splitListArg(raw) {
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parsePackArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    mode: "initial",
    base: null,
    since: null,
    state: null,
    saveCheckpoint: null,
    outFile: null,
    files: [],
    allow: [],
    approveR3: false,
    checks: [],
    skipChecks: false,
    evidence: [],
    findings: null,
    repeatDefects: [],
    maxDiffLines: 400,
    format: "packet",
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      continue;
    }
    if (arg === "--approve-r3") {
      opts.approveR3 = true;
      continue;
    }
    if (arg === "--skip-checks") {
      opts.skipChecks = true;
      continue;
    }
    const needsVal = [
      "--cwd",
      "--mode",
      "--base",
      "--since",
      "--state",
      "--save-checkpoint",
      "--out",
      "--files",
      "--allow",
      "--check",
      "--evidence",
      "--findings",
      "--repeat-defect",
      "--max-diff-lines",
      "--format",
    ];
    if (needsVal.includes(arg)) {
      if (i + 1 >= argv.length) throw new UsageError(`${arg} requires a value`);
      const val = argv[(i += 1)];
      if (!val) throw new UsageError(`${arg} cannot be empty`);
      switch (arg) {
        case "--cwd":
          opts.cwd = val;
          break;
        case "--mode":
          if (!["initial", "rereview"].includes(val)) {
            throw new UsageError(`invalid --mode "${val}" (expected initial or rereview)`);
          }
          opts.mode = val;
          break;
        case "--base":
          opts.base = val;
          break;
        case "--since":
          opts.since = val;
          break;
        case "--state":
          opts.state = val;
          break;
        case "--save-checkpoint":
          opts.saveCheckpoint = val;
          break;
        case "--out":
          opts.outFile = val;
          break;
        case "--files":
          opts.files.push(...splitListArg(val));
          break;
        case "--allow":
          opts.allow.push(...splitListArg(val));
          break;
        case "--check":
          opts.checks.push(val);
          break;
        case "--evidence":
          opts.evidence.push(val);
          break;
        case "--findings":
          opts.findings = val;
          break;
        case "--repeat-defect":
          opts.repeatDefects.push(...splitListArg(val));
          break;
        case "--max-diff-lines": {
          const n = Number(val);
          if (!Number.isInteger(n) || n <= 0) {
            throw new UsageError(`invalid --max-diff-lines "${val}" (expected positive integer)`);
          }
          opts.maxDiffLines = n;
          break;
        }
        case "--format":
          if (!["packet", "json"].includes(val)) {
            throw new UsageError(`invalid --format "${val}" (expected packet or json)`);
          }
          opts.format = val;
          break;
      }
      continue;
    }
    if (arg.startsWith("--")) {
      throw new UsageError(`unknown flag ${arg}`);
    }
    opts.files.push(...splitListArg(arg));
  }
  return opts;
}

// ---------------------------------------------------------------- scope matching

function globToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "__DOUBLE_STAR__")
    .replace(/\*/g, "[^/]*")
    .replace(/__DOUBLE_STAR__/g, ".*");
  return new RegExp(`^${escaped}$`);
}

export function isPathAllowed(relPath, allowList) {
  if (!allowList || allowList.length === 0) return true;
  const p = toPosixPath(relPath).replace(/^\.\//, "");
  for (const raw of allowList) {
    const rule = toPosixPath(raw).replace(/^\.\//, "").replace(/\/+$/, "");
    if (!rule) continue;
    if (rule.includes("*")) {
      if (globToRegex(rule).test(p)) return true;
    } else if (p === rule || p.startsWith(`${rule}/`)) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- diff collection

function readUtf8OrNull(absPath) {
  if (!existsSync(absPath)) return { exists: false, binary: false, text: null };
  const st = statSync(absPath);
  if (!st.isFile()) return { exists: false, binary: false, text: null };
  const buf = readFileSync(absPath);
  if (isBinaryBuffer(buf)) return { exists: true, binary: true, text: null };
  return { exists: true, binary: false, text: buf.toString("utf8") };
}

function parseGitDiffText(rawDiff) {
  const entries = [];
  const chunks = String(rawDiff ?? "").split(/^diff --git /m).slice(1);
  for (const chunk of chunks) {
    const lines = chunk.split(/\r?\n/);
    const headerMatch = /^a\/(.+?)\s+b\/(.+)$/.exec(lines[0] ?? "");
    if (!headerMatch) continue;
    const relPath = headerMatch[2];
    let added = 0;
    let deleted = 0;
    const hunks = [];
    let currentHunk = null;
    let curNewLine = 0;
    let isBinary = false;
    const bodyLines = [];

    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.startsWith("Binary files ") || line === "GIT binary patch") {
        isBinary = true;
        break;
      }
      if (line.startsWith("--- ") || line.startsWith("+++ ")) {
        bodyLines.push(line);
        continue;
      }
      const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hm) {
        currentHunk = {
          oldStart: Number(hm[1]),
          oldCount: hm[2] === undefined ? 1 : Number(hm[2]),
          newStart: Number(hm[3]),
          newCount: hm[4] === undefined ? 1 : Number(hm[4]),
          addedLines: [],
        };
        curNewLine = currentHunk.newStart;
        hunks.push(currentHunk);
        bodyLines.push(line);
        continue;
      }
      if (!currentHunk) continue;
      if (line.startsWith("+") && !line.startsWith("+++")) {
        added += 1;
        currentHunk.addedLines.push({ line: curNewLine, text: line.slice(1) });
        curNewLine += 1;
        bodyLines.push(line);
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        deleted += 1;
        bodyLines.push(line);
      } else if (line.startsWith(" ")) {
        curNewLine += 1;
        bodyLines.push(line);
      } else if (line === "\\ No newline at end of file") {
        bodyLines.push(line);
      }
    }

    entries.push({
      path: relPath,
      status: bodyLines.some((l) => l === "--- /dev/null")
        ? "added"
        : bodyLines.some((l) => l === "+++ /dev/null")
          ? "deleted"
          : "modified",
      binary: isBinary,
      added,
      deleted,
      hunks,
      diff: isBinary ? `Binary file ${relPath}` : bodyLines.join("\n"),
    });
  }
  return entries;
}

function gitHasCommit(gitRoot, ref) {
  const res = spawnSync("git", ["-C", gitRoot, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    encoding: "utf8",
    timeout: 5000,
  });
  return res.status === 0;
}

function collectGitDiff(cwd, gitRoot, opts) {
  const files = opts.files ?? [];
  const explicitRel = files
    .map((f) => {
      const abs = isAbsolute(f) ? resolve(f) : resolve(cwd, f);
      return toPosixPath(relative(gitRoot, abs)).replace(/^\.\//, "");
    })
    .filter((p) => p && !p.startsWith("../") && p !== "..");
  const cwdPrefix = toPosixPath(relative(gitRoot, cwd));
  const scopePaths =
    explicitRel.length > 0 ? explicitRel : cwdPrefix && cwdPrefix !== "." ? [cwdPrefix] : [];

  const targetRef = opts.mode === "rereview" && opts.since ? opts.since : opts.base ?? "HEAD";
  const hasRef = gitHasCommit(gitRoot, targetRef);

  const rawEntries = [];
  if (hasRef) {
    const diffArgs = ["-C", gitRoot, "diff", "--unified=2", "--no-color", "--no-renames", targetRef];
    if (scopePaths.length > 0) diffArgs.push("--", ...scopePaths);
    const diffRes = spawnSync("git", diffArgs, {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 15_000,
    });
    if (diffRes.status === 0 && diffRes.stdout) {
      rawEntries.push(...parseGitDiffText(diffRes.stdout));
    }
  } else {
    // Unborn repo (no commits yet): inspect staged + tracked files as new.
    const lsTracked = spawnSync("git", ["-C", gitRoot, "ls-files", "-z", ...scopePaths], {
      encoding: "utf8",
      timeout: 5000,
    });
    if (lsTracked.status === 0 && lsTracked.stdout) {
      for (const p of lsTracked.stdout.split("\0").filter(Boolean)) {
        const info = readUtf8OrNull(join(gitRoot, p));
        if (!info.exists) continue;
        if (info.binary) {
          rawEntries.push({ path: p, status: "added", binary: true, added: 0, deleted: 0, hunks: [], diff: `Binary file ${p}` });
        } else {
          const d = computeUnifiedDiff(null, info.text, p, 2);
          rawEntries.push({ path: p, status: "added", binary: false, ...d });
        }
      }
    }
  }

  // Include untracked non-ignored files (and any explicitly passed files, even if gitignored!).
  const seen = new Set(rawEntries.map((e) => e.path));
  const untrackedArgs = ["-C", gitRoot, "ls-files", "--others", "--exclude-standard", "-z"];
  if (scopePaths.length > 0) untrackedArgs.push("--", ...scopePaths);
  const untrackedRes = spawnSync("git", untrackedArgs, { encoding: "utf8", timeout: 5000 });
  const extraPaths = [];
  if (untrackedRes.status === 0 && untrackedRes.stdout) {
    extraPaths.push(...untrackedRes.stdout.split("\0").filter(Boolean));
  }
  for (const p of explicitRel) {
    if (!seen.has(p) && existsSync(join(gitRoot, p))) extraPaths.push(p);
  }
  for (const p of [...new Set(extraPaths)].sort()) {
    if (seen.has(p)) continue;
    // If file is tracked & unchanged in HEAD, skip adding as untracked.
    const lsCheck = spawnSync("git", ["-C", gitRoot, "ls-files", "--error-unmatch", p], {
      encoding: "utf8",
      timeout: 3000,
    });
    if (lsCheck.status === 0) continue;
    seen.add(p);
    const info = readUtf8OrNull(join(gitRoot, p));
    if (!info.exists) continue;
    if (info.binary) {
      rawEntries.push({ path: p, status: "added", binary: true, added: 0, deleted: 0, hunks: [], diff: `Binary file ${p}` });
    } else {
      const d = computeUnifiedDiff(null, info.text, p, 2);
      rawEntries.push({ path: p, status: "added", binary: false, ...d });
    }
  }

  // Re-express paths relative to cwd when cwd is inside gitRoot.
  const normalized = rawEntries.map((e) => ({
    ...e,
    path: normalizeRelPath(join(gitRoot, e.path), cwd),
  }));

  return {
    diff_source: `git:${hasRef ? targetRef : "unborn"}`,
    rawEntries: normalized,
    explicitFiles: files.map((f) => normalizeRelPath(f, cwd)).filter(Boolean),
  };
}

function collectBaseDirDiff(cwd, baseDir, opts) {
  const baseAbs = resolve(cwd, baseDir);
  if (!existsSync(baseAbs) || !statSync(baseAbs).isDirectory()) {
    throw new Error(`--base directory does not exist: ${baseAbs}`);
  }
  const explicit = (opts.files ?? []).map((f) => normalizeRelPath(f, cwd)).filter(Boolean);
  const candidateFiles =
    explicit.length > 0
      ? [...new Set(explicit)].sort()
      : [...new Set([...walkProjectFiles(baseAbs), ...walkProjectFiles(cwd)])].sort();

  const rawEntries = [];
  for (const rel of candidateFiles) {
    const oldInfo = readUtf8OrNull(join(baseAbs, rel));
    const newInfo = readUtf8OrNull(join(cwd, rel));
    if (!oldInfo.exists && !newInfo.exists) continue;
    if (oldInfo.binary || newInfo.binary) {
      const oldBuf = oldInfo.exists ? readFileSync(join(baseAbs, rel)) : null;
      const newBuf = newInfo.exists ? readFileSync(join(cwd, rel)) : null;
      if (oldBuf && newBuf && oldBuf.equals(newBuf)) continue;
      rawEntries.push({
        path: rel,
        status: !oldInfo.exists ? "added" : !newInfo.exists ? "deleted" : "modified",
        binary: true,
        added: 0,
        deleted: 0,
        hunks: [],
        diff: `Binary file ${rel}`,
      });
      continue;
    }
    if (oldInfo.text === newInfo.text) continue;
    const d = computeUnifiedDiff(oldInfo.text, newInfo.text, rel, 2);
    rawEntries.push({
      path: rel,
      status: !oldInfo.exists ? "added" : !newInfo.exists ? "deleted" : "modified",
      binary: false,
      ...d,
    });
  }
  return {
    diff_source: `dir:${baseAbs}`,
    rawEntries,
    explicitFiles: explicit,
  };
}

function collectStateDiff(cwd, statePath, opts) {
  const stateAbs = resolve(cwd, statePath);
  const snap = loadStateSnapshot(stateAbs);
  const explicit = (opts.files ?? []).map((f) => normalizeRelPath(f, cwd)).filter(Boolean);
  const snapKeys = Object.keys(snap.files ?? {});
  const candidates = snap.partial
    ? [...new Set([...snapKeys, ...explicit])].sort()
    : [...new Set([...snapKeys, ...explicit, ...walkProjectFiles(cwd)])].sort();

  const rawEntries = [];
  for (const rel of candidates) {
    const hasOld = Object.hasOwn(snap.files, rel);
    const oldText = hasOld ? snap.files[rel] : null;
    const newInfo = readUtf8OrNull(join(cwd, rel));
    if (oldText === null && !newInfo.exists) continue;
    if (newInfo.binary) {
      rawEntries.push({
        path: rel,
        status: oldText === null ? "added" : "modified",
        binary: true,
        added: 0,
        deleted: 0,
        hunks: [],
        diff: `Binary file ${rel}`,
      });
      continue;
    }
    if (oldText === newInfo.text) continue;
    const d = computeUnifiedDiff(oldText, newInfo.text, rel, 2);
    rawEntries.push({
      path: rel,
      status: oldText === null ? "added" : !newInfo.exists ? "deleted" : "modified",
      binary: false,
      ...d,
    });
  }
  return {
    diff_source: `state:${stateAbs}`,
    rawEntries,
    explicitFiles: explicit,
  };
}

function collectStandaloneFiles(cwd, opts) {
  const expanded = [];
  for (const f of opts.files ?? []) {
    const abs = isAbsolute(f) ? resolve(f) : resolve(cwd, f);
    if (existsSync(abs) && statSync(abs).isDirectory()) {
      for (const child of walkProjectFiles(abs)) {
        expanded.push(normalizeRelPath(join(abs, child), cwd));
      }
    } else {
      expanded.push(normalizeRelPath(f, cwd));
    }
  }
  const unique = [...new Set(expanded.filter(Boolean))].sort();
  const rawEntries = [];
  for (const rel of unique) {
    const info = readUtf8OrNull(join(cwd, rel));
    if (!info.exists) {
      rawEntries.push({
        path: rel,
        status: "missing",
        binary: false,
        added: 0,
        deleted: 0,
        hunks: [],
        diff: "",
      });
      continue;
    }
    if (info.binary) {
      rawEntries.push({
        path: rel,
        status: "snapshot",
        binary: true,
        added: 0,
        deleted: 0,
        hunks: [],
        diff: `Binary file ${rel}`,
      });
      continue;
    }
    const lines = info.text.replace(/\r\n/g, "\n").split("\n");
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    const addedLines = lines.map((text, idx) => ({ line: idx + 1, text }));
    rawEntries.push({
      path: rel,
      status: "snapshot",
      binary: false,
      added: lines.length,
      deleted: 0,
      hunks: [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: lines.length, addedLines }],
      diff: `--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join("\n")}`,
    });
  }
  return {
    diff_source: "files-only",
    rawEntries,
    explicitFiles: unique,
  };
}

export function collectDiff(cwd, opts) {
  if (opts.state) {
    return collectStateDiff(cwd, opts.state, opts);
  }
  if (opts.base) {
    const maybeDir = resolve(cwd, opts.base);
    if (existsSync(maybeDir) && statSync(maybeDir).isDirectory()) {
      return collectBaseDirDiff(cwd, maybeDir, opts);
    }
  }
  const gitRoot = detectGitRoot(cwd);
  if (gitRoot) {
    return collectGitDiff(cwd, gitRoot, opts);
  }
  if ((opts.files ?? []).length > 0) {
    return collectStandaloneFiles(cwd, opts);
  }
  return {
    diff_source: "non-git-empty",
    rawEntries: [],
    explicitFiles: [],
  };
}

// ---------------------------------------------------------------- checks runner

function summarizePassOutput(combined) {
  const text = String(combined ?? "").trim();
  if (!text) return "ok";
  const parts = [];
  const nodeTests = /^# tests (\d+)/m.exec(text);
  const nodePass = /^# pass (\d+)/m.exec(text);
  const nodeFail = /^# fail (\d+)/m.exec(text);
  if (nodeTests || nodePass) {
    parts.push(`tests=${nodeTests?.[1] ?? "?"} pass=${nodePass?.[1] ?? "?"} fail=${nodeFail?.[1] ?? "0"}`);
  }
  const tapPass = /ℹ pass (\d+)/.exec(text);
  const tapFail = /ℹ fail (\d+)/.exec(text);
  if (!nodePass && tapPass) {
    parts.push(`pass=${tapPass[1]} fail=${tapFail?.[1] ?? "0"}`);
  }
  const pytest = /(\d+\s+passed[^\n]*)/i.exec(text);
  if (pytest) parts.push(pytest[1].trim());
  const goOk = /^ok\s+\S+\s+\S+/m.exec(text);
  if (goOk) parts.push(goOk[0].trim());
  if (parts.length > 0) return parts.join("; ");
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const tail = lines[lines.length - 1] ?? "ok";
  return tail.length > 140 ? `${tail.slice(0, 137)}...` : tail;
}

function summarizeFailOutput(combined, maxLines = 35) {
  const lines = String(combined ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim() !== "");
  if (lines.length <= maxLines) return lines.join("\n");
  const important = [];
  for (const line of lines) {
    if (/(not ok|FAIL|error TS|Error:|AssertionError|ERR_ASSERTION|Traceback|FAILED|panic:)/i.test(line)) {
      important.push(line);
    }
  }
  const tail = lines.slice(-Math.min(20, maxLines));
  const merged = [...new Set([...important.slice(0, 15), ...tail])];
  return merged.slice(0, maxLines).join("\n");
}

function runCheckCommand(cmdSpec, rootCwd) {
  const runDir = cmdSpec.cwd && cmdSpec.cwd !== "." ? resolve(rootCwd, cmdSpec.cwd) : rootCwd;
  const start = Date.now();
  const res = spawnSync("sh", ["-c", cmdSpec.command], {
    cwd: runDir,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const durationMs = Date.now() - start;
  const combined = `${res.stdout ?? ""}${res.stderr ? `\n${res.stderr}` : ""}`.trim();
  const exitCode = res.status ?? (res.error ? 1 : 0);
  const ok = exitCode === 0 && !res.error;
  return {
    kind: cmdSpec.kind,
    command: cmdSpec.command,
    cwd: cmdSpec.cwd ?? ".",
    source: cmdSpec.source ?? "explicit",
    exit_code: exitCode,
    ok,
    duration_ms: durationMs,
    summary: ok
      ? summarizePassOutput(combined)
      : summarizeFailOutput(res.error ? `${res.error.message}\n${combined}` : combined),
  };
}

// ---------------------------------------------------------------- symbol & direct caller discovery

export function extractChangedSymbols(entries) {
  const symbols = new Map(); // symbol -> { file, exported }
  const add = (name, file, exported) => {
    if (!name || name.length < 3 || JS_TS_KEYWORDS.has(name)) return;
    const prev = symbols.get(name);
    if (!prev || (!prev.exported && exported)) {
      symbols.set(name, { file, exported });
    }
  };

  for (const entry of entries) {
    if (entry.binary || isTestFilePath(entry.path)) continue;
    for (const hunk of entry.hunks ?? []) {
      for (const { text } of hunk.addedLines ?? []) {
        const expMatch = /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
          text,
        );
        if (expMatch) {
          add(expMatch[1], entry.path, true);
          continue;
        }
        const fnMatch = /^\s*(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(text);
        if (fnMatch) {
          add(fnMatch[1], entry.path, false);
          continue;
        }
        const clsMatch = /^\s*class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/.exec(text);
        if (clsMatch) {
          add(clsMatch[1], entry.path, false);
          continue;
        }
        const methodMatch =
          /^\s*(?:public\s+|private\s+|protected\s+|static\s+|async\s+)*([A-Za-z_][A-Za-z0-9_]{2,})\s*\([^)]*\)\s*(?::[^{=]+)?\{/.exec(
            text,
          );
        if (methodMatch) {
          add(methodMatch[1], entry.path, false);
          continue;
        }
        const pyMatch = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(text);
        if (pyMatch) {
          add(pyMatch[1], entry.path, !pyMatch[1].startsWith("_"));
          continue;
        }
        const goMatch = /^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(text);
        if (goMatch) {
          add(goMatch[1], entry.path, /^[A-Z]/.test(goMatch[1]));
          continue;
        }
        const rsMatch = /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\b/.exec(text);
        if (rsMatch) {
          add(rsMatch[1], entry.path, /^\s*pub\b/.test(text));
        }
      }
    }
  }
  return symbols;
}

export function findDirectCallers(cwd, entries, symbols) {
  const callerMap = {};
  const testRefs = new Map();
  if (symbols.size === 0) return { callers: callerMap, testRefs };

  const changedPaths = entries.map((e) => e.path);
  const changedSet = new Set(changedPaths);
  const searchDirs = findPackageDirsForFiles(cwd, changedPaths);

  // Gather candidate files strictly within affected packages (never sweep unrelated packages).
  const scanFiles = [];
  const seenFiles = new Set();
  for (const dir of searchDirs) {
    // Only scan the closest package dir(s) if we found a sub-package; avoid scanning huge monorepo root
    // when a sub-package was explicitly identified.
    if (searchDirs.length > 1 && resolve(dir) === resolve(cwd)) continue;
    for (const rel of walkProjectFiles(dir, 1500)) {
      const abs = join(dir, rel);
      const fromCwd = toPosixPath(relative(cwd, abs));
      if (seenFiles.has(fromCwd)) continue;
      const ext = extname(fromCwd).toLowerCase();
      if (![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs"].includes(ext)) continue;
      seenFiles.add(fromCwd);
      scanFiles.push({ abs, rel: fromCwd, isTest: isTestFilePath(fromCwd) });
    }
  }
  // Ensure all changed files themselves (e.g., new tests) are scanned for test refs.
  for (const p of changedPaths) {
    if (seenFiles.has(p)) continue;
    const abs = join(cwd, p);
    if (existsSync(abs) && statSync(abs).isFile()) {
      seenFiles.add(p);
      scanFiles.push({ abs, rel: p, isTest: isTestFilePath(p) });
    }
  }

  const symbolList = [...symbols.entries()]
    .sort((a, b) => Number(b[1].exported) - Number(a[1].exported));
  const symbolRegexes = symbolList.map(([name, info]) => ({
    name,
    originFile: info.file,
    exported: info.exported,
    re: new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`),
  }));

  for (const { name } of symbolRegexes) {
    callerMap[name] = [];
    testRefs.set(name, 0);
  }

  for (const file of scanFiles) {
    let st;
    try {
      st = statSync(file.abs);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size > 512 * 1024) continue;
    let text;
    try {
      const buf = readFileSync(file.abs);
      if (isBinaryBuffer(buf)) continue;
      text = buf.toString("utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (const sym of symbolRegexes) {
      if (!sym.re.test(text)) continue;
      if (file.isTest) {
        testRefs.set(sym.name, (testRefs.get(sym.name) ?? 0) + 1);
        continue;
      }
      if (file.rel === sym.originFile) continue;
      for (let idx = 0; idx < lines.length; idx += 1) {
        if (callerMap[sym.name].length >= 6) break;
        if (sym.re.test(lines[idx])) {
          const snippet = lines[idx].trim();
          callerMap[sym.name].push({
            location: `${file.rel}:${idx + 1}`,
            snippet: snippet.length > 110 ? `${snippet.slice(0, 107)}...` : snippet,
            changed_file: changedSet.has(file.rel),
          });
        }
      }
    }
  }

  // Prune empty caller arrays from callerMap.
  const compactCallers = {};
  for (const [name, list] of Object.entries(callerMap)) {
    if (list.length > 0) compactCallers[name] = list;
  }
  return { callers: compactCallers, testRefs };
}

// ---------------------------------------------------------------- static smoke checks

export function analyzeStaticSmoke(cwd, entries, testRefs, callers = {}) {
  const warnings = [];
  const seen = new Set();
  const push = (rule, file, line, message) => {
    const key = `${rule}:${file}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push({ rule, file, line, message });
  };
  const hasChangedTests = entries.some((e) => isTestFilePath(e.path));

  for (const entry of entries) {
    if (entry.binary || entry.status === "deleted" || isTestFilePath(entry.path)) continue;
    const ext = extname(entry.path).toLowerCase();
    if (![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) continue;

    const abs = join(cwd, entry.path);
    const fullText = existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, "utf8") : "";
    const hasClearInterval = /\bclearInterval\b/.test(fullText);
    const hasListenerCleanup = /\b(removeEventListener|AbortController|signal\b|off\s*\(|dispose\b)/.test(fullText);

    // Track exports present in deleted lines so edits to existing exports are not misclassified as brand-new exports.
    const removedExports = new Set();
    for (const dLine of String(entry.diff ?? "").split("\n")) {
      if (!dLine.startsWith("-") || dLine.startsWith("---")) continue;
      const rmExp = /^-\s*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
        dLine,
      );
      if (rmExp) removedExports.add(rmExp[2]);
    }

    const addedLines = (entry.hunks ?? []).flatMap((h) => h.addedLines ?? []);
    for (const { line, text } of addedLines) {
      const trimmed = text.trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
        continue;
      }

      // 1. Newly added runtime public export without a test reference
      const expMatch = /^\s*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
        text,
      );
      if (expMatch && expMatch[2].length >= 3) {
        const symName = expMatch[2];
        const coveredViaChangedCaller =
          hasChangedTests && (callers[symName] ?? []).some((c) => c.changed_file);
        if (!removedExports.has(symName) && (testRefs.get(symName) ?? 0) === 0 && !coveredViaChangedCaller) {
          push(
            "missing-test-for-export",
            entry.path,
            line,
            `new public export "${symName}" has no reference in package test files`,
          );
        }
      }

      // 2. Uncleaned setInterval or addEventListener
      if (/\bsetInterval\s*\(/.test(trimmed) && !hasClearInterval) {
        push(
          "uncleaned-timer",
          entry.path,
          line,
          "setInterval() added without matching clearInterval() in file",
        );
      }
      if (/\.addEventListener\s*\(/.test(trimmed) && !hasListenerCleanup) {
        push(
          "uncleaned-listener",
          entry.path,
          line,
          "addEventListener() added without removeEventListener/AbortSignal cleanup in file",
        );
      }

      // 3. Leftover debug logs / debugger
      if (/\bconsole\.(log|debug)\s*\(/.test(trimmed) || /(^|[;\s])debugger\b/.test(trimmed)) {
        push(
          "debug-statement",
          entry.path,
          line,
          "debug statement (console.log/console.debug/debugger) in non-test source",
        );
      }

      // 4. Empty catch block (silently swallowed error without comment)
      if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(trimmed)) {
        push(
          "empty-catch",
          entry.path,
          line,
          "empty catch block swallows errors silently",
        );
      }

      // 5. Unsafe template interpolation of raw variable in RangeError/TypeError validation guards
      const errInterp = /\bthrow\s+new\s+(?:RangeError|TypeError)\s*\(\s*`[^`]*\$\{\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\}[^`]*`/.exec(
        trimmed,
      );
      if (errInterp) {
        push(
          "unsafe-error-interpolation",
          entry.path,
          line,
          `template interpolation "\${${errInterp[1]}}" inside thrown RangeError/TypeError throws TypeError on Symbol or Object.create(null)`,
        );
      }
    }
  }

  return warnings;
}

// ---------------------------------------------------------------- evidence inspection

function inspectEvidence(cwd, evidencePaths) {
  return (evidencePaths ?? []).map((raw) => {
    const abs = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);
    const rel = normalizeRelPath(abs, cwd);
    if (!existsSync(abs)) {
      return { path: rel, exists: false, bytes: 0, excerpt: null };
    }
    const st = statSync(abs);
    let excerpt = null;
    if (st.isFile() && st.size > 0 && st.size <= 32 * 1024) {
      const buf = readFileSync(abs);
      if (!isBinaryBuffer(buf)) {
        const lines = buf.toString("utf8").replace(/\r\n/g, "\n").split("\n").slice(0, 10);
        excerpt = lines.join("\n").trim();
      }
    }
    return { path: rel, exists: true, bytes: st.size, excerpt };
  });
}

// ---------------------------------------------------------------- main runner

export function runPack(options = {}) {
  const cwd = resolve(options.cwd ?? process.cwd());
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    throw new Error(`working directory does not exist or is not a directory: ${cwd}`);
  }

  const collected = collectDiff(cwd, options);
  const allCandidatePaths = [
    ...new Set([...collected.rawEntries.map((e) => e.path), ...collected.explicitFiles]),
  ].sort();

  // Gate 1: R3 Sensitive-File Lock (runs BEFORE filtering excluded paths or running checks).
  const sensitiveHits = allCandidatePaths.map((p) => matchSensitivePath(p)).filter(Boolean);
  if (sensitiveHits.length > 0 && !options.approveR3) {
    return {
      blocked: true,
      exit_code: 2,
      block_reason: "R3_LOCK",
      message:
        `BLOCKED [R3]: unapproved modification/target of sensitive file(s): ` +
        sensitiveHits.map((s) => `${s.path} (${s.reason})`).join(", "),
      sensitive_files: sensitiveHits,
      out_of_scope_files: [],
    };
  }

  // Gate 2: Allowed-scope enforcement (--allow).
  if (options.allow && options.allow.length > 0) {
    const outOfScope = allCandidatePaths.filter((p) => !isPathAllowed(p, options.allow));
    if (outOfScope.length > 0) {
      return {
        blocked: true,
        exit_code: 2,
        block_reason: "OUT_OF_SCOPE",
        message: `BLOCKED [SCOPE]: changed/targeted file(s) outside --allow (${options.allow.join(", ")}): ${outOfScope.join(", ")}`,
        sensitive_files: sensitiveHits,
        out_of_scope_files: outOfScope,
      };
    }
  }

  // Separate excluded artifacts (lockfiles, dist, attached evidence files) from reviewable diff entries.
  const evidenceRelSet = new Set(
    (options.evidence ?? []).map((ev) => normalizeRelPath(ev, cwd)).filter(Boolean),
  );
  const excludedFiles = [];
  const entries = [];
  for (const e of collected.rawEntries) {
    if (evidenceRelSet.has(e.path)) {
      continue;
    }
    if (isExcludedDiffPath(e.path)) {
      excludedFiles.push(e.path);
    } else {
      entries.push(e);
    }
  }

  const changedPaths = entries.map((e) => e.path);
  const classification = classifyRisk(changedPaths.length > 0 ? changedPaths : allCandidatePaths, {
    approveR3: Boolean(options.approveR3),
  });

  // Batched verification checks (explicit --check overrides auto-detection).
  const autoChecks = detectProjectChecks(cwd, changedPaths);
  const checkSpecs =
    options.checks && options.checks.length > 0
      ? options.checks.map((cmd, idx) => ({
          kind: `check-${idx + 1}`,
          command: cmd,
          cwd: ".",
          source: "cli",
        }))
      : autoChecks.detected;

  const checkResults = [];
  let checksSkipped = Boolean(options.skipChecks);
  if (!checksSkipped && checkSpecs.length > 0) {
    for (const spec of checkSpecs) {
      checkResults.push(runCheckCommand(spec, cwd));
    }
  } else if (checkSpecs.length === 0) {
    checksSkipped = true;
  }

  const checksPassed = checkResults.every((r) => r.ok);

  // Direct callers + static smoke warnings.
  const symbols = extractChangedSymbols(entries);
  const { callers, testRefs } = findDirectCallers(cwd, entries, symbols);
  const smokeWarnings = analyzeStaticSmoke(cwd, entries, testRefs, callers);

  // Cross-harness verify-* skill scan + evidence + Phase 3 hints.
  const verifySkills = scanVerifySkills(cwd, changedPaths);
  const evidence = inspectEvidence(cwd, options.evidence);

  // Detect repeated smoke defect classes across multiple locations.
  const ruleCounts = new Map();
  for (const w of smokeWarnings) {
    ruleCounts.set(w.rule, (ruleCounts.get(w.rule) ?? 0) + 1);
  }
  const repeatDefects = [
    ...new Set([
      ...(options.repeatDefects ?? []),
      ...[...ruleCounts.entries()].filter(([, n]) => n >= 2).map(([r]) => r),
    ]),
  ];
  const hints = buildPhase3Hints({
    checks: autoChecks,
    verifySkills,
    changedFiles: changedPaths,
    repeatDefects,
  });

  // Optionally save checkpoint snapshot for subsequent --mode rereview --state <file>.
  let checkpointSaved = null;
  if (options.saveCheckpoint) {
    const cpAbs = resolve(cwd, options.saveCheckpoint);
    const trackFiles = changedPaths.length > 0 ? changedPaths : allCandidatePaths;
    saveStateSnapshot(cpAbs, cwd, trackFiles.length > 0 ? trackFiles : null);
    checkpointSaved = cpAbs;
  }

  return {
    blocked: false,
    exit_code: checksPassed ? 0 : 1,
    cwd,
    mode: options.mode ?? "initial",
    diff_source: collected.diff_source,
    findings: options.findings ?? null,
    classification,
    excluded_files: excludedFiles,
    files: entries.map((e) => ({
      path: e.path,
      status: e.status,
      binary: e.binary,
      added: e.added,
      deleted: e.deleted,
      hunk_ranges: (e.hunks ?? []).map((h) => `${h.newStart}-${Math.max(h.newStart, h.newStart + h.newCount - 1)}`),
      diff: e.diff,
    })),
    checks: {
      skipped: checksSkipped,
      all_passed: checksPassed,
      fallback: checkSpecs.length === 0,
      results: checkResults,
    },
    smoke_warnings: smokeWarnings,
    callers,
    verify_skills: verifySkills,
    evidence,
    hints,
    checkpoint_saved: checkpointSaved,
  };
}

// ---------------------------------------------------------------- packet formatter

export function formatReviewPacket(result, maxDiffLines = 400) {
  const lines = [];
  const totalAdded = result.files.reduce((acc, f) => acc + f.added, 0);
  const totalDeleted = result.files.reduce((acc, f) => acc + f.deleted, 0);
  const c = result.classification;

  lines.push(`# hstack Review Packet (${result.mode})`);
  lines.push(
    `- Risk: ${c.risk} | Review effort: ${c.review_effort} | Source: ${result.diff_source} | Files: ${result.files.length} (+${totalAdded}/-${totalDeleted})`,
  );
  if (result.findings) {
    lines.push(`- Findings under re-review: ${result.findings}`);
  }
  if (result.excluded_files.length > 0) {
    lines.push(`- Excluded artifacts (${result.excluded_files.length}): ${result.excluded_files.join(", ")}`);
  }

  // Verification checks
  lines.push("");
  lines.push("## Verification");
  if (result.checks.results.length === 0) {
    lines.push(
      result.checks.fallback
        ? "- Skipped (no test/typecheck/lint commands detected; graceful fallback)"
        : "- Skipped (--skip-checks)",
    );
  } else {
    for (const r of result.checks.results) {
      const where = r.cwd && r.cwd !== "." ? ` [cwd=${r.cwd}]` : "";
      if (r.ok) {
        lines.push(`- PASS (exit 0, ${r.duration_ms}ms)${where}: \`${r.command}\` -> ${r.summary}`);
      } else {
        lines.push(`- FAIL (exit ${r.exit_code}, ${r.duration_ms}ms)${where}: \`${r.command}\``);
        if (r.summary) {
          lines.push("```text");
          lines.push(r.summary);
          lines.push("```");
        }
      }
    }
  }

  // Static smoke warnings (omit section if clean to save tokens)
  if (result.smoke_warnings.length > 0) {
    lines.push("");
    lines.push("## Static Smoke Warnings");
    for (const w of result.smoke_warnings) {
      lines.push(`- [${w.rule}] ${w.file}:${w.line} — ${w.message}`);
    }
  }

  // Diffstat + compact unified diff
  lines.push("");
  lines.push("## Diffstat");
  if (result.files.length === 0) {
    lines.push("- No changes detected.");
  } else {
    for (const f of result.files) {
      const ranges = f.hunk_ranges.length > 0 ? ` (lines ${f.hunk_ranges.join(", ")})` : "";
      lines.push(`- ${f.path} [${f.status}]: +${f.added}/-${f.deleted}${ranges}`);
    }
  }

  if (result.files.length > 0) {
    lines.push("");
    lines.push("## Compact Unified Diff");
    let usedLines = 0;
    let truncatedFiles = [];
    lines.push("```diff");
    for (const f of result.files) {
      if (!f.diff) continue;
      const dLines = f.diff.split("\n");
      if (usedLines + dLines.length <= maxDiffLines) {
        lines.push(f.diff);
        usedLines += dLines.length;
      } else {
        const remaining = maxDiffLines - usedLines;
        if (remaining > 8) {
          lines.push(...dLines.slice(0, remaining - 1));
          lines.push(`... [truncated ${dLines.length - (remaining - 1)} lines in ${f.path}]`);
          usedLines = maxDiffLines;
        }
        truncatedFiles.push(f.path);
      }
    }
    lines.push("```");
    if (truncatedFiles.length > 0) {
      lines.push(`Note: diff budget (${maxDiffLines} lines) reached; inspect truncated file(s) by hunk if needed: ${truncatedFiles.join(", ")}`);
    }
  }

  // Direct callers
  const callerEntries = Object.entries(result.callers);
  if (callerEntries.length > 0) {
    lines.push("");
    lines.push("## Direct Callers");
    for (const [sym, sites] of callerEntries.slice(0, 10)) {
      lines.push(`- \`${sym}\`: ${sites.slice(0, 4).map((s) => `${s.location} (\`${s.snippet}\`)`).join(" ; ")}`);
    }
  }

  // Verification skills & evidence
  if (result.verify_skills.length > 0 || result.evidence.length > 0 || result.hints.length > 0) {
    lines.push("");
    lines.push("## Verification Skills & Evidence");
    for (const v of result.verify_skills) {
      const feats = v.matched_features.length > 0 ? v.matched_features : v.features;
      lines.push(
        `- Skill \`${v.name}\` (${v.harness_dir}): \`${v.skill_md ?? v.skill_dir}\`` +
          (v.sections.length > 0 ? ` [${v.sections.join(" -> ")}]` : "") +
          (feats.length > 0 ? ` | features: ${feats.map((f) => `\`${f}\``).join(", ")}` : "") +
          (v.helpers.length > 0 ? ` | helpers: ${v.helpers.map((h) => `\`${h}\``).join(", ")}` : ""),
      );
    }
    for (const ev of result.evidence) {
      if (ev.exists) {
        lines.push(`- Evidence \`${ev.path}\` (${ev.bytes} bytes)`);
        if (ev.excerpt) {
          lines.push("```text");
          lines.push(ev.excerpt);
          lines.push("```");
        }
      } else {
        lines.push(`- Evidence \`${ev.path}\` (MISSING)`);
      }
    }
    for (const h of result.hints) {
      lines.push(`- Hint (${h.skill}): ${h.reason}`);
    }
  }

  if (result.checkpoint_saved) {
    lines.push("");
    lines.push(`- Checkpoint saved: \`${result.checkpoint_saved}\``);
  }

  return lines.join("\n") + "\n";
}

export function formatPackShortSummary(result, packetPath) {
  const totalAdded = result.files.reduce((acc, f) => acc + f.added, 0);
  const totalDeleted = result.files.reduce((acc, f) => acc + f.deleted, 0);
  const c = result.classification;
  const lines = [];
  lines.push(
    `PACK      | mode=${result.mode} | risk=${c.risk} | review=${c.review_effort} | files=${result.files.length} (+${totalAdded}/-${totalDeleted}) | checks=${result.checks.all_passed ? "PASS" : "FAIL"} | smoke=${result.smoke_warnings.length}`,
  );
  lines.push(`PACKET    | ${packetPath}`);
  if (result.checkpoint_saved) {
    lines.push(`CHECKPOINT| ${result.checkpoint_saved}`);
  }
  for (const r of result.checks.results) {
    lines.push(
      `CHECK     | ${r.ok ? "PASS" : `FAIL (exit ${r.exit_code})`} (${r.duration_ms}ms) ${r.command}${r.ok ? ` -> ${r.summary}` : ""}`,
    );
    if (!r.ok && r.summary) {
      lines.push(r.summary);
    }
  }
  for (const w of result.smoke_warnings) {
    lines.push(`SMOKE     | [${w.rule}] ${w.file}:${w.line} — ${w.message}`);
  }
  for (const v of result.verify_skills) {
    lines.push(`VERIFY    | ${v.name} (${v.harness_dir}) -> ${v.skill_md ?? v.skill_dir}`);
  }
  for (const h of result.hints) {
    lines.push(`HINT      | ${h.skill}: ${h.reason}`);
  }
  return lines.join("\n") + "\n";
}

export function main(argv, out = process.stdout, err = process.stderr) {
  try {
    const opts = parsePackArgs(argv);
    if (opts.help) {
      out.write(`${USAGE}\n`);
      return 0;
    }
    const result = runPack(opts);
    if (result.blocked) {
      err.write(`hstack-pack: ${result.message}\n`);
      if (opts.format === "json") {
        out.write(JSON.stringify(result, null, 2) + "\n");
      }
      return 2;
    }
    const formatted =
      opts.format === "json"
        ? JSON.stringify(result, null, 2) + "\n"
        : formatReviewPacket(result, opts.maxDiffLines);
    if (opts.outFile) {
      const outAbs = resolve(opts.cwd ?? process.cwd(), opts.outFile);
      mkdirSync(dirname(outAbs), { recursive: true });
      writeFileSync(outAbs, formatted, "utf8");
      if (opts.format === "json") {
        out.write(JSON.stringify({ ...result, packet_path: outAbs }, null, 2) + "\n");
      } else {
        out.write(formatPackShortSummary(result, outAbs));
      }
    } else {
      out.write(formatted);
    }
    return result.exit_code;
  } catch (error) {
    if (error instanceof UsageError) {
      err.write(`hstack-pack: ${error.message}\n${USAGE}\n`);
    } else {
      err.write(`hstack-pack: ${error.message}\n`);
    }
    return 1;
  }
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return nativeRealpathSync(process.argv[1]) === nativeRealpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) process.exitCode = main(process.argv.slice(2));
