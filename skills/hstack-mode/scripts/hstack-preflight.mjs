#!/usr/bin/env node
// Deterministic task-start preflight for hstack:mode (0 LLM tokens).
// Reads machine-local model sheet, classifies R0-R3 risk & R3 sensitive files,
// auto-detects project test/typecheck/lint commands, and scans cross-harness verify-* skills.
//
// Exit codes:
//   0: ok (no unapproved R3 block, or --no-gate)
//   1: usage or IO error
//   2: R3 sensitive-file lock triggered without --approve-r3
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPhase3Hints,
  classifyRisk,
  detectGitRoot,
  detectProjectChecks,
  loadLocalSheet,
  nativeRealpathSync,
  normalizeRelPath,
  saveStateSnapshot,
  scanVerifySkills,
} from "./hstack-common.mjs";

const USAGE = `usage: hstack-preflight.mjs [--cwd <dir>] [--files <path[,path...]>] [--sheet <path>]
                         [--risk <R0|R1|R2|R3>] [--approve-r3] [--no-gate]
                         [--save-state <file>] [--format <summary|json>] [file ...]`;

class UsageError extends Error {}

function splitListArg(raw) {
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parsePreflightArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    files: [],
    sheet: null,
    risk: null,
    approveR3: false,
    noGate: false,
    saveState: null,
    format: "summary",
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
    if (arg === "--no-gate") {
      opts.noGate = true;
      continue;
    }
    if (arg === "--cwd" || arg === "--sheet" || arg === "--risk" || arg === "--save-state" || arg === "--format") {
      if (i + 1 >= argv.length) throw new UsageError(`${arg} requires a value`);
      const val = argv[(i += 1)];
      if (!val) throw new UsageError(`${arg} cannot be empty`);
      if (arg === "--cwd") opts.cwd = val;
      else if (arg === "--sheet") opts.sheet = val;
      else if (arg === "--risk") {
        const up = val.toUpperCase();
        if (!["R0", "R1", "R2", "R3"].includes(up)) {
          throw new UsageError(`invalid --risk "${val}" (expected R0, R1, R2, or R3)`);
        }
        opts.risk = up;
      } else if (arg === "--save-state") opts.saveState = val;
      else if (arg === "--format") {
        if (!["summary", "json"].includes(val)) {
          throw new UsageError(`invalid --format "${val}" (expected summary or json)`);
        }
        opts.format = val;
      }
      continue;
    }
    if (arg === "--files") {
      if (i + 1 >= argv.length) throw new UsageError("--files requires a value");
      opts.files.push(...splitListArg(argv[(i += 1)]));
      continue;
    }
    if (arg.startsWith("--")) {
      throw new UsageError(`unknown flag ${arg}`);
    }
    opts.files.push(...splitListArg(arg));
  }
  return opts;
}

function getGitDirtyFiles(cwd) {
  const res = spawnSync("git", ["-C", cwd, "status", "--porcelain=v1", "-z"], {
    encoding: "utf8",
    timeout: 5000,
  });
  if (res.status !== 0 || !res.stdout) return [];
  const entries = res.stdout.split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < entries.length; i += 1) {
    const ent = entries[i];
    if (ent.length < 4) continue;
    const status = ent.slice(0, 2);
    const p = ent.slice(3);
    if (status.includes("R") || status.includes("C")) {
      // Rename/copy emits new path then old path in -z output.
      if (p) paths.push(p);
      i += 1;
    } else if (p) {
      paths.push(p);
    }
  }
  return paths;
}

export function runPreflight(options = {}, env = process.env) {
  const cwd = resolve(options.cwd ?? process.cwd());
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    throw new Error(`working directory does not exist or is not a directory: ${cwd}`);
  }

  const gitRoot = detectGitRoot(cwd);
  let targetFiles = (options.files ?? []).map((f) => normalizeRelPath(f, cwd)).filter(Boolean);
  if (targetFiles.length === 0 && gitRoot) {
    targetFiles = getGitDirtyFiles(cwd).map((f) => normalizeRelPath(f, cwd)).filter(Boolean);
  }
  targetFiles = [...new Set(targetFiles)].sort();

  const classification = classifyRisk(targetFiles, {
    approveR3: Boolean(options.approveR3),
    riskOverride: options.risk ?? null,
  });
  const sheet = loadLocalSheet({ sheetPath: options.sheet ?? null, env });
  const checks = detectProjectChecks(cwd, targetFiles);
  const verifySkills = scanVerifySkills(cwd, targetFiles);
  const hints = buildPhase3Hints({
    checks,
    verifySkills,
    changedFiles: targetFiles,
  });

  let stateSaved = null;
  if (options.saveState) {
    const stateAbs = resolve(cwd, options.saveState);
    saveStateSnapshot(stateAbs, cwd, targetFiles.length > 0 ? targetFiles : null);
    stateSaved = stateAbs;
  }

  return {
    cwd,
    is_git: Boolean(gitRoot),
    git_root: gitRoot,
    target_files: targetFiles,
    classification,
    sheet,
    checks,
    verify_skills: verifySkills,
    hints,
    state_saved: stateSaved,
  };
}

export function formatPreflightSummary(result) {
  const c = result.classification;
  const lines = [];
  lines.push(
    `PREFLIGHT | risk=${c.risk} | approval_required=${c.approval_required} | fast_path=${c.fast_path} | executor=${c.executor} | review=${c.review_required ? c.review_effort : c.review_effort}`,
  );
  if (c.reasons.length > 0) {
    lines.push(`REASON    | ${c.reasons.join("; ")}`);
  }
  if (c.sensitive_files.length > 0) {
    lines.push(
      `R3_LOCK   | ${c.sensitive_files.map((s) => `${s.path} (${s.reason})`).join(", ")}`,
    );
  }
  if (result.sheet.present) {
    const roleStr = Object.entries(result.sheet.roles)
      .map(([k, v]) => `${k}=${v}`)
      .join(" | ");
    lines.push(
      `SHEET     | ${result.sheet.path}${result.sheet.budget ? ` [budget=${result.sheet.budget}]` : ""} :: ${roleStr || "(no roles)"}`,
    );
  } else if (result.sheet.status === "error") {
    lines.push(`SHEET     | ERROR: ${result.sheet.error}`);
  } else {
    lines.push(`SHEET     | missing (${result.sheet.path ?? "unresolved"})`);
  }

  if (result.checks.detected.length > 0) {
    lines.push(
      `CHECKS    | ${result.checks.detected.map((ch) => `[${ch.kind}${ch.cwd !== "." ? `@${ch.cwd}` : ""}] ${ch.command}`).join(" ; ")}`,
    );
  } else {
    lines.push("CHECKS    | none detected (graceful fallback)");
  }

  if (result.verify_skills.length > 0) {
    for (const v of result.verify_skills) {
      const feats = v.matched_features.length > 0 ? v.matched_features : v.features;
      lines.push(
        `VERIFY    | ${v.name} (${v.harness_dir}) -> ${v.skill_md ?? v.skill_dir}` +
          (feats.length > 0 ? ` | features: ${feats.join(", ")}` : "") +
          (v.helpers.length > 0 ? ` | helpers: ${v.helpers.join(", ")}` : "") +
          (v.drift_candidates.length > 0 ? ` | DRIFT: ${v.drift_candidates.join(", ")}` : ""),
      );
    }
  } else {
    lines.push("VERIFY    | none");
  }

  for (const h of result.hints) {
    lines.push(`HINT      | ${h.skill} (${h.path}): ${h.reason}`);
  }
  if (result.state_saved) {
    lines.push(`STATE     | saved baseline snapshot to ${result.state_saved}`);
  }
  return lines.join("\n") + "\n";
}

export function main(argv, out = process.stdout, err = process.stderr, env = process.env) {
  try {
    const opts = parsePreflightArgs(argv);
    if (opts.help) {
      out.write(`${USAGE}\n`);
      return 0;
    }
    const result = runPreflight(opts, env);
    if (opts.format === "json") {
      out.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      out.write(formatPreflightSummary(result));
    }
    if (result.classification.approval_required && !opts.noGate) {
      err.write(
        `hstack-preflight: BLOCKED [R3] explicit user approval required before modifying sensitive file(s): ` +
          `${result.classification.sensitive_files.map((s) => s.path).join(", ")}\n`,
      );
      return 2;
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      err.write(`hstack-preflight: ${error.message}\n${USAGE}\n`);
    } else {
      err.write(`hstack-preflight: ${error.message}\n`);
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
