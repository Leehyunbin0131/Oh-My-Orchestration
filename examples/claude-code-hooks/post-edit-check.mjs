#!/usr/bin/env node
// Optional Claude Code PostToolUse incremental check for hstack.
// Self-contained pure Node.js ESM so it can be copied directly into .claude/hooks/.
//
// Runs a fast file-scoped syntax/lint/type check immediately after Write/Edit.
// Silent on success (0 bytes output, exit 0); emits concise stderr feedback ONLY on error (exit 2).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const nativeRealpathSync = realpathSync.native ?? realpathSync;
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

function findNearestUp(startDir, names, maxDepth = 6) {
  let cur = resolve(startDir);
  for (let i = 0; i < maxDepth; i += 1) {
    for (const name of names) {
      const candidate = join(cur, name);
      if (existsSync(candidate)) return { dir: cur, path: candidate, name };
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function commandExists(cmd) {
  const res = spawnSync("sh", ["-c", `command -v ${cmd} >/dev/null 2>&1`], { timeout: 2000 });
  return res.status === 0;
}

function shellQuote(arg) {
  return `'${String(arg).replace(/'/g, "'\\''")}'`;
}

// HSTACK_<name>, falling back to the pre-rename OMO_<name> so existing setups keep working.
function readEnv(env, name) {
  return env[`HSTACK_${name}`] ?? env[`OMO_${name}`];
}

export function selectIncrementalCheck(filePath, cwd, env = process.env) {
  const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(cwd, filePath);
  if (!existsSync(abs) || !statSync(abs).isFile()) return null;

  const customCmd = readEnv(env, "POST_EDIT_CMD");
  if (customCmd && customCmd.trim()) {
    return {
      kind: "custom",
      cwd: resolve(cwd),
      file: abs,
      shell: true,
      cmd: customCmd.replace(/\{file\}/g, shellQuote(abs)),
    };
  }

  const ext = extname(abs).toLowerCase();
  const fileDir = dirname(abs);

  // Biome (fast single-file lint/format check) when configured locally
  if ([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json"].includes(ext)) {
    const biomeCfg = findNearestUp(fileDir, ["biome.json", "biome.jsonc"]);
    const biomeBin = biomeCfg ? findNearestUp(fileDir, ["node_modules/.bin/biome"]) : null;
    if (biomeCfg && biomeBin) {
      return { kind: "biome", cwd: biomeCfg.dir, file: abs, bin: biomeBin.path, args: ["check", abs] };
    }
  }

  // JavaScript ESM/CJS syntax check via node --check
  if ([".js", ".mjs", ".cjs"].includes(ext)) {
    return { kind: "node-syntax", cwd: fileDir, file: abs, bin: process.execPath, args: ["--check", abs] };
  }

  // TypeScript incremental noEmit check if local tsc + tsconfig exist
  if ([".ts", ".tsx"].includes(ext)) {
    const tsCfg = findNearestUp(fileDir, ["tsconfig.build.json", "tsconfig.json"]);
    const tscBin = tsCfg ? findNearestUp(fileDir, ["node_modules/.bin/tsc"]) : null;
    if (tsCfg && tscBin) {
      return {
        kind: "tsc",
        cwd: tsCfg.dir,
        file: abs,
        bin: tscBin.path,
        args: ["--noEmit", "-p", tsCfg.name],
      };
    }
  }

  // Python fast syntax/lint check
  if (ext === ".py") {
    if (commandExists("ruff")) {
      return { kind: "ruff", cwd: fileDir, file: abs, bin: "ruff", args: ["check", abs] };
    }
    if (commandExists("python3")) {
      return { kind: "py-compile", cwd: fileDir, file: abs, bin: "python3", args: ["-m", "py_compile", abs] };
    }
  }

  // Shell syntax check
  if (ext === ".sh") {
    return { kind: "bash-syntax", cwd: fileDir, file: abs, bin: "bash", args: ["-n", abs] };
  }

  return null;
}

function compactErrorOutput(text, maxLines = 25) {
  const lines = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim() !== "");
  if (lines.length <= maxLines) return lines.join("\n");
  return [...lines.slice(0, maxLines), `... (${lines.length - maxLines} more lines omitted)`].join("\n");
}

export function evaluatePostToolUse(payload, env = process.env) {
  if (!payload || typeof payload !== "object") {
    return { ok: true, exitCode: 0, stderr: "" };
  }
  const toolName = String(payload.tool_name ?? payload.toolName ?? "").trim();
  if (!WRITE_TOOLS.has(toolName)) {
    return { ok: true, exitCode: 0, stderr: "" };
  }
  const toolInput = payload.tool_input ?? payload.toolInput ?? {};
  const cwd = payload.cwd ? resolve(String(payload.cwd)) : process.cwd();
  const target =
    typeof toolInput.file_path === "string"
      ? toolInput.file_path.trim()
      : typeof toolInput.path === "string"
        ? toolInput.path.trim()
        : "";
  if (!target) {
    return { ok: true, exitCode: 0, stderr: "" };
  }

  const check = selectIncrementalCheck(target, cwd, env);
  if (!check) {
    return { ok: true, exitCode: 0, stderr: "" };
  }

  const res = check.shell
    ? spawnSync("sh", ["-c", check.cmd], { cwd: check.cwd, encoding: "utf8", timeout: 30_000 })
    : spawnSync(check.bin, check.args, { cwd: check.cwd, encoding: "utf8", timeout: 30_000 });

  if (res.status === 0 && !res.error) {
    return { ok: true, exitCode: 0, stderr: "" };
  }
  const combined = `${res.error ? `${res.error.message}\n` : ""}${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  const body = compactErrorOutput(combined);
  return {
    ok: false,
    exitCode: 2,
    kind: check.kind,
    stderr: `post-edit-check [${check.kind}] failed on ${target}:\n${body}\n`,
  };
}

export function runPostHookFromText(stdinText, err = process.stderr, env = process.env) {
  const trimmed = String(stdinText ?? "").trim();
  if (!trimmed) return 0;
  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return 0;
  }
  const res = evaluatePostToolUse(payload, env);
  if (!res.ok) {
    err.write(res.stderr);
    return res.exitCode;
  }
  return 0;
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return nativeRealpathSync(process.argv[1]) === nativeRealpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const stdin = readFileSync(0, "utf8");
  process.exitCode = runPostHookFromText(stdin, process.stderr, process.env);
}
