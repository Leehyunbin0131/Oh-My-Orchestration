// Shared deterministic helpers for hstack-preflight.mjs and hstack-pack.mjs.
// Pure Node.js ESM with standard git only (zero external dependencies).
import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants as fsConstants,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";

export const nativeRealpathSync = realpathSync.native ?? realpathSync;

export const ROLES = ["architect", "builder", "visual", "reviewer"];
export const HARNESS_SKILL_DIRS = [
  ".claude/skills",
  ".agents/skills",
  ".codex/skills",
  ".kiro/skills",
];

const EXCLUDED_DIR_NAMES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "coverage",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  ".turbo",
  ".cache",
]);

const EXCLUDED_LOCKFILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "Cargo.lock",
  "poetry.lock",
  "go.sum",
  "composer.lock",
  "Gemfile.lock",
]);

const DOC_ASSET_EXTS = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".rst",
  ".adoc",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".ico",
  ".pdf",
]);

const AGENT_POLICY_BASENAMES = new Set([
  "SKILL.md",
  "models.md",
  "worker.md",
  "leaves.md",
  "BRIEF.md",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
]);

const SHARED_CONFIG_BASENAMES = new Set([
  "package.json",
  "tsconfig.json",
  "tsconfig.build.json",
  "tsconfig.base.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "biome.json",
  "biome.jsonc",
  "install.sh",
]);

// ---------------------------------------------------------------- paths

export function toPosixPath(p) {
  return String(p ?? "").replace(/\\/g, "/");
}

export function normalizeRelPath(filePath, cwd) {
  const raw = String(filePath ?? "").trim();
  if (!raw) return "";
  const abs = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);
  const rel = toPosixPath(relative(resolve(cwd), abs));
  if (rel.startsWith("../") || rel === "..") {
    return toPosixPath(raw).replace(/^\.\//, "");
  }
  return rel.replace(/^\.\//, "");
}

export function isExcludedDiffPath(relPath) {
  const p = toPosixPath(relPath).replace(/^\.\//, "");
  if (!p) return true;
  const parts = p.split("/");
  if (parts.some((seg) => EXCLUDED_DIR_NAMES.has(seg))) return true;
  const base = parts[parts.length - 1];
  if (EXCLUDED_LOCKFILES.has(base)) return true;
  if (/\.min\.(js|mjs|cjs|css)$/i.test(base) || /\.map$/i.test(base)) return true;
  return false;
}

export function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function isTestFilePath(relPath) {
  const p = toPosixPath(relPath).toLowerCase();
  const base = basename(p);
  return (
    /(^|\/)(test|tests|__tests__|spec|specs)\//.test(p) ||
    /\.(test|spec)\.[a-z0-9]+$/i.test(base) ||
    /_test\.(go|py|rs|js|ts|mjs)$/i.test(base) ||
    /^test_.*\.(py|sh|js|mjs)$/i.test(base)
  );
}

export function isDocOrAssetPath(relPath) {
  const p = toPosixPath(relPath);
  const base = basename(p);
  if (AGENT_POLICY_BASENAMES.has(base)) return false;
  if (/^(LICENSE|COPYING|NOTICE|CHANGELOG|README)(\.[^/]+)?$/i.test(base)) return true;
  if (/(^|\/)(docs|assets)\//i.test(p) && DOC_ASSET_EXTS.has(extname(base).toLowerCase())) return true;
  return DOC_ASSET_EXTS.has(extname(base).toLowerCase());
}

// ---------------------------------------------------------------- R3 sensitive & risk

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
      /(^|\/)(migrations?|prisma\/migrations|drizzle)(\/|$)/i.test(p) ||
      /\.sql$/i.test(p),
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

export function matchSensitivePath(relPath) {
  const p = toPosixPath(relPath).replace(/^\.\//, "");
  if (!p) return null;
  for (const rule of SENSITIVE_RULES) {
    if (rule.test(p)) {
      return { path: p, rule: rule.id, reason: rule.reason };
    }
  }
  return null;
}

const SINGLE_PACKAGE_TOP_DIRS = new Set([
  "src",
  "lib",
  "test",
  "tests",
  "__tests__",
  "spec",
  "specs",
  "docs",
  "scripts",
  "examples",
  "templates",
  "bin",
  "cmd",
  "internal",
  "pkg",
]);

function packageKeyForPath(relPath) {
  const p = toPosixPath(relPath).replace(/^\.\//, "");
  const parts = p.split("/");
  if (
    parts.length >= 2 &&
    (parts[0] === "packages" ||
      parts[0] === "apps" ||
      parts[0] === "services" ||
      parts[0] === "skills" ||
      parts[0] === "crates" ||
      parts[0] === "modules")
  ) {
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts.length > 1 && SINGLE_PACKAGE_TOP_DIRS.has(parts[0])) {
    return ".";
  }
  return parts.length > 1 ? parts[0] : ".";
}

export function classifyRisk(paths, opts = {}) {
  const unique = [...new Set((paths ?? []).map((p) => toPosixPath(p).replace(/^\.\//, "")).filter(Boolean))].sort();
  const sensitiveFiles = [];
  const docFiles = [];
  const testFiles = [];
  const codeFiles = [];
  const packages = new Set();
  const reasons = [];

  for (const p of unique) {
    const hit = matchSensitivePath(p);
    if (hit) sensitiveFiles.push(hit);
    if (isDocOrAssetPath(p)) {
      docFiles.push(p);
    } else if (isTestFilePath(p)) {
      testFiles.push(p);
      packages.add(packageKeyForPath(p));
    } else {
      codeFiles.push(p);
      packages.add(packageKeyForPath(p));
    }
  }

  const approvedR3 = Boolean(opts.approveR3);
  const overrideRisk = opts.riskOverride ? String(opts.riskOverride).toUpperCase() : null;

  let risk = "unknown";
  let reviewEffort = "none";

  if (sensitiveFiles.length > 0) {
    risk = "R3";
    reviewEffort = "xhigh";
    reasons.push(
      `sensitive files detected (${sensitiveFiles.map((s) => `${s.path} [${s.rule}]`).join(", ")})`,
    );
  } else if (unique.length === 0) {
    risk = overrideRisk ?? "unknown";
    if (risk === "R3") reviewEffort = "xhigh";
    else if (risk === "R2") reviewEffort = "medium";
    else reviewEffort = "none";
  } else if (codeFiles.length === 0 && testFiles.length === 0 && docFiles.length > 0) {
    risk = "R0";
    reviewEffort = "none";
    reasons.push("docs/assets only (no behavior change)");
  } else {
    const touchesPolicy = codeFiles.some((p) => AGENT_POLICY_BASENAMES.has(basename(p)));
    const touchesSharedConfig = codeFiles.some((p) => SHARED_CONFIG_BASENAMES.has(basename(p)));
    const touchesPublicEntry = codeFiles.some((p) =>
      /^(index|main|cli|server|router|schema|settings|config)\.[a-z0-9]+$/i.test(basename(p)),
    );
    const touchesHighRiskDomain = unique.some((p) =>
      /(auth|security|crypto|token|password|permission|rbac|acl|session|billing|payment)/i.test(p),
    );
    const nonDocCount = codeFiles.length + testFiles.length;

    if (touchesPolicy || touchesSharedConfig || touchesPublicEntry || packages.size > 1 || codeFiles.length > 1 || nonDocCount > 2) {
      risk = "R2";
      reviewEffort = touchesHighRiskDomain ? "high" : "medium";
      if (touchesPolicy) reasons.push("agent/orchestration policy files");
      if (touchesSharedConfig) reasons.push("shared project/build config");
      if (touchesPublicEntry) reasons.push("shared entrypoint/API/CLI/settings file");
      if (packages.size > 1) reasons.push(`spans ${packages.size} packages/areas`);
      if (codeFiles.length > 1) reasons.push(`modifies ${codeFiles.length} source files`);
      else if (nonDocCount > 2) reasons.push(`modifies ${nonDocCount} code/test files`);
      if (touchesHighRiskDomain) reasons.push("high-risk security/auth/data domain");
    } else {
      risk = "R1";
      reviewEffort = "medium"; // for untested R1; tested R1 skips initial review
      reasons.push(`local change (${codeFiles.length} source, ${testFiles.length} test in 1 package)`);
    }
  }

  // Apply explicit risk override without allowing unapproved downgrade of R3.
  if (overrideRisk && ["R0", "R1", "R2", "R3"].includes(overrideRisk)) {
    if (!(sensitiveFiles.length > 0 && overrideRisk !== "R3" && !approvedR3)) {
      risk = overrideRisk;
      if (risk === "R3") reviewEffort = "xhigh";
      else if (risk === "R2" && reviewEffort === "none") reviewEffort = "medium";
      else if (risk === "R0") reviewEffort = "none";
      reasons.push(`explicit risk override: ${overrideRisk}`);
    }
  }

  const approvalRequired = sensitiveFiles.length > 0 && !approvedR3;
  const nonDocTotal = codeFiles.length + testFiles.length;
  const fastPath =
    !approvalRequired &&
    (risk === "R0" || (risk === "R1" && nonDocTotal <= 2 && packages.size <= 1));
  const reviewRequired = risk === "R2" || risk === "R3";
  const executor =
    nonDocTotal > 8 || (packages.size > 1 && nonDocTotal > 4) ? "builder" : "director";

  return {
    risk,
    approval_required: approvalRequired,
    approved_r3: approvedR3,
    sensitive_files: sensitiveFiles,
    reasons,
    fast_path: fastPath,
    review_required: reviewRequired,
    review_effort: reviewRequired ? reviewEffort : risk === "R1" ? "none (tested) / medium (untested)" : "none",
    executor,
    stats: {
      total_files: unique.length,
      code_files: codeFiles.length,
      test_files: testFiles.length,
      doc_files: docFiles.length,
      packages: [...packages].sort(),
    },
  };
}

// ---------------------------------------------------------------- local model sheet

const SHEET_DIR = "hstack";
// Pre-rename config folder: read only when the current sheet is missing, never written.
const LEGACY_SHEET_DIR = "oh-my-orchestration";

export function resolveSheetPath(env = process.env, configDir = SHEET_DIR) {
  const xdg = env.XDG_CONFIG_HOME ?? "";
  if (xdg.startsWith("/")) {
    return join(xdg, configDir, "models.md");
  }
  const home = env.HOME ?? "";
  if (!home) return null;
  return join(home, ".config", configDir, "models.md");
}

function readSheetTextSafe(sheetPath) {
  let lstat;
  try {
    lstat = lstatSync(sheetPath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { status: "missing", text: null, error: null };
    }
    return { status: "error", text: null, error: `cannot access ${sheetPath}: ${err.message}` };
  }
  let targetStat = lstat;
  if (lstat.isSymbolicLink()) {
    try {
      targetStat = statSync(sheetPath);
    } catch (err) {
      return { status: "error", text: null, error: `dangling or unreadable symlink ${sheetPath}: ${err.message}` };
    }
  }
  if (!targetStat.isFile()) {
    return { status: "error", text: null, error: `${sheetPath} is not a regular file` };
  }
  try {
    accessSync(sheetPath, fsConstants.R_OK);
  } catch {
    return { status: "error", text: null, error: `${sheetPath} is not readable` };
  }
  const buffer = readFileSync(sheetPath);
  let text;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    if ((buffer.length - 2) % 2 !== 0) {
      return { status: "error", text: null, error: `${sheetPath} is not valid UTF-16LE (odd byte count)` };
    }
    try {
      text = new TextDecoder("utf-16le", { fatal: true, ignoreBOM: false }).decode(buffer);
    } catch {
      return { status: "error", text: null, error: `${sheetPath} is not valid UTF-16LE` };
    }
  } else {
    text = buffer.toString("utf8");
  }
  if (text.includes("\0")) {
    return { status: "error", text: null, error: `NUL byte in ${sheetPath}` };
  }
  return { status: "ok", text: text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), error: null };
}

export function loadLocalSheet({ sheetPath = null, env = process.env } = {}) {
  let target = sheetPath ?? resolveSheetPath(env);
  if (!target) {
    return { path: null, present: false, status: "missing", budget: null, roles: {}, error: "HOME is not set" };
  }
  let res = readSheetTextSafe(target);
  if (res.status === "missing" && !sheetPath) {
    const legacy = resolveSheetPath(env, LEGACY_SHEET_DIR);
    const legacyRes = readSheetTextSafe(legacy);
    if (legacyRes.status !== "missing") {
      target = legacy;
      res = legacyRes;
    }
  }
  if (res.status === "missing") {
    return { path: target, present: false, status: "missing", budget: null, roles: {}, error: null };
  }
  if (res.status !== "ok") {
    return { path: target, present: false, status: "error", budget: null, roles: {}, error: res.error };
  }
  const roles = {};
  let budget = null;
  for (const line of res.text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) {
      const bm = /^#\s*budget:\s*(\S+)/.exec(trimmed);
      if (bm) budget = bm[1];
      continue;
    }
    const rm = /^([a-z][a-z ,-]*[a-z]): (\S(?:.*\S)?)$/.exec(line);
    if (rm && ROLES.includes(rm[1])) {
      roles[rm[1]] = rm[2];
    }
  }
  return { path: target, present: true, status: "ok", budget, roles, error: null };
}

// ---------------------------------------------------------------- git helpers

export function detectGitRoot(cwd) {
  const res = spawnSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    timeout: 5000,
  });
  if (res.status !== 0) return null;
  const out = (res.stdout ?? "").trim();
  return out ? resolve(out) : null;
}

// ---------------------------------------------------------------- project checks auto-detection

function detectPackageManager(dir) {
  let cur = resolve(dir);
  for (let i = 0; i < 4; i += 1) {
    if (existsSync(join(cur, "pnpm-lock.yaml"))) return "pnpm";
    if (existsSync(join(cur, "yarn.lock"))) return "yarn";
    if (existsSync(join(cur, "bun.lockb")) || existsSync(join(cur, "bun.lock"))) return "bun";
    if (existsSync(join(cur, "package-lock.json"))) return "npm";
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return "npm";
}

function findLocalBin(startDir, binName) {
  let cur = resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(cur, "node_modules", ".bin", binName);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

export function findPackageDirsForFiles(cwd, files) {
  const dirs = [];
  const seen = new Set();
  const root = resolve(cwd);
  const addDir = (d) => {
    const r = resolve(d);
    if (!seen.has(r) && existsSync(r)) {
      seen.add(r);
      dirs.push(r);
    }
  };

  for (const f of files ?? []) {
    const abs = isAbsolute(f) ? resolve(f) : resolve(root, f);
    let cur = existsSync(abs) && statSync(abs).isDirectory() ? abs : dirname(abs);
    while (cur.startsWith(root)) {
      if (
        existsSync(join(cur, "package.json")) ||
        existsSync(join(cur, "tsconfig.build.json")) ||
        existsSync(join(cur, "tsconfig.json")) ||
        existsSync(join(cur, "pyproject.toml")) ||
        existsSync(join(cur, "go.mod")) ||
        existsSync(join(cur, "Cargo.toml"))
      ) {
        addDir(cur);
        break;
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  // Only fall back to workspace root when no narrower sub-package dir was matched,
  // preventing monorepo root suites (e.g. root `npm test`) from triggering on sub-package edits.
  if (dirs.length === 0) {
    addDir(root);
  }
  return dirs;
}

export function detectProjectChecks(cwd, files = []) {
  const detected = [];
  const seenCmds = new Set();
  const root = resolve(cwd);
  const dirs = findPackageDirsForFiles(root, files);

  const add = (kind, command, dir, source) => {
    const relDir = toPosixPath(relative(root, dir)) || ".";
    const key = `${relDir}::${command}`;
    if (seenCmds.has(key)) return;
    seenCmds.add(key);
    detected.push({ kind, command, cwd: relDir, source });
  };

  for (const dir of dirs) {
    // Collect targeted test files inside this package dir if caller supplied specific files.
    const targetedNodeTests = (files ?? [])
      .map((f) => (isAbsolute(f) ? resolve(f) : resolve(root, f)))
      .filter((abs) => abs.startsWith(dir + "/") || abs === dir)
      .map((abs) => toPosixPath(relative(dir, abs)))
      .filter((rel) => /\.test\.(mjs|js|ts)$/.test(rel))
      .sort();

    // 1. Node / package.json
    const pkgPath = join(dir, "package.json");
    let hasPkgTypecheck = false;
    let hasPkgLint = false;
    let hasPkgTest = false;
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        const scripts = pkg?.scripts ?? {};
        const pm = detectPackageManager(dir);
        const run = (name) => (pm === "npm" ? `npm run ${name}` : `${pm} ${name}`);

        if (typeof scripts.test === "string" && !/no test specified/i.test(scripts.test)) {
          hasPkgTest = true;
          if (targetedNodeTests.length > 0 && /\bnode\s+--test\b/.test(scripts.test)) {
            add("test", `node --test ${targetedNodeTests.join(" ")}`, dir, "package.json#scripts.test (targeted)");
          } else {
            add("test", pm === "npm" ? "npm test" : `${pm} test`, dir, "package.json#scripts.test");
          }
        }
        for (const key of ["typecheck", "type-check", "tsc"]) {
          if (typeof scripts[key] === "string") {
            hasPkgTypecheck = true;
            add("typecheck", run(key), dir, `package.json#scripts.${key}`);
            break;
          }
        }
        for (const key of ["lint", "lint:check", "check"]) {
          if (typeof scripts[key] === "string") {
            hasPkgLint = true;
            add("lint", run(key), dir, `package.json#scripts.${key}`);
            break;
          }
        }
      } catch {
        // Ignore malformed package.json and continue graceful fallback.
      }
    }

    // 2. TypeScript tsconfig (when no package typecheck script)
    if (!hasPkgTypecheck) {
      const tsConfig = existsSync(join(dir, "tsconfig.build.json"))
        ? "tsconfig.build.json"
        : existsSync(join(dir, "tsconfig.json"))
          ? "tsconfig.json"
          : null;
      if (tsConfig) {
        const localTsc = findLocalBin(dir, "tsc");
        if (localTsc) {
          const relTsc = toPosixPath(relative(dir, localTsc));
          const tscCmd = relTsc.startsWith(".") ? relTsc : `./${relTsc}`;
          add("typecheck", `${tscCmd} --noEmit -p ${tsConfig}`, dir, tsConfig);
        }
      }
    }

    // 3. Biome
    if (!hasPkgLint && (existsSync(join(dir, "biome.json")) || existsSync(join(dir, "biome.jsonc")))) {
      const localBiome = findLocalBin(dir, "biome");
      if (localBiome) {
        const relBiome = toPosixPath(relative(dir, localBiome));
        const biomeCmd = relBiome.startsWith(".") ? relBiome : `./${relBiome}`;
        add("lint", `${biomeCmd} check .`, dir, "biome.json");
      }
    }

    // 4. Node built-in test directory fallback when no package.json test script
    if (!hasPkgTest && existsSync(join(dir, "test"))) {
      try {
        const testEntries = readdirSync(join(dir, "test")).filter((f) => /\.test\.(mjs|js|ts)$/.test(f));
        if (testEntries.length > 0) {
          const ext = extname(testEntries[0]);
          add("test", `node --test test/*.test${ext}`, dir, "test/");
        }
      } catch {
        // Ignore unreadable test dir.
      }
    }

    // 5. Python (pyproject.toml / pytest.ini)
    const pyprojectPath = join(dir, "pyproject.toml");
    if (existsSync(pyprojectPath)) {
      try {
        const text = readFileSync(pyprojectPath, "utf8");
        if (/\[tool\.pytest|pytest/i.test(text) || existsSync(join(dir, "tests"))) {
          add("test", "pytest", dir, "pyproject.toml");
        }
        if (/\[tool\.ruff/i.test(text)) {
          add("lint", "ruff check .", dir, "pyproject.toml");
        }
        if (/\[tool\.mypy/i.test(text)) {
          add("typecheck", "mypy .", dir, "pyproject.toml");
        }
      } catch {
        // Ignore read error.
      }
    } else if (existsSync(join(dir, "pytest.ini"))) {
      add("test", "pytest", dir, "pytest.ini");
    }

    // 6. Go
    if (existsSync(join(dir, "go.mod"))) {
      add("test", "go test ./...", dir, "go.mod");
      add("lint", "go vet ./...", dir, "go.mod");
    }

    // 7. Rust
    if (existsSync(join(dir, "Cargo.toml"))) {
      add("test", "cargo test", dir, "Cargo.toml");
      add("lint", "cargo clippy --all-targets", dir, "Cargo.toml");
    }
  }

  return {
    detected,
    fallback: detected.length === 0,
  };
}

// ---------------------------------------------------------------- verify-* cross-harness scanner

function parseFrontmatterSimple(markdown) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(String(markdown));
  if (!m) return {};
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv) {
      meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return meta;
}

function collectDriftCandidates(markdown, repoRoot) {
  const missing = [];
  const seen = new Set();
  for (const match of String(markdown).matchAll(/`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)`/g)) {
    const candidate = match[1];
    if (
      !/^(src|packages|apps|services|lib|cmd|internal|skills|scripts|test|tests|examples|templates)\//.test(candidate)
    ) {
      continue;
    }
    if (candidate.includes("*") || candidate.includes("<") || candidate.includes("...")) continue;
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (!existsSync(join(repoRoot, candidate))) {
      missing.push(candidate);
    }
  }
  return missing;
}

function listHelpers(skillDir, root) {
  const helpers = [];
  const walk = (dir, depth = 0) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "features" || ent.name === "references" || EXCLUDED_DIR_NAMES.has(ent.name)) continue;
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        if (ent.name === "SKILL.md" || ent.name.endsWith(".md")) continue;
        const ext = extname(ent.name).toLowerCase();
        let isExec = false;
        try {
          isExec = (statSync(full).mode & 0o111) !== 0;
        } catch {
          isExec = false;
        }
        if (isExec || [".sh", ".mjs", ".js", ".ts", ".py"].includes(ext)) {
          helpers.push(toPosixPath(relative(root, full)));
        }
      }
    }
  };
  walk(skillDir);
  return helpers.sort();
}

export function scanVerifySkills(cwd, changedFiles = []) {
  const root = resolve(cwd);
  const gitRoot = detectGitRoot(root);
  const searchRoots = [root];
  if (gitRoot && gitRoot !== root) searchRoots.push(gitRoot);

  const results = [];
  const seenReal = new Set();

  const changedTokens = new Set();
  for (const f of changedFiles ?? []) {
    const clean = toPosixPath(f).toLowerCase();
    for (const tok of clean.split(/[\/._-]+/)) {
      if (tok.length >= 3 && !["src", "test", "tests", "lib", "packages", "components", "index", "spec", "mjs", "tsx", "jsx"].includes(tok)) {
        changedTokens.add(tok);
      }
    }
  }

  for (const baseRoot of searchRoots) {
    for (const harnessRel of HARNESS_SKILL_DIRS) {
      const harnessDir = join(baseRoot, harnessRel);
      if (!existsSync(harnessDir)) continue;
      let entries;
      try {
        entries = readdirSync(harnessDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
        if (!ent.name.startsWith("verify-")) continue;
        const fullDir = join(harnessDir, ent.name);
        let realDir;
        try {
          realDir = nativeRealpathSync(fullDir);
          if (!statSync(realDir).isDirectory()) continue;
        } catch {
          continue;
        }
        if (seenReal.has(realDir)) continue;
        seenReal.add(realDir);

        const skillMdAbs = join(fullDir, "SKILL.md");
        const hasSkillMd = existsSync(skillMdAbs);
        const skillMdText = hasSkillMd ? readFileSync(skillMdAbs, "utf8") : "";
        const fm = parseFrontmatterSimple(skillMdText);
        const sections = ["Launch", "Doctor", "Drive", "Evidence", "Cleanup"].filter((s) =>
          new RegExp(`^#{1,3}\\s+${s}\\b|\\*\\*${s}:?\\*\\*`, "im").test(skillMdText),
        );

        const featuresDir = join(fullDir, "features");
        const features = [];
        const matchedFeatures = [];
        const driftCandidates = new Set(collectDriftCandidates(skillMdText, baseRoot));

        if (existsSync(featuresDir)) {
          try {
            const fEntries = readdirSync(featuresDir)
              .filter((f) => f.endsWith(".md"))
              .sort();
            for (const f of fEntries) {
              const fAbs = join(featuresDir, f);
              const fRel = toPosixPath(relative(root, fAbs));
              features.push(fRel);
              const fText = readFileSync(fAbs, "utf8");
              for (const d of collectDriftCandidates(fText, baseRoot)) {
                driftCandidates.add(d);
              }
              if (f.toLowerCase() !== "readme.md" && changedTokens.size > 0) {
                const hay = `${f} ${fText}`.toLowerCase();
                for (const tok of changedTokens) {
                  if (hay.includes(tok)) {
                    matchedFeatures.push(fRel);
                    break;
                  }
                }
              }
            }
          } catch {
            // Ignore unreadable features dir.
          }
        }

        const helpers = listHelpers(fullDir, root);
        results.push({
          name: fm.name || ent.name,
          dir_name: ent.name,
          harness_dir: harnessRel,
          skill_dir: toPosixPath(relative(root, fullDir)),
          skill_md: hasSkillMd ? toPosixPath(relative(root, skillMdAbs)) : null,
          description: fm.description || null,
          sections,
          features,
          matched_features: matchedFeatures,
          helpers,
          drift_candidates: [...driftCandidates].sort(),
        });
      }
    }
  }

  return results.sort((a, b) => a.skill_dir.localeCompare(b.skill_dir));
}

// ---------------------------------------------------------------- unified diff (non-git)

function lcsDiffOps(a, b) {
  // Trim common prefix and suffix first so typical localized edits stay tiny.
  let start = 0;
  const maxPrefix = Math.min(a.length, b.length);
  while (start < maxPrefix && a[start] === b[start]) start += 1;

  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const ops = [];
  for (let i = 0; i < start; i += 1) ops.push({ type: "eq", line: a[i] });

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  if (midA.length === 0) {
    for (const line of midB) ops.push({ type: "add", line });
  } else if (midB.length === 0) {
    for (const line of midA) ops.push({ type: "del", line });
  } else if (midA.length * midB.length > 2_000_000) {
    // Bounded fallback for massive diffs to guarantee deterministic fast termination.
    for (const line of midA) ops.push({ type: "del", line });
    for (const line of midB) ops.push({ type: "add", line });
  } else {
    const m = midA.length;
    const n = midB.length;
    const width = n + 1;
    const dp = new Int32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i -= 1) {
      const row = i * width;
      const nextRow = (i + 1) * width;
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        ops.push({ type: "eq", line: midA[i] });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        ops.push({ type: "del", line: midA[i] });
        i += 1;
      } else {
        ops.push({ type: "add", line: midB[j] });
        j += 1;
      }
    }
    while (i < m) ops.push({ type: "del", line: midA[i++] });
    while (j < n) ops.push({ type: "add", line: midB[j++] });
  }

  for (let i = endA; i < a.length; i += 1) ops.push({ type: "eq", line: a[i] });
  return ops;
}

function splitLinesForDiff(text) {
  if (text === null || text === undefined || text === "") return [];
  const normalized = String(text).replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function gitNoIndexUnifiedDiff(oldText, newText, relPath, contextLines = 2) {
  const tmpDir = mkdtempSync(join(tmpdir(), "hstack-diff-"));
  try {
    const oldFile = join(tmpDir, "old.txt");
    const newFile = join(tmpDir, "new.txt");
    writeFileSync(oldFile, oldText ?? "", "utf8");
    writeFileSync(newFile, newText ?? "", "utf8");
    const res = spawnSync(
      "git",
      ["diff", "--no-index", `--unified=${contextLines}`, "--no-color", "--", oldFile, newFile],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 10_000 },
    );
    if (res.error || (res.status !== 0 && res.status !== 1)) return null;
    if (res.status === 0 || !res.stdout) return { diff: "", added: 0, deleted: 0, hunks: [] };

    const lines = res.stdout.replace(/\r\n/g, "\n").split("\n");
    const out = [
      `--- ${oldText === null ? "/dev/null" : `a/${relPath}`}`,
      `+++ ${newText === null ? "/dev/null" : `b/${relPath}`}`,
    ];
    let added = 0;
    let deleted = 0;
    const hunks = [];
    let currentHunk = null;
    let curNewLine = 0;

    for (const line of lines) {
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
        out.push(line);
        continue;
      }
      if (!currentHunk) continue;
      if (line.startsWith("+") && !line.startsWith("+++")) {
        added += 1;
        currentHunk.addedLines.push({ line: curNewLine, text: line.slice(1) });
        curNewLine += 1;
        out.push(line);
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        deleted += 1;
        out.push(line);
      } else if (line.startsWith(" ")) {
        curNewLine += 1;
        out.push(line);
      } else if (line === "\\ No newline at end of file") {
        out.push(line);
      }
    }
    return { diff: out.join("\n"), added, deleted, hunks };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function computeUnifiedDiff(oldText, newText, relPath, contextLines = 2) {
  const a = splitLinesForDiff(oldText);
  const b = splitLinesForDiff(newText);
  if (a.length === b.length && a.every((v, idx) => v === b[idx])) {
    return { diff: "", added: 0, deleted: 0, hunks: [] };
  }

  // For large files where in-memory O(M*N) LCS table would exceed threshold, delegate to
  // standard `git diff --no-index` (works outside git repos too) for exact minimal Myers hunks.
  let start = 0;
  const maxPrefix = Math.min(a.length, b.length);
  while (start < maxPrefix && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  if ((endA - start) * (endB - start) > 500_000) {
    const gitRes = gitNoIndexUnifiedDiff(oldText, newText, relPath, contextLines);
    if (gitRes !== null) return gitRes;
  }

  const ops = lcsDiffOps(a, b);
  // Assign 1-based line numbers to each op.
  let oldLine = 1;
  let newLine = 1;
  const annotated = ops.map((op) => {
    const item = { ...op, oldLine, newLine };
    if (op.type === "eq") {
      oldLine += 1;
      newLine += 1;
    } else if (op.type === "del") {
      oldLine += 1;
    } else {
      newLine += 1;
    }
    return item;
  });

  // Group change indices into hunks with contextLines padding.
  const changeIdx = [];
  for (let i = 0; i < annotated.length; i += 1) {
    if (annotated[i].type !== "eq") changeIdx.push(i);
  }
  if (changeIdx.length === 0) {
    return { diff: "", added: 0, deleted: 0, hunks: [] };
  }

  const ranges = [];
  for (const idx of changeIdx) {
    const lo = Math.max(0, idx - contextLines);
    const hi = Math.min(annotated.length - 1, idx + contextLines);
    if (ranges.length === 0 || lo > ranges[ranges.length - 1][1] + 1) {
      ranges.push([lo, hi]);
    } else {
      ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], hi);
    }
  }

  const out = [
    `--- ${oldText === null ? "/dev/null" : `a/${relPath}`}`,
    `+++ ${newText === null ? "/dev/null" : `b/${relPath}`}`,
  ];
  let added = 0;
  let deleted = 0;
  const hunks = [];

  for (const [lo, hi] of ranges) {
    const slice = annotated.slice(lo, hi + 1);
    const oldCount = slice.filter((x) => x.type !== "add").length;
    const newCount = slice.filter((x) => x.type !== "del").length;
    const oldStart = oldCount === 0 ? Math.max(0, slice[0].oldLine - 1) : slice[0].oldLine;
    const newStart = newCount === 0 ? Math.max(0, slice[0].newLine - 1) : slice[0].newLine;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    const addedLines = [];
    for (const item of slice) {
      if (item.type === "eq") {
        out.push(` ${item.line}`);
      } else if (item.type === "del") {
        deleted += 1;
        out.push(`-${item.line}`);
      } else {
        added += 1;
        addedLines.push({ line: item.newLine, text: item.line });
        out.push(`+${item.line}`);
      }
    }
    hunks.push({ oldStart, oldCount, newStart, newCount, addedLines });
  }

  return { diff: out.join("\n"), added, deleted, hunks };
}

// ---------------------------------------------------------------- directory walk & state snapshot

export function walkProjectFiles(rootDir, maxFiles = 5000) {
  const root = resolve(rootDir);
  const files = [];
  const walk = (dir) => {
    if (files.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (files.length >= maxFiles) return;
      if (ent.isDirectory()) {
        if (EXCLUDED_DIR_NAMES.has(ent.name)) continue;
        walk(join(dir, ent.name));
      } else if (ent.isFile()) {
        const rel = toPosixPath(relative(root, join(dir, ent.name)));
        if (!isExcludedDiffPath(rel)) files.push(rel);
      }
    }
  };
  walk(root);
  return files.sort();
}

export function saveStateSnapshot(statePath, cwd, files = null) {
  const root = resolve(cwd);
  const relList =
    files && files.length > 0
      ? [...new Set(files.map((f) => normalizeRelPath(f, root)).filter(Boolean))].sort()
      : walkProjectFiles(root);
  const snapshotFiles = {};
  for (const rel of relList) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      snapshotFiles[rel] = null;
      continue;
    }
    try {
      const st = statSync(abs);
      if (!st.isFile() || st.size > 1024 * 1024) continue;
      const buf = readFileSync(abs);
      if (isBinaryBuffer(buf)) continue;
      snapshotFiles[rel] = buf.toString("utf8");
    } catch {
      // Skip unreadable file.
    }
  }
  const payload = {
    version: 1,
    cwd: root,
    created_at: new Date().toISOString(),
    partial: Boolean(files && files.length > 0),
    files: snapshotFiles,
  };
  mkdirSync(dirname(resolve(statePath)), { recursive: true });
  writeFileSync(statePath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  return payload;
}

export function loadStateSnapshot(statePath) {
  const raw = readFileSync(statePath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || typeof parsed.files !== "object") {
    throw new Error(`invalid state snapshot at ${statePath}`);
  }
  return parsed;
}

// ---------------------------------------------------------------- Phase 3 hints

export function buildPhase3Hints({ checks, verifySkills, changedFiles = [], repeatDefects = [] }) {
  const hints = [];
  const hasChecks = (checks?.detected?.length ?? 0) > 0;
  const hasVerify = (verifySkills?.length ?? 0) > 0;

  if (!hasChecks && !hasVerify) {
    hints.push({
      skill: "/hstack:create-verification-skill",
      path: "skills/hstack-create-verification-skill/SKILL.md",
      reason:
        "No automated test/lint commands or project-local verify-* skill detected. For ongoing or repeated work, generate a project-local verify-<app> skill.",
    });
  }

  if (hasVerify) {
    const hasRuntimeChange = changedFiles.some((f) => !isDocOrAssetPath(f) && !isTestFilePath(f));
    if (hasRuntimeChange || changedFiles.length === 0) {
      hints.push({
        skill: verifySkills.map((v) => v.name).join(", "),
        path: verifySkills[0].skill_md || verifySkills[0].skill_dir,
        reason:
          "Project-local verify-* skill detected. For runtime/UI/CLI/API changes, run Launch -> Doctor -> Drive -> Evidence -> Cleanup and attach evidence to the review packet.",
      });
    }
    const drifted = verifySkills.filter((v) => v.drift_candidates.length > 0);
    if (drifted.length > 0) {
      hints.push({
        skill: "/hstack:maintain-verification-skill",
        path: "skills/hstack-maintain-verification-skill/SKILL.md",
        reason: `Potential path drift detected in ${drifted.map((v) => `${v.name} (${v.drift_candidates.join(", ")})`).join("; ")}. Run /hstack:maintain-verification-skill to refresh the feature map.`,
      });
    }
  }

  if (repeatDefects.length > 0) {
    hints.push({
      skill: "/hstack:correct",
      path: "skills/hstack-correct/SKILL.md",
      reason: `Repeated defect class detected (${repeatDefects.join(", ")}). Promote it into a repository lint, type, or test rule via /hstack:correct instead of adding prose rules.`,
    });
  }

  return hints;
}
