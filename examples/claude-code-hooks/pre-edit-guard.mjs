#!/usr/bin/env node
// Claude Code PreToolUse hard guardrail for hstack (0 LLM tokens).
// Self-contained pure Node.js ESM so it can be copied directly into .claude/hooks/.
//
// Enforces:
//   1. R3 Sensitive-File Lock: blocks edits/mutating commands targeting .env*,
//      DB migrations (*.sql, migrations/), CI workflows, Dockerfile/terraform/deploy,
//      and private keys unless HSTACK_APPROVE_R3=1.
//   2. Read-Only Role Lock: blocks write tools and mutating Bash commands when
//      HSTACK_ROLE is reviewer/scout/architect/readonly (or HSTACK_READONLY=1).
//   3. Large File Full-Read Guard: blocks unbounded Read on files >400 lines
//      (override via HSTACK_MAX_UNBOUNDED_READ_LINES) so agents use Grep + offset/limit.
//
// Exit codes:
//   0: allow tool call
//   2: block tool call (stderr message is shown to the agent)
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const nativeRealpathSync = realpathSync.native ?? realpathSync;

const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const READONLY_ROLES = new Set(["reviewer", "scout", "architect", "readonly", "read-only"]);

export const SENSITIVE_RULES = [
  {
    id: "env",
    reason: "environment secret file (.env*)",
    test: (p) => {
      const base = basename(p);
      return base === ".env" || base.startsWith(".env.");
    },
  },
  {
    id: "migration",
    reason: "database migration or SQL schema file",
    test: (p) =>
      /(^|\/)(migrations?|prisma\/migrations|drizzle)(\/|$)/i.test(p) || /\.sql$/i.test(p),
  },
  {
    id: "ci-workflow",
    reason: "CI/CD workflow configuration",
    test: (p) =>
      /(^|\/)\.github\/workflows\//i.test(p) ||
      /(^|\/)\.gitlab-ci\.ya?ml$/i.test(p) ||
      /(^|\/)\.circleci\/config\.ya?ml$/i.test(p) ||
      /(^|\/)(Jenkinsfile|azure-pipelines\.ya?ml|bitbucket-pipelines\.ya?ml)$/i.test(p),
  },
  {
    id: "deploy-infra",
    reason: "container, infrastructure, or deployment configuration",
    test: (p) => {
      const base = basename(p);
      return (
        /^Dockerfile(\..+)?$/i.test(base) ||
        /^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(base) ||
        /(^|\/)(terraform|k8s|kubernetes|helm|deploy)(\/|$)/i.test(p) ||
        /\.(tf|tfvars)$/i.test(base)
      );
    },
  },
  {
    id: "secret-key",
    reason: "private key or secret material",
    test: (p) => {
      const base = basename(p);
      return (
        /(^|\/)secrets?(\/|$)/i.test(p) ||
        /\.(pem|key|p12|pfx|jks)$/i.test(base) ||
        /^id_(rsa|ed25519|ecdsa)(\.pub)?$/i.test(base)
      );
    },
  },
];

function toPosix(p) {
  return String(p ?? "").replace(/\\/g, "/");
}

function normalizePathForMatch(rawPath, cwd) {
  const s = String(rawPath ?? "").trim();
  if (!s) return "";
  if (cwd && isAbsolute(s)) {
    const rel = toPosix(relative(resolve(cwd), resolve(s)));
    if (rel && !rel.startsWith("../") && rel !== "..") return rel.replace(/^\.\//, "");
  }
  return toPosix(s).replace(/^\.\//, "");
}

export function matchSensitivePath(filePath, cwd = null) {
  const p = normalizePathForMatch(filePath, cwd);
  if (!p) return null;
  for (const rule of SENSITIVE_RULES) {
    if (rule.test(p)) return { path: p, rule: rule.id, reason: rule.reason };
  }
  return null;
}

function extractFilePaths(toolInput) {
  if (!toolInput || typeof toolInput !== "object") return [];
  const out = [];
  for (const key of ["file_path", "path", "notebook_path", "target_file", "filename"]) {
    if (typeof toolInput[key] === "string" && toolInput[key].trim()) {
      out.push(toolInput[key].trim());
    }
  }
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (typeof edit?.file_path === "string" && edit.file_path.trim()) {
        out.push(edit.file_path.trim());
      }
    }
  }
  return [...new Set(out)];
}

function isMutatingBashCommand(cmd) {
  const s = String(cmd ?? "");
  // Shell redirection to a file (ignoring 2>&1, >/dev/null, 1>&2)
  const strippedNullRedir = s.replace(/\d*>&\d+/g, "").replace(/\d*>\s*\/dev\/null\b/g, "");
  if (/(^|[^<>])>>?(?!&)\s*[^\s&|;]+/.test(strippedNullRedir)) return true;
  if (/\b(tee|rm|mv|cp|touch|truncate|chmod|chown|install|dd|patch)\b/.test(s)) return true;
  if (/\b(sed|perl)\b[^\n;|&]*\s-i\b/.test(s)) return true;
  if (/\bgit\s+(commit|push|reset|checkout|switch|restore|apply|am|rebase|merge|cherry-pick|clean|rm|mv)\b/.test(s)) {
    return true;
  }
  if (/\b(writeFileSync|writeFile|appendFileSync|appendFile|fs\.rm|unlinkSync|open\([^)]*['"][wa])/.test(s)) {
    return true;
  }
  return false;
}

function isDestructiveGitCommand(cmd) {
  const s = String(cmd ?? "");
  return (
    /\bgit\s+push\b[^\n;|&]*(\s--force\b|\s--force-with-lease\b|\s-f\b)/.test(s) ||
    /\bgit\s+reset\s+--hard\b/.test(s) ||
    /\bgit\s+(filter-branch|filter-repo)\b/.test(s)
  );
}

function extractBashCandidateTokens(cmd) {
  const tokens = [];
  for (const m of String(cmd ?? "").matchAll(/(?:"([^"]+)"|'([^']+)'|([^\s;|&><]+))/g)) {
    const tok = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (!tok || tok.startsWith("-")) continue;
    tokens.push(tok.replace(/^["']|["']$/g, ""));
  }
  return tokens;
}

// HSTACK_<name>, falling back to the pre-rename OMO_<name> so existing setups keep working.
function readEnv(env, name) {
  return env[`HSTACK_${name}`] ?? env[`OMO_${name}`];
}

function isReadonlySession(env) {
  if (String(readEnv(env, "READONLY") ?? "").trim() === "1") return true;
  const role = String(readEnv(env, "ROLE") ?? "").trim().toLowerCase();
  return READONLY_ROLES.has(role);
}

function isR3Approved(env) {
  return String(readEnv(env, "APPROVE_R3") ?? "").trim() === "1";
}

function countFileLines(absPath) {
  const st = statSync(absPath);
  if (!st.isFile() || st.size === 0) return 0;
  // Fast scan for newlines without allocating giant line arrays.
  const buf = readFileSync(absPath);
  let lines = 1;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 0) return -1; // binary file; skip line guard
    if (buf[i] === 10) lines += 1;
  }
  if (buf[buf.length - 1] === 10) lines -= 1;
  return lines;
}

export function evaluatePreToolUse(payload, env = process.env) {
  if (!payload || typeof payload !== "object") {
    return { allow: true, exitCode: 0, message: "" };
  }

  const toolName = String(payload.tool_name ?? payload.toolName ?? "").trim();
  const toolInput = payload.tool_input ?? payload.toolInput ?? {};
  const cwd = payload.cwd ? resolve(String(payload.cwd)) : process.cwd();

  // 1. Read-only role write lock (Reviewer / Scout / Architect)
  if (isReadonlySession(env)) {
    if (WRITE_TOOLS.has(toolName)) {
      return {
        allow: false,
        exitCode: 2,
        rule: "READONLY_LOCK",
        message: `BLOCKED [READONLY]: write tool "${toolName}" is forbidden in read-only role (${readEnv(env, "ROLE") || "HSTACK_READONLY=1"}). Report findings only.`,
      };
    }
    if (toolName === "Bash") {
      const cmd = String(toolInput.command ?? "");
      if (isMutatingBashCommand(cmd)) {
        return {
          allow: false,
          exitCode: 2,
          rule: "READONLY_LOCK",
          message: `BLOCKED [READONLY]: mutating Bash command is forbidden in read-only role (${readEnv(env, "ROLE") || "HSTACK_READONLY=1"}).`,
        };
      }
    }
  }

  // 2. R3 Sensitive-File Lock on Write/Edit tools
  if (WRITE_TOOLS.has(toolName) && !isR3Approved(env)) {
    const paths = extractFilePaths(toolInput);
    for (const p of paths) {
      const hit = matchSensitivePath(p, cwd);
      if (hit) {
        return {
          allow: false,
          exitCode: 2,
          rule: "R3_LOCK",
          message:
            `BLOCKED [R3]: editing sensitive file "${hit.path}" (${hit.reason}) requires explicit user approval. ` +
            `Ask the user first; only after approval re-run with HSTACK_APPROVE_R3=1.`,
        };
      }
    }
  }

  // 3. R3 Sensitive-File & destructive git lock on Bash commands
  if (toolName === "Bash" && !isR3Approved(env)) {
    const cmd = String(toolInput.command ?? "");
    if (isDestructiveGitCommand(cmd)) {
      return {
        allow: false,
        exitCode: 2,
        rule: "R3_LOCK",
        message:
          "BLOCKED [R3]: destructive git operation (force-push / reset --hard / history rewrite) requires explicit user approval (HSTACK_APPROVE_R3=1).",
      };
    }
    if (isMutatingBashCommand(cmd)) {
      for (const tok of extractBashCandidateTokens(cmd)) {
        const hit = matchSensitivePath(tok, cwd);
        if (hit) {
          return {
            allow: false,
            exitCode: 2,
            rule: "R3_LOCK",
            message:
              `BLOCKED [R3]: mutating Bash command targets sensitive file "${hit.path}" (${hit.reason}). ` +
              `Request explicit user approval before modifying sensitive files.`,
          };
        }
      }
    }
  }

  // 4. Large-file full-read guard (>400 lines without offset/limit)
  if (toolName === "Read") {
    const maxLinesRaw = Number(readEnv(env, "MAX_UNBOUNDED_READ_LINES") ?? "400");
    const maxLines = Number.isFinite(maxLinesRaw) && maxLinesRaw > 0 ? maxLinesRaw : 400;
    const hasOffset = toolInput.offset !== undefined && toolInput.offset !== null;
    const hasLimit = toolInput.limit !== undefined && toolInput.limit !== null;
    const targetPath = typeof toolInput.file_path === "string" ? toolInput.file_path.trim() : "";

    if (!hasOffset && !hasLimit && targetPath) {
      const abs = isAbsolute(targetPath) ? resolve(targetPath) : resolve(cwd, targetPath);
      if (existsSync(abs)) {
        try {
          const lineCount = countFileLines(abs);
          if (lineCount > maxLines) {
            return {
              allow: false,
              exitCode: 2,
              rule: "LARGE_READ_GUARD",
              message:
                `BLOCKED [LARGE_READ]: "${normalizePathForMatch(abs, cwd)}" has ${lineCount} lines (>${maxLines}). ` +
                `Use Grep to locate symbols and Read with explicit offset/limit ranges instead of dumping the full file.`,
            };
          }
        } catch {
          // Ignore stat/read errors and let the tool handle missing/unreadable files.
        }
      }
    }
  }

  return { allow: true, exitCode: 0, message: "" };
}

export function runHookFromText(stdinText, err = process.stderr, env = process.env) {
  const trimmed = String(stdinText ?? "").trim();
  if (!trimmed) return 0;
  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch (error) {
    err.write(`pre-edit-guard: invalid JSON hook input: ${error.message}\n`);
    return 2;
  }
  const decision = evaluatePreToolUse(payload, env);
  if (!decision.allow) {
    err.write(`${decision.message}\n`);
    return decision.exitCode;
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
  process.exitCode = runHookFromText(stdin, process.stderr, process.env);
}
