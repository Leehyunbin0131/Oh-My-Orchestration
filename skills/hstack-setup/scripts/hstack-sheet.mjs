#!/usr/bin/env node
// Validate and draft the hstack machine model sheet.
// Adapted from t3-pstack setup-pstack/scripts/t3-sheet.mjs (MIT).
// See hstack-mode/library/NOTICE.md.
//
// Usage:
//   hstack-sheet.mjs check <sheet> [--catalog <json>] [--defaults <md>]
//     exit 0: ok (warnings first), 1: problems on stdout, 2: usage or IO error
//   hstack-sheet.mjs draft --budget <large|medium|small> --catalog <json>
//                       [--current <sheet>] [--defaults <md>]
//     exit 0: candidate on stdout, note:/choose: lines on stderr; 2: usage or IO error
//   hstack-sheet.mjs write <candidate> <destination>
//     exit 0: atomically written (preserves symlinks, refuses special files); 2: usage or IO error
import { randomBytes } from "node:crypto";
import {
  accessSync,
  chmodSync,
  closeSync,
  constants as fsConstants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROLES = ["architect", "builder", "visual", "reviewer"];
export const BUDGETS = { large: 0, medium: 1, small: 2 };
export const LADDER = ["low", "medium", "high", "xhigh"];
export const REASONING_OPTION_IDS = ["effort", "reasoningEffort", "thought_level", "thinking"];
export const INHERIT = ["inherit-parent", "auto"];

const TARGET_RE = /^([A-Za-z0-9_-]+)\/([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)$/;
const OPTION_RE = /^([A-Za-z0-9_]+)=([A-Za-z0-9._-]+)$/;
const LINE_RE = /^([a-z][a-z ,-]*[a-z]): (\S(?:.*\S)?)$/;
// Sheets saved before the rename carry "# omo-sheet:"; parseSheet reads it as hstack-sheet.
const META_RE = /^#\s*(hstack-sheet|omo-sheet|budget):\s*(.*)$/;
const BLOCK_RE = /^```hstack-sheet[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm;

const HEADER = [
  "# hstack model sheet. Run /hstack:setup to change your choices.",
  "# `inherit-parent` or `auto` runs that role on the Director's model (forbidden for reviewer).",
  "# hstack-sheet: 1",
];

const NOT_A_LINE = 'not a "<role>: <value>" line (lowercase role, one space after the colon, no indent or markup)';
const REVIEWER_ALIAS = "reviewer: cannot be inherit-parent or auto; must name a model from a different family than the author";
const REVIEWER_OPTIONS =
  "reviewer: takes no options; Review effort is set by Risk (medium for untested R1/standard R2, high for high-risk R2, xhigh for R3)";

// ---------------------------------------------------------------- entries

export function parseEntry(text) {
  const tokens = String(text).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) throw new Error("empty entry");
  const [head, ...rest] = tokens;
  if (INHERIT.includes(head)) {
    if (rest.length > 0) throw new Error(`${head} takes no target or options`);
    return null;
  }
  const target = TARGET_RE.exec(head);
  if (!target) throw new Error(`"${head}" is not a <provider>/<model> target`);
  const options = {};
  for (const token of rest) {
    const option = OPTION_RE.exec(token);
    if (!option) throw new Error(`"${token}" is not an <option>=<value> pair`);
    if (Object.hasOwn(options, option[1])) throw new Error(`option "${option[1]}" appears twice`);
    Object.defineProperty(options, option[1], {
      value: option[2],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { providerInstanceId: target[1], model: target[2], options };
}

function formatEntry(entry, alias = "inherit-parent") {
  if (entry === null) return alias;
  const options = Object.entries(entry.options).map(([id, value]) => ` ${id}=${value}`);
  return `${entry.providerInstanceId}/${entry.model}${options.join("")}`;
}

export function family(model) {
  const id = String(model ?? "").split("/").pop().toLowerCase();
  if (!id || id === "default") return null;
  return id.split("-")[0] || null;
}

// ---------------------------------------------------------------- sheets

export function parseSheet(text) {
  const lines = [];
  const meta = [];
  String(text)
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const line = index + 1;
      if (raw.trim() === "") return;
      if (raw.startsWith("#")) {
        const match = META_RE.exec(raw);
        if (match) meta.push({ line, key: match[1] === "omo-sheet" ? "hstack-sheet" : match[1], value: match[2].trim() });
        return;
      }
      const match = LINE_RE.exec(raw);
      lines.push({ line, key: match?.[1], value: match?.[2], raw });
    });
  return { lines, meta };
}

export function readDefaults(modelsMdText) {
  const blocks = [...String(modelsMdText).matchAll(BLOCK_RE)];
  if (blocks.length !== 1) {
    throw new Error(`models.md must hold exactly one \`\`\`hstack-sheet block (found ${blocks.length})`);
  }
  return parseSheet(blocks[0][1]);
}

export function shiftEffort(effort, budget) {
  const index = LADDER.indexOf(effort);
  if (index === -1) throw new Error(`unknown effort "${effort}" (expected ${LADDER.join(", ")})`);
  if (!Object.hasOwn(BUDGETS, budget)) throw new Error(`unknown budget "${budget}" (expected large, medium, or small)`);
  return LADDER[Math.max(0, index - BUDGETS[budget])];
}

// ---------------------------------------------------------------- catalog

function allowedValues(option) {
  if (Array.isArray(option.values)) return option.values.map(String);
  if (option.type === "boolean") return ["false", "true"];
  if (Array.isArray(option.options)) return option.options.map((o) => String(o?.id ?? o));
  return [];
}

function findProvider(catalog, id) {
  return (catalog?.providers ?? []).find((p) => p?.providerInstanceId === id);
}

function findModel(catalog, entry) {
  return (findProvider(catalog, entry.providerInstanceId)?.models ?? []).find((m) => m?.id === entry.model);
}

function reasoningOption(model) {
  for (const id of REASONING_OPTION_IDS) {
    const option = (model?.options ?? []).find((o) => o?.id === id);
    if (option) return option;
  }
  return null;
}

export function checkTarget(entry, catalog) {
  if (!catalog || !entry) return [];
  const { providerInstanceId: id, model: modelId } = entry;
  const provider = findProvider(catalog, id);
  if (!provider) return [`provider "${id}" is not in the catalog`];
  // Strict booleans: a string "false" or a missing flag must not read as runnable.
  const crossProvider = provider.canRunCrossProviderChildTask;
  if (provider.canRunChildTask !== true || (crossProvider !== undefined && crossProvider !== true)) {
    const constraints = Array.isArray(provider.constraints) && provider.constraints.length
      ? ` (${provider.constraints.join("; ")})`
      : "";
    return [`provider "${id}" cannot run a child task${constraints}`];
  }
  const model = (provider.models ?? []).find((m) => m?.id === modelId);
  if (!model) {
    return [`model "${modelId}" is not listed for provider "${id}"; search orchestrator_capabilities for it and add it to the catalog`];
  }
  const problems = [];
  for (const [optionId, value] of Object.entries(entry.options)) {
    const option = (model.options ?? []).find((o) => o?.id === optionId);
    if (!option) {
      problems.push(`${id}/${modelId} has no option "${optionId}"`);
      continue;
    }
    const allowed = allowedValues(option);
    if (!allowed.includes(value)) {
      problems.push(`${id}/${modelId} does not offer ${optionId}=${value} (offers ${allowed.join(", ") || "nothing"})`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------- check

// Grammar, role, and option rules shared by the sheet and the models.md defaults.
function validateLines(lines, prefix, allowChoice = false) {
  const problems = [];
  const seen = new Set();
  const entries = new Map();
  const add = (n, message) => problems.push(`${prefix}line ${n}: ${message}`);
  for (const { line, key, value } of lines) {
    if (!key) {
      add(line, NOT_A_LINE);
      continue;
    }
    if (!ROLES.includes(key)) {
      add(line, `"${key}" is not an hstack role (expected architect, builder, visual, or reviewer)`);
      continue;
    }
    if (seen.has(key)) {
      add(line, `"${key}" appears twice; only one line may set it`);
      entries.delete(key);
      continue;
    }
    seen.add(key);
    // Only a policy may request a choice. Never treat it as a runnable target or inheritance.
    if (allowChoice && /^choose(?: |$)/.test(value)) {
      const match = /^choose effort=(low|medium|high|xhigh)$/.exec(value);
      if (key === "reviewer" ? value !== "choose" : !match) {
        add(line, `${key}: invalid choice policy`);
      } else {
        entries.set(key, { needsChoice: true, effort: match?.[1], line, value });
      }
      continue;
    }
    if (value.includes(",")) {
      add(line, `${key}: takes one entry, not a list`);
      continue;
    }
    let entry;
    try {
      entry = parseEntry(value);
    } catch (error) {
      add(line, `${key}: ${error.message}`);
      continue;
    }
    const before = problems.length;
    if (key === "reviewer") {
      if (entry === null) add(line, REVIEWER_ALIAS);
      else if (Object.keys(entry.options).length > 0) add(line, REVIEWER_OPTIONS);
    } else if (entry !== null) {
      const options = Object.entries(entry.options);
      if (options.length > 1) add(line, `${key}: takes at most one option, its reasoning effort`);
      for (const [id, optionValue] of options) {
        if (!REASONING_OPTION_IDS.includes(id)) {
          add(line, `${key}: "${id}" is not a reasoning option (expected ${REASONING_OPTION_IDS.join(", ")})`);
        } else if (!LADDER.includes(optionValue)) {
          add(line, `${key}: ${id}=${optionValue} is not a sheet effort (expected low, medium, high, or xhigh)`);
        }
      }
    }
    if (problems.length === before) entries.set(key, { entry, line, value });
  }
  return { problems, seen, entries };
}

function validateDefaults(defaults) {
  const result = validateLines(defaults?.lines ?? [], "models.md: ", true);
  for (const role of ROLES) {
    if (!result.seen.has(role)) result.problems.push(`models.md: no default for "${role}"`);
  }
  return result;
}

export function checkSheet(sheet, { defaults, catalog = null } = {}) {
  const problems = [];
  const warnings = [];
  const d = validateDefaults(defaults);
  problems.push(...d.problems);

  const metaSeen = new Set();
  for (const { line, key, value } of sheet.meta ?? []) {
    if (metaSeen.has(key)) {
      problems.push(`line ${line}: "# ${key}:" appears twice`);
      continue;
    }
    metaSeen.add(key);
    if (key === "hstack-sheet" && value !== "1") {
      problems.push(`line ${line}: unsupported sheet version "${value}" (expected 1)`);
    }
    if (key === "budget" && !Object.hasOwn(BUDGETS, value)) {
      problems.push(`line ${line}: unknown budget "${value}" (expected large, medium, or small)`);
    }
  }

  const s = validateLines(sheet.lines ?? [], "");
  problems.push(...s.problems);
  for (const role of ROLES) {
    if (d.entries.get(role)?.needsChoice && !s.seen.has(role)) {
      problems.push(`${role}: select a target with /hstack:setup`);
    }
  }

  // The entry each role will actually run, and where it came from.
  const effective = (role) =>
    s.seen.has(role)
      ? s.entries.has(role) ? { ...s.entries.get(role), label: `line ${s.entries.get(role).line}: ${role}` } : undefined
      : d.entries.has(role) ? { ...d.entries.get(role), label: `${role} (no line, default)` } : undefined;

  if (catalog) {
    for (const role of ROLES) {
      const e = effective(role);
      if (!e?.entry) continue;
      for (const problem of checkTarget(e.entry, catalog)) problems.push(`${e.label}: ${problem}`);
    }
  }

  const reviewer = effective("reviewer");
  if (catalog && reviewer?.entry && checkTarget(reviewer.entry, catalog).length === 0) {
    const allowed = allowedValues(reasoningOption(findModel(catalog, reviewer.entry)) ?? {});
    if (!allowed.includes("xhigh") || !allowed.includes("medium")) {
      problems.push(
        `${reviewer.label}: ${formatEntry(reviewer.entry)} cannot run Risk-scaled review at xhigh and medium (needs a reasoning option offering both)`,
      );
    }
  }

  if (reviewer?.entry) {
    const reviewerFamily = family(reviewer.entry.model);
    if (reviewerFamily === null) {
      problems.push(`${reviewer.label}: cannot tell the model family of "${reviewer.entry.model}", so it cannot be checked against the author`);
    }
    const builder = effective("builder");
    if (builder?.entry) {
      const builderFamily = family(builder.entry.model);
      if (builderFamily === null) {
        problems.push(`${builder.label}: cannot tell the model family of "${builder.entry.model}", so it cannot be checked against the reviewer`);
      } else if (builderFamily === reviewerFamily) {
        problems.push(`builder and reviewer cannot share model family "${builderFamily}"`);
      }
    }
    const directorFamily = catalog?.inheritedModel ? family(catalog.inheritedModel) : null;
    if (directorFamily !== null && directorFamily === reviewerFamily) {
      if (builder?.entry === null) {
        problems.push(`inherited builder and reviewer cannot share model family "${directorFamily}"`);
      } else {
        warnings.push(
          `reviewer ${formatEntry(reviewer.entry)} shares model family "${directorFamily}" with the Director's model ${catalog.inheritedModel}. ` +
            "A change the Director edits directly needs a reviewer from another family.",
        );
      }
    }
  }

  return { problems, warnings };
}

// ---------------------------------------------------------------- draft

// The reasoning option and value to write for `target` at `wanted` effort.
function pickEffort(role, target, wanted, catalog, fallbackOptionId, notes) {
  const label = `${target.providerInstanceId}/${target.model}`;
  const model = catalog ? findModel(catalog, target) : undefined;
  if (!model) {
    // Not in the catalog (or no catalog): keep the known option id; check flags the target.
    return fallbackOptionId ? { [fallbackOptionId]: wanted } : {};
  }
  const option = reasoningOption(model);
  if (!option) {
    notes.push(`note: ${role}: ${label} has no reasoning option; it runs at its own default effort`);
    return {};
  }
  const offered = LADDER.filter((v) => allowedValues(option).includes(v));
  const atOrBelow = offered.filter((v) => LADDER.indexOf(v) <= LADDER.indexOf(wanted));
  if (atOrBelow.length > 0) {
    const pick = atOrBelow[atOrBelow.length - 1];
    if (pick !== wanted) {
      notes.push(`note: ${role}: ${label} offers no ${option.id}=${wanted}; clamped to ${pick}`);
    }
    return { [option.id]: pick };
  }
  if (offered.length > 0) {
    notes.push(
      `choose: ${role}: ${label} offers no ${option.id} at or below ${wanted} (offers ${offered.join(", ")}); ` +
        `drafted ${offered[0]}, so accept that or pick another model`,
    );
    return { [option.id]: offered[0] };
  }
  notes.push(
    `choose: ${role}: ${label} offers no ${option.id} value from low to xhigh; drafted no option, so accept its default or pick another model`,
  );
  return {};
}

function firstReasoningId(entry) {
  return Object.keys(entry?.options ?? {}).find((id) => REASONING_OPTION_IDS.includes(id)) ?? null;
}

function inspectCurrent(current, notes) {
  const kept = new Map();
  if (!current) return kept;
  const sheet = typeof current === "string" ? parseSheet(current) : current;
  const firstLine = new Map();
  for (const { line, key, value } of sheet.lines ?? []) {
    const drop = (why) => notes.push(`note: dropped line ${line}: ${why}`);
    if (!key) {
      drop(NOT_A_LINE);
      continue;
    }
    if (!ROLES.includes(key)) {
      drop(`"${key}" is not an hstack role`);
      continue;
    }
    if (firstLine.has(key)) {
      drop(`"${key}" appears twice; kept line ${firstLine.get(key)}`);
      continue;
    }
    firstLine.set(key, line);
    if (value.includes(",")) {
      drop(`${key}: takes one entry, not a list`);
      continue;
    }
    let entry;
    try {
      entry = parseEntry(value);
    } catch (error) {
      drop(`${key}: ${error.message}`);
      continue;
    }
    if (key === "reviewer" && entry === null) {
      drop(REVIEWER_ALIAS);
      continue;
    }
    kept.set(key, { entry, value: entry === null ? value.trim() : formatEntry(entry) });
  }
  return kept;
}

export function draftSheet({ defaults, budget, catalog = null, current = null }) {
  if (!Object.hasOwn(BUDGETS, budget)) throw new Error(`unknown budget "${budget}" (expected large, medium, or small)`);
  const d = validateDefaults(defaults);
  if (d.problems.length > 0) throw new Error(d.problems.join("\n"));

  const notes = [];
  const kept = inspectCurrent(current, notes);
  const lines = [];

  for (const role of ROLES) {
    const def = d.entries.get(role);
    const mine = kept.get(role);
    if (def.needsChoice && !mine) continue;
    const defaultValue = def.entry ? formatEntry(def.entry) : def.value.trim();
    let value;

    if (mine && mine.entry === null) {
      value = mine.value; // an alias the user chose
    } else {
      const sameAsDefault =
        mine && def.entry && mine.entry.providerInstanceId === def.entry.providerInstanceId && mine.entry.model === def.entry.model;
      const target = mine && !sameAsDefault ? mine.entry : def.entry;
      if (target === null) {
        value = defaultValue;
      } else if (role === "reviewer") {
        value = formatEntry({ ...target, options: {} });
      } else {
        const baseEffort = def.effort ?? def.entry?.options[firstReasoningId(def.entry)];
        let options;
        if (baseEffort) {
          const fallbackId = firstReasoningId(target) ?? firstReasoningId(def.entry);
          options = pickEffort(role, target, shiftEffort(baseEffort, budget), catalog, fallbackId, notes);
        } else {
          options = target.options; // no default effort to shift from
        }
        value = formatEntry({ ...target, options });
      }
    }

    if (mine && mine.value !== value) {
      const why = role === "reviewer" && mine.entry && Object.keys(mine.entry.options).length
        ? "reviewer takes no options; Risk sets its effort"
        : `budget ${budget}`;
      notes.push(`note: ${role}: "${mine.value}" becomes "${value}" (${why})${value === defaultValue ? "; that is the default, so no line" : ""}`);
    }
    if (value !== defaultValue) lines.push(`${role}: ${value}`);
  }

  const text = [...HEADER, `# budget: ${budget}`, ...lines].join("\n") + "\n";
  const { problems, warnings } = checkSheet(parseSheet(text), { defaults, catalog });
  for (const problem of problems) notes.push(`choose: ${problem}`);
  for (const warning of warnings) notes.push(`warning: ${warning}`);
  return { text, notes };
}

// ---------------------------------------------------------------- write

const nativeRealpathSync = realpathSync.native ?? realpathSync;

function assertWritableFile(resolvedTarget, destinationPath) {
  try {
    accessSync(resolvedTarget, fsConstants.W_OK);
  } catch {
    throw new Error(`refusing to overwrite unwritable file ${destinationPath}`);
  }
}

function inspectWriteTarget(destinationPath) {
  let lstat;
  try {
    lstat = lstatSync(destinationPath);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return { resolvedTarget: destinationPath, existingMode: null, wasSymlink: false };
    }
    throw error;
  }
  if (lstat.isSymbolicLink()) {
    let resolvedTarget;
    try {
      resolvedTarget = nativeRealpathSync(destinationPath);
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new Error(`refusing to write through dangling symlink ${destinationPath}`);
      }
      throw error;
    }
    const targetStat = statSync(resolvedTarget);
    if (!targetStat.isFile()) {
      throw new Error(`refusing to write: ${destinationPath} links to a non-regular file`);
    }
    assertWritableFile(resolvedTarget, destinationPath);
    return { resolvedTarget, existingMode: targetStat.mode & 0o777, wasSymlink: true };
  }
  if (!lstat.isFile()) {
    throw new Error(`refusing to write: ${destinationPath} is not a regular file`);
  }
  assertWritableFile(destinationPath, destinationPath);
  return { resolvedTarget: destinationPath, existingMode: lstat.mode & 0o777, wasSymlink: false };
}

export function writeSheet(candidatePath, destinationPath) {
  let candidateStat;
  try {
    candidateStat = statSync(candidatePath);
  } catch (error) {
    throw new Error(`cannot read candidate ${candidatePath}: ${error.message}`);
  }
  if (!candidateStat.isFile()) {
    throw new Error(`candidate ${candidatePath} is not a regular file`);
  }
  const content = readFileSync(candidatePath);

  const initial = inspectWriteTarget(destinationPath);
  const { resolvedTarget, existingMode } = initial;
  const dir = dirname(resolvedTarget);
  mkdirSync(dir, { recursive: true });

  const staged = join(dir, `.${basename(resolvedTarget)}.tmp.${process.pid}.${randomBytes(6).toString("hex")}`);
  let fd = null;
  try {
    fd = openSync(
      staged,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
      existingMode ?? 0o644,
    );
    for (let offset = 0; offset < content.length; ) {
      offset += writeSync(fd, content, offset, content.length - offset);
    }
    try {
      fsyncSync(fd);
    } catch (error) {
      if (error?.code !== "EINVAL" && error?.code !== "EROFS") throw error;
    }
    closeSync(fd);
    fd = null;
    if (existingMode !== null) chmodSync(staged, existingMode);

    // Re-check destination immediately before commit so a swapped FIFO or special file is refused.
    const finalTarget = inspectWriteTarget(destinationPath);
    if (finalTarget.resolvedTarget !== resolvedTarget || finalTarget.wasSymlink !== initial.wasSymlink) {
      throw new Error(`destination ${destinationPath} changed while staging write`);
    }
    renameSync(staged, resolvedTarget);
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close failure while unwinding.
      }
    }
    try {
      rmSync(staged, { force: true });
    } catch {
      // Ignore cleanup failure while unwinding.
    }
    throw error;
  }
}

// ---------------------------------------------------------------- CLI

const USAGE = `usage: hstack-sheet.mjs check <sheet> [--catalog <json>] [--defaults <md>]
       hstack-sheet.mjs draft --budget <large|medium|small> --catalog <json> [--current <sheet>] [--defaults <md>]
       hstack-sheet.mjs write <candidate> <destination>`;

class UsageError extends Error {}

function parseArgs(args, flags) {
  const positional = [];
  const values = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      if (!flags.includes(name)) throw new UsageError(`unknown flag ${arg}`);
      if (Object.hasOwn(values, name)) throw new UsageError(`${arg} given twice`);
      if (i + 1 >= args.length) throw new UsageError(`${arg} needs a value`);
      values[name] = args[(i += 1)];
      if (values[name] === "") throw new UsageError(`${arg} is empty`);
    } else {
      if (arg === "") throw new UsageError("empty sheet path");
      positional.push(arg);
    }
  }
  return { positional, values };
}

// Read a text file as UTF-8, or as UTF-16LE when it starts with that BOM.
// Malformed UTF-16LE and NUL bytes are errors, matching read-sheet.sh exit 3.
function readText(path) {
  const buffer = readFileSync(path);
  let text;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    if ((buffer.length - 2) % 2 !== 0) throw new Error(`${path} is not valid UTF-16LE (odd byte count)`);
    try {
      // ignoreBOM: false consumes the FF FE BOM.
      text = new TextDecoder("utf-16le", { fatal: true, ignoreBOM: false }).decode(buffer);
    } catch {
      throw new Error(`${path} is not valid UTF-16LE (bad surrogate sequence)`);
    }
  } else {
    text = buffer.toString("utf8");
  }
  if (text.includes("\0")) throw new Error(`NUL byte in ${path}`);
  return text;
}

function readCatalog(path) {
  let catalog;
  try {
    catalog = JSON.parse(readText(path).replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`cannot read catalog ${path}: ${error.message}`);
  }
  if (!catalog || typeof catalog !== "object" || !Array.isArray(catalog.providers)) {
    throw new Error(`catalog ${path} has no "providers" list; save the orchestrator_capabilities result verbatim`);
  }
  return catalog;
}

function readDefaultsFile(path) {
  return readDefaults(readText(path ?? new URL("../../hstack-mode/models.md", import.meta.url)));
}

export function main(argv, out = process.stdout, err = process.stderr) {
  const [command, ...rest] = argv;
  try {
    if (command === "check") {
      const { positional, values } = parseArgs(rest, ["catalog", "defaults"]);
      if (positional.length !== 1) throw new UsageError("check takes exactly one sheet");
      const sheet = parseSheet(readText(positional[0]));
      const defaults = readDefaultsFile(values.defaults);
      const catalog = values.catalog ? readCatalog(values.catalog) : null;
      const { problems, warnings } = checkSheet(sheet, { defaults, catalog });
      for (const warning of warnings) out.write(`warning: ${warning}\n`);
      if (problems.length > 0) {
        for (const problem of problems) out.write(`${problem}\n`);
        return 1;
      }
      out.write(`ok: ${positional[0]} (${sheet.lines.length} role line${sheet.lines.length === 1 ? "" : "s"}${catalog ? ", checked against the catalog" : ", no catalog"})\n`);
      return 0;
    }
    if (command === "draft") {
      const { positional, values } = parseArgs(rest, ["budget", "catalog", "current", "defaults"]);
      if (positional.length > 0) throw new UsageError(`unexpected argument ${positional[0]}`);
      if (!values.budget) throw new UsageError("draft needs --budget");
      if (!values.catalog) throw new UsageError("draft needs --catalog");
      if (!Object.hasOwn(BUDGETS, values.budget)) throw new UsageError(`unknown budget "${values.budget}"`);
      const { text, notes } = draftSheet({
        defaults: readDefaultsFile(values.defaults),
        budget: values.budget,
        catalog: readCatalog(values.catalog),
        current: values.current ? readText(values.current) : null,
      });
      out.write(text);
      for (const note of notes) err.write(`${note}\n`);
      return 0;
    }
    if (command === "write") {
      const { positional } = parseArgs(rest, []);
      if (positional.length !== 2) throw new UsageError("write takes <candidate> and <destination>");
      writeSheet(positional[0], positional[1]);
      return 0;
    }
    throw new UsageError(command ? `unknown command ${command}` : "missing command");
  } catch (error) {
    err.write(error instanceof UsageError ? `hstack-sheet: ${error.message}\n${USAGE}\n` : `hstack-sheet: ${error.message}\n`);
    return 2;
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
