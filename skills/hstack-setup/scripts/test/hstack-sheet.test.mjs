// Run: node --test skills/hstack-setup/scripts/test/hstack-sheet.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BUDGETS,
  INHERIT,
  LADDER,
  REASONING_OPTION_IDS,
  ROLES,
  checkSheet,
  checkTarget,
  draftSheet,
  family,
  parseEntry,
  parseSheet,
  readDefaults,
  shiftEffort,
} from "../hstack-sheet.mjs";

const SCRIPTS = fileURLToPath(new URL("..", import.meta.url));
const CLI = join(SCRIPTS, "hstack-sheet.mjs");
const READ_SHEET = join(SCRIPTS, "read-sheet.sh");
const MODELS_MD = fileURLToPath(new URL("../../../hstack-mode/models.md", import.meta.url));
const SKILL_MD = fileURLToPath(new URL("../../SKILL.md", import.meta.url));
const SKILLS_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// Synthetic orchestrator_capabilities data. No role depends on a particular vendor.
const effort = (...values) => ({ id: "effort", values: [...values] });
const CATALOG = {
  inheritedProviderInstanceId: "providerA",
  inheritedModel: "alpha-main",
  providers: [
    {
      providerInstanceId: "providerB",
      canRunChildTask: true,
      canRunCrossProviderChildTask: true,
      constraints: [],
      models: [
        {
          id: "beta-main",
          options: [
            { id: "reasoningEffort", values: ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"] },
            { id: "serviceTier", values: ["default", "priority"] },
          ],
        },
        {
          id: "beta-lite",
          options: [
            { id: "reasoningEffort", values: ["low", "medium", "high", "xhigh", "max", "ultra"] },
            { id: "serviceTier", values: ["default", "priority"] },
          ],
        },
      ],
    },
    {
      providerInstanceId: "providerA",
      canRunChildTask: true,
      canRunCrossProviderChildTask: true,
      constraints: [],
      models: [
        {
          id: "alpha-main",
          options: [
            effort("low", "medium", "high", "xhigh", "max", "ultrathink"),
            { id: "ultracode", values: [false, true] },
            { id: "fastMode", values: [false, true] },
          ],
        },
        { id: "alpha-lite", options: [effort("low", "medium", "high", "xhigh", "max", "ultrathink")] },
        { id: "delta-pro", options: [effort("low", "medium", "high", "xhigh", "max", "ultrathink")] },
      ],
    },
    {
      providerInstanceId: "providerDisabled",
      models: [],
      canRunChildTask: false,
      canRunCrossProviderChildTask: false,
      constraints: ["Provider instance is disabled."],
    },
    {
      providerInstanceId: "providerC",
      canRunChildTask: true,
      canRunCrossProviderChildTask: true,
      constraints: [],
      models: [
        { id: "gamma-main", options: [{ id: "thought_level", values: ["low", "medium", "high", "xhigh"] }] },
        { id: "gamma-lite", options: [{ id: "thought_level", values: ["low", "medium", "high"] }] },
      ],
    },
    {
      providerInstanceId: "providerE",
      canRunChildTask: true,
      canRunCrossProviderChildTask: true,
      constraints: [],
      models: [
        { id: "default" },
        { id: "epsilon/epsilon-pro", options: [{ id: "thinking", values: ["off", "high", "max"] }] },
        { id: "epsilon/epsilon-lite", options: [{ id: "thinking", values: ["off", "max"] }] },
      ],
    },
  ],
};

const DEFAULTS_MD = [
  "# Sheet",
  "",
  "```hstack-sheet",
  "architect: providerA/alpha-main effort=xhigh",
  "builder: providerA/alpha-main effort=medium",
  "reviewer: providerB/beta-main",
  "```",
  "",
].join("\n");
const DEFAULTS = readDefaults(DEFAULTS_MD);

const sheetOf = (...roleLines) => parseSheet(["# hstack-sheet: 1", "# budget: large", ...roleLines].join("\n"));
const check = (sheet, catalog = CATALOG, defaults = DEFAULTS) => checkSheet(sheet, { defaults, catalog });
const hasProblem = (result, pattern) => result.problems.some((p) => pattern.test(p));
const roleLines = (text) => text.split("\n").filter((l) => l && !l.startsWith("#"));

let tmp;
before(() => {
  tmp = mkdtempSync(join(tmpdir(), "hstack-sheet-test-"));
});
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const file = (name, content) => {
  const path = join(tmp, name);
  writeFileSync(path, content);
  return path;
};

// ------------------------------------------------------------ constants

describe("constants", () => {
  test("roles, budgets, ladder, and reasoning option IDs", () => {
    assert.deepEqual(ROLES, ["architect", "builder", "reviewer"]);
    assert.deepEqual(BUDGETS, { large: 0, medium: 1, small: 2 });
    assert.deepEqual(LADDER, ["low", "medium", "high", "xhigh"]);
    assert.deepEqual(REASONING_OPTION_IDS, ["effort", "reasoningEffort", "thought_level", "thinking"]);
    assert.deepEqual(INHERIT, ["inherit-parent", "auto"]);
  });
});

// ------------------------------------------------------------ parseEntry

describe("parseEntry", () => {
  test("parses a target with options", () => {
    assert.deepEqual(parseEntry("providerA/alpha-main effort=xhigh"), {
      providerInstanceId: "providerA",
      model: "alpha-main",
      options: { effort: "xhigh" },
    });
  });

  test("keeps slashes inside the model ID", () => {
    assert.deepEqual(parseEntry("providerE/epsilon/epsilon-pro"), {
      providerInstanceId: "providerE",
      model: "epsilon/epsilon-pro",
      options: {},
    });
  });

  test("aliases return null", () => {
    assert.equal(parseEntry("inherit-parent"), null);
    assert.equal(parseEntry("auto"), null);
  });

  test("rejects malformed entries", () => {
    for (const bad of [
      "",
      "   ",
      "inherit-parent effort=high",
      "auto providerB/beta-lite",
      "alpha-main",
      "providerB/",
      "/beta",
      "providerB/beta 6",
      "providerB/beta-lite effort",
      "providerB/beta-lite effort=",
      "providerB/beta-lite =high",
      "providerB/beta-lite effort=hi!gh",
      "providerB/beta-lite effort=high effort=low",
      "providerB//beta",
    ]) {
      assert.throws(() => parseEntry(bad), Error, `expected ${JSON.stringify(bad)} to throw`);
    }
  });

  test("an option named __proto__ is stored as data", () => {
    const entry = parseEntry("providerB/beta-lite __proto__=x");
    assert.deepEqual(Object.keys(entry.options), ["__proto__"]);
    assert.equal(entry.options.__proto__, "x");
  });
});

// ------------------------------------------------------------ family

describe("family", () => {
  test("uses the first dash segment of the last path segment", () => {
    assert.equal(family("beta-main"), "beta");
    assert.equal(family("alpha-main"), "alpha");
    assert.equal(family("alpha-lite"), "alpha");
    assert.equal(family("gamma-lite"), "gamma");
    assert.equal(family("epsilon/epsilon-pro"), "epsilon");
  });

  test("families are independent of case and provider namespace", () => {
    assert.equal(family("namespace/ALPHA-main"), "alpha");
    assert.equal(family("namespace/alpha-lite"), "alpha");
  });

  test("unknown families", () => {
    assert.equal(family("default"), null);
    assert.equal(family("providerE/default"), null);
    assert.equal(family("epsilon/"), null);
    assert.equal(family("-x"), null);
  });
});

// ------------------------------------------------------------ parseSheet / readDefaults

describe("parseSheet", () => {
  test("splits role lines, meta, and ignored comments", () => {
    const sheet = parseSheet(
      "﻿# a comment\r\n# hstack-sheet: 1\r\n#budget:  medium \r\n\r\n   \r\narchitect: auto\r\n  builder: x/y\r\nfoo bar: baz\r\n",
    );
    assert.deepEqual(sheet.meta, [
      { line: 2, key: "hstack-sheet", value: "1" },
      { line: 3, key: "budget", value: "medium" },
    ]);
    assert.deepEqual(sheet.lines, [
      { line: 6, key: "architect", value: "auto", raw: "architect: auto" },
      { line: 7, key: undefined, value: undefined, raw: "  builder: x/y" },
      { line: 8, key: "foo bar", value: "baz", raw: "foo bar: baz" },
    ]);
  });

  test("a line needs exactly one space after the colon and no trailing space", () => {
    for (const raw of ["architect:auto", "architect:  auto", "architect: auto ", "Architect: auto", "- architect: auto"]) {
      assert.equal(parseSheet(raw).lines[0].key, undefined, raw);
    }
  });
});

describe("readDefaults", () => {
  test("reads the single hstack-sheet block, with CRLF too", () => {
    const parsed = readDefaults(DEFAULTS_MD.replace(/\n/g, "\r\n"));
    assert.deepEqual(
      parsed.lines.map((l) => l.key),
      ROLES,
    );
  });

  test("throws unless there is exactly one block", () => {
    assert.throws(() => readDefaults("no block here"), Error);
    assert.throws(() => readDefaults(DEFAULTS_MD + "\n" + DEFAULTS_MD), Error);
  });

  test("the bundled policy contains only role choices and effort hints", () => {
    assert.deepEqual(shipped().lines.map(({ key, value }) => [key, value]), [
      ["architect", "choose effort=xhigh"],
      ["builder", "choose effort=medium"],
      ["reviewer", "choose"],
    ]);
  });
});

const shipped = () => readDefaults(readFileSync(MODELS_MD, "utf8"));
const choices = [
  "architect: providerC/gamma-main",
  "builder: providerA/alpha-lite",
  "reviewer: providerB/beta-main",
];

describe("machine-local role selection", () => {
  const draft = (budget, current) => draftSheet({ defaults: shipped(), budget, catalog: CATALOG, current });
  const validate = (text) => checkSheet(parseSheet(text), { defaults: shipped(), catalog: CATALOG });

  test("first run neither guesses a model nor accepts an empty sheet", () => {
    const { text, notes } = draft("large");
    assert.deepEqual(roleLines(text), []);
    assert.equal(notes.filter(n => n.startsWith("choose:")).length, 3);
    assert.equal(validate(text).problems.length, 3);
    assert.ok(validate("reviewer: choose").problems.length);
  });

  test("a legacy partial sheet keeps its selection and requests missing roles", () => {
    const { text, notes } = draft("medium", choices[2]);
    assert.deepEqual(roleLines(text), [choices[2]]);
    assert.equal(notes.filter(n => n.startsWith("choose:")).length, 2);
    assert.equal(validate(text).problems.length, 2);
  });

  test("a legacy sheet with a retired visual line drops visual on draft and rejects it on check", () => {
    const legacy = sheetOf(...choices, "visual: providerB/beta-lite reasoningEffort=low");
    assert.ok(hasProblem(validate(legacy.lines.map((l) => l.raw).join("\n")), /"visual" is not an hstack role \(expected architect, builder, or reviewer\)/));
    const { text, notes } = draft("medium", legacy);
    assert.ok(notes.some((n) => /dropped line .* "visual" is not an hstack role/.test(n)));
    assert.deepEqual(roleLines(text), [
      choices[0] + " thought_level=high",
      choices[1] + " effort=low",
      choices[2],
    ]);
    assert.deepEqual(validate(text), { problems: [], warnings: [] });
  });

  for (const [budget, architect, other] of [
    ["large", "xhigh", "medium"],
    ["medium", "high", "low"],
    ["small", "medium", "low"],
  ]) {
    test(budget + " persists every selected role, honors provider option names and is repeatable", () => {
      const { text, notes } = draft(budget, sheetOf(...choices));
      assert.deepEqual(roleLines(text), [
        choices[0] + " thought_level=" + architect,
        choices[1] + " effort=" + other,
        choices[2],
      ]);
      assert.ok(!notes.some(n => n.startsWith("choose:")));
      assert.deepEqual(validate(text), { problems: [], warnings: [] });
      assert.equal(draft(budget, text).text, text);
    });
  }

  test("an explicit inheritance choice is retained, a reviewer always needs a target", () => {
    const { text } = draft("large", sheetOf("architect: auto", "builder: inherit-parent", choices[2]));
    assert.deepEqual(validate(text).problems, []);
    assert.ok(hasProblem(validate(text.replace(choices[2], "reviewer: auto")), /reviewer: cannot/));
    assert.ok(hasProblem(validate(text.replace(choices[2], "reviewer: providerA/alpha-main")), /share model family/));
  });

  test("an unavailable saved choice must be replaced explicitly", () => {
    const { text, notes } = draft("large", sheetOf(...choices.slice(0, 2), "reviewer: providerC/gamma-gone"));
    assert.ok(notes.some(n => n.startsWith("choose:") && n.includes("gamma-gone")));
    assert.ok(hasProblem(validate(text), /gamma-gone/));
  });

  test("draft emits provider-specific reasoningEffort for a supported builder target", () => {
    const current = sheetOf("architect: auto", "builder: providerB/beta-lite", "reviewer: providerA/delta-pro");
    const large = draft("large", current);
    assert.deepEqual(roleLines(large.text), [
      "architect: auto",
      "builder: providerB/beta-lite reasoningEffort=medium",
      "reviewer: providerA/delta-pro",
    ]);
    assert.deepEqual(validate(large.text), { problems: [], warnings: [] });

    const medium = draft("medium", current);
    assert.deepEqual(roleLines(medium.text), [
      "architect: auto",
      "builder: providerB/beta-lite reasoningEffort=low",
      "reviewer: providerA/delta-pro",
    ]);
    assert.deepEqual(validate(medium.text), { problems: [], warnings: [] });
  });
});

// ------------------------------------------------------------ shiftEffort

describe("shiftEffort", () => {
  test("shifts down by the budget and clamps at low", () => {
    assert.equal(shiftEffort("xhigh", "large"), "xhigh");
    assert.equal(shiftEffort("xhigh", "medium"), "high");
    assert.equal(shiftEffort("xhigh", "small"), "medium");
    assert.equal(shiftEffort("medium", "medium"), "low");
    assert.equal(shiftEffort("medium", "small"), "low");
    assert.equal(shiftEffort("low", "small"), "low");
  });

  test("throws on unknown effort or budget", () => {
    assert.throws(() => shiftEffort("max", "large"), Error);
    assert.throws(() => shiftEffort("high", "huge"), Error);
    assert.throws(() => shiftEffort("high", "toString"), Error);
  });
});

// ------------------------------------------------------------ checkTarget

describe("checkTarget", () => {
  test("no catalog or alias: nothing to check", () => {
    assert.deepEqual(checkTarget(parseEntry("nope/nope"), null), []);
    assert.deepEqual(checkTarget(null, CATALOG), []);
  });

  test("accepts a listed model and allowed option", () => {
    assert.deepEqual(checkTarget(parseEntry("providerC/gamma-lite thought_level=high"), CATALOG), []);
  });

  test("rejects an unknown provider, a disabled provider, and an unlisted model", () => {
    assert.equal(checkTarget(parseEntry("nope/x"), CATALOG).length, 1);
    const disabled = checkTarget(parseEntry("providerDisabled/zeta"), CATALOG);
    assert.equal(disabled.length, 1);
    assert.match(disabled[0], /Provider instance is disabled/);
    assert.equal(checkTarget(parseEntry("providerB/beta-9"), CATALOG).length, 1);
  });

  test("rejects a provider that cannot run a cross-provider child", () => {
    const catalog = {
      providers: [{ providerInstanceId: "p", canRunChildTask: true, canRunCrossProviderChildTask: false, models: [{ id: "m" }] }],
    };
    assert.equal(checkTarget(parseEntry("p/m"), catalog).length, 1);
  });

  test("availability flags must be real booleans", () => {
    const provider = (flags) => ({ providers: [{ providerInstanceId: "p", models: [{ id: "m" }], ...flags }] });
    for (const flags of [
      { canRunChildTask: "false" },
      { canRunChildTask: "true" },
      { canRunChildTask: 1 },
      {},
      { canRunChildTask: true, canRunCrossProviderChildTask: "false" },
      { canRunChildTask: true, canRunCrossProviderChildTask: "true" },
      { canRunChildTask: true, canRunCrossProviderChildTask: null },
      { canRunChildTask: true, canRunCrossProviderChildTask: 0 },
    ]) {
      const problems = checkTarget(parseEntry("p/m"), provider(flags));
      assert.equal(problems.length, 1, JSON.stringify(flags));
      assert.match(problems[0], /cannot run a child task/, JSON.stringify(flags));
    }
    assert.deepEqual(checkTarget(parseEntry("p/m"), provider({ canRunChildTask: true })), []);
    assert.deepEqual(checkTarget(parseEntry("p/m"), provider({ canRunChildTask: true, canRunCrossProviderChildTask: true })), []);
  });

  test("rejects a missing option or a value the model does not offer", () => {
    assert.equal(checkTarget(parseEntry("providerC/gamma-lite thought_level=xhigh"), CATALOG).length, 1);
    assert.equal(checkTarget(parseEntry("providerC/gamma-lite effort=high"), CATALOG).length, 1);
    assert.equal(checkTarget(parseEntry("providerE/epsilon/epsilon-pro thinking=medium"), CATALOG).length, 1);
  });

  test("supports boolean and options-list option shapes", () => {
    const catalog = {
      providers: [
        {
          providerInstanceId: "p",
          canRunChildTask: true,
          models: [{ id: "m", options: [{ id: "b", type: "boolean" }, { id: "e", options: [{ id: "high" }] }] }],
        },
      ],
    };
    assert.deepEqual(checkTarget(parseEntry("p/m b=true e=high"), catalog), []);
    assert.equal(checkTarget(parseEntry("p/m b=yes"), catalog).length, 1);
    assert.equal(checkTarget(parseEntry("p/m e=low"), catalog).length, 1);
  });
});

// ------------------------------------------------------------ checkSheet

describe("checkSheet grammar", () => {
  test("an empty sheet runs on the defaults", () => {
    assert.deepEqual(check(parseSheet("")), { problems: [], warnings: [] });
    assert.deepEqual(check(parseSheet(""), null), { problems: [], warnings: [] });
  });

  test("each malformed line is a problem", () => {
    const cases = [
      [" architect: auto", /line 3: not a "<role>: <value>" line/],
      ["**architect**: auto", /not a "<role>: <value>" line/],
      ["director: auto", /"director" is not an hstack role/],
      ["visual: auto", /"visual" is not an hstack role \(expected architect, builder, or reviewer\)/],
      ["architect, builder: auto", /"architect, builder" is not an hstack role/],
      ["builder: auto, providerB/beta-lite", /builder: takes one entry, not a list/],
      ["builder: providerB", /builder: .*not a <provider>\/<model> target/],
      ["builder: auto effort=high", /builder: auto takes no target or options/],
      ["builder: providerB/beta-lite reasoningEffort=low reasoningEffort=low", /appears twice/],
    ];
    for (const [line, pattern] of cases) {
      const result = check(sheetOf(line), null);
      assert.ok(hasProblem(result, pattern), `${line}: ${result.problems.join(" | ")}`);
    }
  });

  test("a duplicated role is a problem", () => {
    const result = check(sheetOf("builder: auto", "builder: auto"), null);
    assert.ok(hasProblem(result, /line 4: "builder" appears twice; only one line may set it/));
  });

  test("meta lines must be version 1 and a known budget, once each", () => {
    assert.ok(hasProblem(check(parseSheet("# hstack-sheet: 2"), null), /version/));
    assert.ok(hasProblem(check(parseSheet("# budget: huge"), null), /budget/));
    assert.ok(hasProblem(check(parseSheet("# budget: small\n# budget: large"), null), /twice/));
    assert.ok(hasProblem(check(parseSheet("# hstack-sheet: 1\n# hstack-sheet: 1"), null), /twice/));
    assert.deepEqual(check(parseSheet("# hstack-sheet: 1\n# budget: small"), null).problems, []);
    assert.deepEqual(check(parseSheet("# omo-sheet: 1\n# budget: small"), null).problems, []); // legacy
    assert.ok(hasProblem(check(parseSheet("# omo-sheet: 2"), null), /version/)); // legacy
    assert.ok(hasProblem(check(parseSheet("# omo-sheet: 1\n# hstack-sheet: 1"), null), /twice/)); // legacy
  });

  test("reviewer cannot be an alias or take options", () => {
    for (const alias of INHERIT) {
      assert.ok(hasProblem(check(sheetOf(`reviewer: ${alias}`), null), /reviewer: cannot be inherit-parent or auto/));
    }
    const result = check(sheetOf("reviewer: providerB/beta-main reasoningEffort=xhigh"), CATALOG);
    assert.ok(hasProblem(result, /reviewer: takes no options; Review effort is set by Risk \(medium for untested R1\/standard R2, high for high-risk R2, xhigh for R3\)/));
  });

  test("non-reviewer roles take one reasoning option on the ladder", () => {
    assert.ok(hasProblem(check(sheetOf("builder: providerA/alpha-main effort=high fastMode=true"), null), /at most one option/));
    for (const option of ["fastMode=true", "serviceTier=priority", "ultracode=true"]) {
      const result = check(sheetOf(`builder: providerA/alpha-main ${option}`), null);
      assert.ok(hasProblem(result, /is not a reasoning option/), option);
    }
    for (const value of ["max", "ultra", "ultrathink", "persistent", "auto", "off"]) {
      const result = check(sheetOf(`architect: providerA/alpha-main effort=${value}`), null);
      assert.ok(hasProblem(result, /is not a sheet effort/), value);
    }
    for (const value of LADDER) {
      assert.deepEqual(check(sheetOf(`architect: providerA/alpha-main effort=${value}`)).problems, []);
    }
  });

  test("a builder without an option is fine", () => {
    assert.deepEqual(check(sheetOf("builder: providerA/alpha-lite")).problems, []);
  });

  test("aliases are fine for non-reviewer roles", () => {
    assert.deepEqual(check(sheetOf("architect: auto", "builder: inherit-parent"), null).problems, []);
  });
});

describe("checkSheet defaults", () => {
  test("broken or incomplete defaults are reported with a models.md prefix", () => {
    const defaults = parseSheet("architect: providerA/alpha-main effort=max\nreviewer: auto\nbogus line");
    const result = checkSheet(parseSheet(""), { defaults });
    assert.ok(hasProblem(result, /^models\.md: .*effort=max/));
    assert.ok(hasProblem(result, /^models\.md: .*reviewer: cannot be inherit-parent/));
    assert.ok(hasProblem(result, /^models\.md: .*not a "<role>: <value>" line/));
    assert.ok(hasProblem(result, /^models\.md: no default for "builder"/));
  });

  test("a default the catalog cannot run is reported only when no line overrides it", () => {
    const defaults = parseSheet(
      DEFAULTS_MD.split("\n").slice(3, 6).join("\n").replace("architect: providerA/alpha-main", "architect: providerA/alpha-0-gone"),
    );
    const result = checkSheet(parseSheet(""), { defaults, catalog: CATALOG });
    assert.ok(hasProblem(result, /^architect \(no line, default\): model "alpha-0-gone"/));
    const overridden = checkSheet(sheetOf("architect: providerA/alpha-lite effort=low"), { defaults, catalog: CATALOG });
    assert.deepEqual(overridden.problems, []);
  });
});

describe("checkSheet catalog", () => {
  test("gamma-lite cannot run at xhigh", () => {
    const result = check(sheetOf("architect: providerC/gamma-lite thought_level=xhigh"));
    assert.ok(hasProblem(result, /architect: .*does not offer thought_level=xhigh/));
    assert.deepEqual(check(sheetOf("architect: providerC/gamma-lite thought_level=high")).problems, []);
  });

  test("gamma-lite and epsilon-pro cannot review at xhigh and medium", () => {
    for (const target of ["providerC/gamma-lite", "providerE/epsilon/epsilon-pro"]) {
      const result = check(sheetOf(`reviewer: ${target}`));
      assert.ok(hasProblem(result, /cannot run Risk-scaled review at xhigh and medium/), target);
    }
    assert.deepEqual(check(sheetOf("reviewer: providerC/gamma-main")).problems, []);
  });

  test("epsilon-pro has no medium thinking", () => {
    assert.ok(hasProblem(check(sheetOf("builder: providerE/epsilon/epsilon-pro thinking=medium")), /does not offer thinking=medium/));
    assert.deepEqual(check(sheetOf("builder: providerE/epsilon/epsilon-pro thinking=high")).problems, []);
  });

  test("a disabled provider is a problem, without a catalog it is not checked", () => {
    const sheet = sheetOf("architect: providerDisabled/zeta-build");
    assert.ok(hasProblem(check(sheet), /architect: provider "providerDisabled" cannot run a child task \(Provider instance is disabled\.\)/));
    assert.deepEqual(check(sheet, null).problems, []);
  });

  test("a model missing from the catalog is a problem", () => {
    assert.ok(hasProblem(check(sheetOf("builder: providerA/alpha-missing")), /model "alpha-missing" is not listed/));
  });
});

describe("checkSheet families", () => {
  test("builder and reviewer cannot share a family, catalog or not", () => {
    for (const catalog of [CATALOG, null]) {
      const result = check(sheetOf("reviewer: providerA/alpha-lite"), catalog);
      assert.ok(hasProblem(result, /builder and reviewer cannot share model family "alpha"/));
    }
    const viaBuilder = check(sheetOf("builder: providerB/beta-lite reasoningEffort=low"), null);
    assert.ok(hasProblem(viaBuilder, /share model family "beta"/));
  });

  test("a second family on the same provider can review", () => {
    assert.deepEqual(check(sheetOf("reviewer: providerA/delta-pro")), { problems: [], warnings: [] });
  });

  test("an unknown family is a problem for reviewer and builder", () => {
    assert.ok(hasProblem(check(sheetOf("reviewer: providerE/default"), null), /reviewer: cannot tell the model family/));
    assert.ok(hasProblem(check(sheetOf("builder: providerE/default"), null), /builder: cannot tell the model family/));
  });

  test("an inherited builder cannot share the reviewer family", () => {
    const result = check(sheetOf("builder: inherit-parent", "reviewer: providerA/alpha-lite"));
    assert.ok(hasProblem(result, /share model family/));
  });

  test("no warning without inheritedModel or when families differ", () => {
    const sheet = sheetOf("builder: inherit-parent", "reviewer: providerA/alpha-lite");
    const { inheritedModel, ...noInherited } = CATALOG;
    assert.ok(inheritedModel);
    assert.deepEqual(check(sheet, noInherited).warnings, []);
    assert.deepEqual(check(sheetOf("builder: inherit-parent")).warnings, []);
  });
});

// ------------------------------------------------------------ draftSheet

describe("draftSheet", () => {
  const draft = (budget, current = null, catalog = CATALOG) => draftSheet({ defaults: DEFAULTS, budget, catalog, current });

  test("large with no current sheet writes only the header", () => {
    const { text, notes } = draft("large");
    assert.equal(
      text,
      [
        "# hstack model sheet. Run /hstack:setup to change your choices.",
        "# `inherit-parent` or `auto` runs that role on the Director's model (forbidden for reviewer).",
        "# hstack-sheet: 1",
        "# budget: large",
        "",
      ].join("\n"),
    );
    assert.deepEqual(notes, []);
  });

  test("medium and small lower architect and builder; reviewer never gets an effort", () => {
    assert.deepEqual(roleLines(draft("medium").text), [
      "architect: providerA/alpha-main effort=high",
      "builder: providerA/alpha-main effort=low",
    ]);
    assert.deepEqual(roleLines(draft("small").text), [
      "architect: providerA/alpha-main effort=medium",
      "builder: providerA/alpha-main effort=low",
    ]);
  });

  test("every budget's draft passes check and re-drafts byte-identically", () => {
    for (const budget of Object.keys(BUDGETS)) {
      const first = draft(budget);
      assert.deepEqual(check(parseSheet(first.text)), { problems: [], warnings: [] }, budget);
      const second = draft(budget, first.text);
      assert.equal(second.text, first.text, budget);
      assert.deepEqual(second.notes, [], budget);
    }
  });

  test("switching budget recomputes the default target's effort", () => {
    const medium = draft("medium").text;
    const { text, notes } = draft("large", medium);
    assert.deepEqual(roleLines(text), []);
    assert.ok(notes.some((n) => /^note: architect: .*effort=high.*effort=xhigh.*default/.test(n)));
  });

  test("keeps aliases and custom targets, re-scaling custom efforts with the catalog's option ID", () => {
    const current = sheetOf(
      "architect: auto",
      "builder: providerC/gamma-main thought_level=high",
      "reviewer: providerA/delta-pro",
    );
    const { text } = draft("medium", current);
    assert.deepEqual(roleLines(text), [
      "architect: auto",
      "builder: providerC/gamma-main thought_level=low",
      "reviewer: providerA/delta-pro",
    ]);
    assert.deepEqual(check(parseSheet(text)).problems, []);
    assert.equal(draft("medium", text).text, text);
  });

  test("clamps to the highest offered effort below the target", () => {
    const { text, notes } = draft("large", sheetOf("architect: providerC/gamma-lite thought_level=low"));
    assert.deepEqual(roleLines(text), ["architect: providerC/gamma-lite thought_level=high"]);
    assert.ok(notes.some((n) => /^note: architect: .*clamped to high/.test(n)));
    assert.deepEqual(check(parseSheet(text)).problems, []);
  });

  test("asks the user to choose when nothing is offered at or below the target", () => {
    const { text, notes } = draft("large", sheetOf("builder: providerE/epsilon/epsilon-pro thinking=high"));
    assert.deepEqual(roleLines(text), ["builder: providerE/epsilon/epsilon-pro thinking=high"]);
    assert.ok(notes.some((n) => /^choose: builder: .*epsilon-pro.*at or below medium/.test(n)));
  });

  test("asks the user to choose when no ladder value is offered", () => {
    const { text, notes } = draft("large", sheetOf("builder: providerE/epsilon/epsilon-lite thinking=max"));
    assert.deepEqual(roleLines(text), ["builder: providerE/epsilon/epsilon-lite"]);
    assert.ok(notes.some((n) => /^choose: builder: .*epsilon-lite/.test(n)));
  });

  test("a model without a reasoning option gets no option", () => {
    const { text } = draft("large", sheetOf("builder: providerE/default"));
    assert.deepEqual(roleLines(text), ["builder: providerE/default"]);
  });

  test("strips reviewer options with a note", () => {
    const { text, notes } = draft("large", sheetOf("reviewer: providerC/gamma-main thought_level=xhigh"));
    assert.deepEqual(roleLines(text), ["reviewer: providerC/gamma-main"]);
    assert.ok(notes.some((n) => /^note: reviewer: .*takes no options/.test(n)));
  });

  test("drops malformed, unknown, duplicate, and reviewer-alias lines with notes", () => {
    const current = sheetOf(
      "  builder: auto",
      "director: auto",
      "visual: providerB/beta-lite reasoningEffort=low",
      "architect: auto",
      "architect: providerC/gamma-main thought_level=low",
      "reviewer: auto",
      "builder: providerB",
    );
    const { text, notes } = draft("large", current);
    assert.deepEqual(roleLines(text), ["architect: auto"]);
    assert.equal(notes.filter((n) => n.startsWith("note: dropped line")).length, 6);
    const listDrop = draft("large", sheetOf("builder: auto, inherit-parent"));
    assert.ok(listDrop.notes.some((n) => /dropped line .* takes one entry, not a list/.test(n)));
  });

  test("invalid options on the default target are replaced by the budget effort", () => {
    const { text } = draft("large", sheetOf("builder: providerA/alpha-main fastMode=true"));
    assert.deepEqual(roleLines(text), []);
  });

  test("a model missing from the catalog surfaces as choose:", () => {
    const { text, notes } = draft("medium", sheetOf("builder: providerA/alpha-missing effort=high"));
    assert.deepEqual(roleLines(text)[1], "builder: providerA/alpha-missing effort=low");
    assert.ok(notes.some((n) => /^choose: .*alpha-missing/.test(n)));
  });

  test("a family clash surfaces as choose:", () => {
    const { notes } = draft("large", sheetOf("reviewer: providerA/alpha-lite"));
    assert.ok(notes.some((n) => /^choose: builder and reviewer cannot share model family "alpha"/.test(n)));
  });

  test("rejects an unknown budget", () => {
    assert.throws(() => draft("huge"), Error);
  });
});

// ------------------------------------------------------------ CLI

const run = (args, opts = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", ...opts });

describe("hstack-sheet CLI", () => {
  test("first setup on another machine saves a complete, independent sheet", () => {
    const config = mkdtempSync(join(tmp, "machine-"));
    const env = { ...process.env, XDG_CONFIG_HOME: config };
    const read = () => spawnSync("sh", [READ_SHEET], { env, encoding: "utf8" });
    const target = join(config, "hstack", "models.md");
    const catalog = file("local.json", JSON.stringify({
      providers: [{
        providerInstanceId: "local",
        canRunChildTask: true,
        models: [
          { id: "north", options: [effort("low", "high")] },
          { id: "south", options: [effort("medium", "xhigh")] },
        ],
      }],
    }));
    const current = file("selected.md", "architect: local/north\nbuilder: local/north\nreviewer: local/south\n");
    const args = ["draft", "--budget", "medium", "--catalog", catalog];
    assert.equal(read().status, 1);
    const result = run([...args, "--current", current]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(roleLines(result.stdout), [
      "architect: local/north effort=high",
      "builder: local/north effort=low",
      "reviewer: local/south",
    ]);
    const candidate = file("local-candidate.md", result.stdout);
    assert.equal(run(["check", candidate, "--catalog", catalog]).status, 0);
    assert.equal(run(["write", candidate, target]).status, 0);
    assert.equal(read().stdout, result.stdout);
    assert.equal(run([...args, "--current", target]).stdout, result.stdout);
  });

  test("check requires local selections", () => {
    const r = run(["check", "/dev/null"]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /reviewer: .*\/hstack:setup/);
  });

  test("check exits 1 with problems on stdout", () => {
    const sheet = file("bad.md", "reviewer: auto\n");
    const r = run(["check", sheet]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /reviewer: cannot be inherit-parent or auto/);
  });

  test("check with a catalog prints warnings before ok", () => {
    const catalog = file("catalog.json", JSON.stringify(CATALOG));
    const sheet = file("warn.md", "architect: auto\nbuilder: providerB/beta-main\nreviewer: providerA/alpha-lite\n");
    const r = run(["check", sheet, "--catalog", catalog]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = r.stdout.trim().split("\n");
    assert.match(out[0], /^warning: /);
    assert.match(out.at(-1), /^ok: /);
  });

  test("check reads a UTF-16LE sheet", () => {
    const sheet = join(tmp, "u16.md");
    writeFileSync(sheet, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("reviewer: auto\r\n", "utf16le")]));
    const r = run(["check", sheet]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /reviewer: cannot be inherit-parent/);
  });

  test("check honors --defaults", () => {
    const defaults = file("defaults.md", DEFAULTS_MD.replace("reviewer: providerB/beta-main", "reviewer: auto"));
    const r = run(["check", "/dev/null", "--defaults", defaults]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^models\.md: /m);
  });

  test("usage, IO, and JSON errors exit 2", () => {
    const badJson = file("bad.json", "{");
    const noProviders = file("np.json", "{}");
    for (const args of [
      [],
      ["frobnicate"],
      ["check"],
      ["check", "/dev/null", "/dev/null"],
      ["check", "/dev/null", "--bogus", "x"],
      ["check", "/dev/null", "--catalog"],
      ["check", join(tmp, "missing.md")],
      ["check", "/dev/null", "--catalog", badJson],
      ["check", "/dev/null", "--catalog", noProviders],
      ["check", "/dev/null", "--defaults", file("noblock.md", "nothing")],
      ["draft", "--catalog", noProviders],
      ["draft", "--budget", "large"],
      ["draft", "--budget", "huge", "--catalog", file("c2.json", JSON.stringify(CATALOG))],
      ["draft", "--budget", "large", "--budget", "small", "--catalog", file("c3.json", JSON.stringify(CATALOG))],
    ]) {
      const r = run(args);
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}`);
      assert.notEqual(r.stderr, "", args.join(" "));
    }
  });

  test("explicitly empty paths and values are usage errors, not omissions", () => {
    const catalog = file("ce.json", JSON.stringify(CATALOG));
    const sheet = file("ce.md", "builder: auto\n");
    for (const args of [
      ["check", sheet, "--catalog", ""],
      ["check", sheet, "--defaults", ""],
      ["check", ""],
      ["draft", "--budget", "large", "--catalog", ""],
      ["draft", "--budget", "", "--catalog", catalog],
      ["draft", "--budget", "large", "--catalog", catalog, "--current", ""],
      ["draft", "--budget", "large", "--catalog", catalog, "--defaults", ""],
    ]) {
      const r = run(args);
      assert.equal(r.status, 2, `${JSON.stringify(args)}: ${r.stdout}`);
      assert.match(r.stderr, /empty/, JSON.stringify(args));
    }
  });

  test("a catalog with a UTF-8 BOM parses and is checked", () => {
    const sheet = file("bomc.md", "architect: auto\nbuilder: auto\nreviewer: p/x\n");
    const json = '{"providers":[{"providerInstanceId":"p","canRunChildTask":true,"models":[{"id":"x","options":[{"id":"effort","values":["medium","xhigh"]}]}]}]}';
    const bom = file("bomc.json", Buffer.concat([BOM8, Buffer.from(json)]));
    const r = run(["check", sheet, "--catalog", bom]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /checked against the catalog/);
    const off = file("bomc-off.json", Buffer.concat([BOM8, Buffer.from(json.replace("true", '"false"'))]));
    const refused = run(["check", sheet, "--catalog", off]);
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    assert.match(refused.stdout, /cannot run a child task/);
  });

  test("malformed UTF-16LE and NUL bytes are read errors (exit 2)", () => {
    for (const [name, bytes] of [
      ["odd byte count", Buffer.from([0xff, 0xfe, 0x61])],
      ["odd byte count after text", Buffer.from([0xff, 0xfe, 0x61, 0x00, 0x62])],
      ["lone high surrogate", Buffer.concat([Buffer.from([0xff, 0xfe, 0x3d, 0xd8]), Buffer.from("a\n", "utf16le")])],
      ["lone low surrogate", Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, 0xdc]), Buffer.from("a\n", "utf16le")])],
      ["UTF-16LE NUL", u16("builder: au\0to\r\n")],
      ["UTF-8 NUL", Buffer.from("builder: au\0to\n")],
    ]) {
      const sheet = file(`bad16-${name.replace(/\W+/g, "-")}.md`, bytes);
      const r = run(["check", sheet]);
      assert.equal(r.status, 2, `${name}: ${r.stdout}`);
      assert.match(r.stderr, /UTF-16LE|NUL/, name);
      assert.ok(!r.stdout.includes("\0") && !r.stderr.includes("\0"), name);
    }
  });

  test("draft prints the candidate on stdout and notes on stderr", () => {
    const catalog = file("catalog.json", JSON.stringify(CATALOG));
    const current = file("cur.md", ["architect: providerC/gamma-lite", ...choices.slice(1)].join("\n"));
    const r = run(["draft", "--budget", "large", "--catalog", catalog, "--current", current]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(roleLines(r.stdout)[0], "architect: providerC/gamma-lite thought_level=high");
    assert.equal(roleLines(r.stdout).length, 3);
    assert.match(r.stderr, /^note: architect: .*clamped/m);
    const recheck = run(["check", file("cand.md", r.stdout), "--catalog", catalog]);
    assert.equal(recheck.status, 0, recheck.stdout);
  });

  test("runs through a symlink", () => {
    const link = join(tmp, "hstack-sheet-link.mjs");
    symlinkSync(CLI, link);
    const r = spawnSync(process.execPath, [link, "check", file("complete.md", choices.join("\n"))], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^ok: /);
  });

  test("importing the module does not run the CLI", () => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(CLI)}); console.log("imported")`], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "imported\n");
  });
});

// ------------------------------------------------------------ read-sheet.sh

const BOM8 = Buffer.from([0xef, 0xbb, 0xbf]);
const u16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
const readSheet = (args, env = {}, opts = {}) =>
  spawnSync("sh", [READ_SHEET, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: join(tmp, "home"), ...env },
    ...opts,
  });

describe("read-sheet.sh", () => {
  const cases = [
    ["plain UTF-8", Buffer.from("architect: auto\nbuilder: auto\n"), "architect: auto\nbuilder: auto\n"],
    ["UTF-8 BOM", Buffer.concat([BOM8, Buffer.from("architect: auto\n")]), "architect: auto\n"],
    ["CRLF", Buffer.from("a: b\r\nc: d\r\n"), "a: b\nc: d\n"],
    ["no trailing newline", Buffer.from("a: b\nc: d"), "a: b\nc: d\n"],
    ["empty", Buffer.alloc(0), ""],
    ["whitespace only", Buffer.from("  \n"), "  \n"],
    ["blank lines kept", Buffer.from("a\n\nb\n"), "a\n\nb\n"],
    ["only the line-ending CR is removed", Buffer.from("a\rb\r\n"), "a\rb\n"],
    ["UTF-16LE with CRLF", u16("# budget: small\r\narchitect: auto\r\n"), "# budget: small\narchitect: auto\n"],
    ["UTF-16LE without trailing newline", u16("a: b\r\n\r\nc: d"), "a: b\n\nc: d\n"],
    ["UTF-16LE non-ASCII", u16("# 모델\r\n"), "# 모델\n"],
  ];
  for (const [name, bytes, expected] of cases) {
    test(`decodes ${name}`, () => {
      const path = join(tmp, `rs-${name.replace(/\W+/g, "-")}.md`);
      writeFileSync(path, bytes);
      const r = readSheet([path]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, expected);
    });
  }

  test("decoded output passes through hstack-sheet check", () => {
    const path = join(tmp, "rs-check.md");
    writeFileSync(path, u16("﻿# hstack-sheet: 1\r\n" + choices.join("\r\n")));
    const decoded = file("rs-decoded.md", readSheet([path]).stdout);
    assert.equal(run(["check", decoded]).status, 0);
  });

  test("undecodable UTF-16LE exits 3 and prints nothing", () => {
    for (const bytes of [[0xff, 0xfe, 0x61, 0x00, 0x62], [0xff, 0xfe, 0x61]]) {
      const path = join(tmp, "rs-odd.md");
      writeFileSync(path, Buffer.from(bytes));
      const r = readSheet([path]);
      assert.equal(r.status, 3, bytes.join(","));
      assert.equal(r.stdout, "", bytes.join(","));
    }
  });

  test("only a missing path exits 1, silently", () => {
    const r = readSheet([join(tmp, "rs-missing.md")]);
    assert.equal(r.status, 1);
    assert.equal(r.stdout + r.stderr, "");
  });

  test("a directory, dangling symlink, or FIFO exits 4 with a diagnostic", () => {
    const dangling = join(tmp, "rs-dangling.md");
    symlinkSync(join(tmp, "nowhere"), dangling);
    const fifo = join(tmp, "rs-fifo.md");
    assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
    for (const path of [tmp, dangling, fifo]) {
      const r = readSheet([path], {}, { timeout: 3000 });
      assert.equal(r.error, undefined, `${path}: ${r.error}`);
      assert.equal(r.status, 4, path);
      assert.equal(r.stdout, "", path);
      assert.match(r.stderr, /^read-sheet\.sh: .+/, path);
    }
  });

  test("an unreadable sheet exits 4 with a diagnostic", { skip: process.getuid?.() === 0 ? "root can read everything" : false }, () => {
    for (const mode of [0o000, 0o200]) {
      const path = file(`rs-locked-${mode}.md`, "a: b\n");
      chmodSync(path, mode);
      try {
        const r = readSheet([path]);
        assert.equal(r.status, 4, mode.toString(8));
        assert.equal(r.stdout, "");
        assert.match(r.stderr, /not readable/);
      } finally {
        chmodSync(path, 0o644);
      }
    }
  });

  test("an inaccessible or non-directory ancestor exits 4 with a diagnostic", () => {
    const fileAncestor = file("rs-not-a-dir", "x\n");
    const beneathFile = readSheet([join(fileAncestor, "models.md")]);
    assert.equal(beneathFile.status, 4);
    assert.equal(beneathFile.stdout, "");
    assert.match(beneathFile.stderr, /not a directory/);

    if (process.getuid?.() === 0) return;
    const locked = mkdtempSync(join(tmp, "rs-locked-"));
    const nested = join(locked, "sub");
    mkdirSync(nested);
    writeFileSync(join(locked, "saved"), "builder: auto\n");
    writeFileSync(join(nested, "models.md"), "builder: auto\n");
    chmodSync(locked, 0o600);
    try {
      for (const target of [join(locked, "saved"), join(nested, "models.md")]) {
        const r = readSheet([target]);
        assert.equal(r.status, 4, target);
        assert.equal(r.stdout, "", target);
        assert.match(r.stderr, /not searchable/, target);
      }
    } finally {
      chmodSync(locked, 0o700);
    }

    const nlBase = mkdtempSync(join(tmp, "rs-nl-"));
    const nlLocked = join(nlBase, "locked\n");
    mkdirSync(join(nlLocked, "hstack"), { recursive: true });
    writeFileSync(join(nlLocked, "hstack", "models.md"), "builder: auto\n");
    chmodSync(nlLocked, 0o600);
    try {
      const rNl = readSheet([], { XDG_CONFIG_HOME: nlLocked });
      assert.equal(rNl.status, 4);
      assert.equal(rNl.stdout, "");
      assert.match(rNl.stderr, /not searchable/);
    } finally {
      chmodSync(nlLocked, 0o700);
    }
  });

  test("a NUL byte in UTF-8 or UTF-16LE exits 3 instead of being dropped", () => {
    for (const [name, bytes] of [
      ["utf8", Buffer.from("builder: au\0to\n")],
      ["utf16", u16("\ufeffbuilder: au\0to\r\n")],
    ]) {
      const path = join(tmp, `rs-nul-${name}.md`);
      writeFileSync(path, bytes);
      const r = readSheet([path]);
      assert.equal(r.status, 3, name);
      assert.equal(r.stdout, "", name);
      assert.match(r.stderr, /NUL/, name);
    }
  });

  test("reads through a symlink to the target", () => {
    const target = file("rs-target.md", "a: b\r\n");
    const link = join(tmp, "rs-link.md");
    symlinkSync(target, link);
    assert.equal(readSheet([link]).stdout, "a: b\n");
  });

  test("a file name starting with a dash is a file", () => {
    const r = spawnSync("sh", [READ_SHEET, "-dash.md"], { cwd: tmp, encoding: "utf8" });
    assert.equal(r.status, 1);
    writeFileSync(join(tmp, "-dash.md"), "a: b\n");
    const ok = spawnSync("sh", [READ_SHEET, "-dash.md"], { cwd: tmp, encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, "a: b\n");
  });

  test("--path follows XDG_CONFIG_HOME only when it is absolute", () => {
    const home = join(tmp, "home");
    const xdg = join(tmp, "xdg");
    const expectations = [
      [{}, `${home}/.config/hstack/models.md`],
      [{ XDG_CONFIG_HOME: "" }, `${home}/.config/hstack/models.md`],
      [{ XDG_CONFIG_HOME: "relative/cfg" }, `${home}/.config/hstack/models.md`],
      [{ XDG_CONFIG_HOME: xdg }, `${xdg}/hstack/models.md`],
    ];
    for (const [env, expected] of expectations) {
      const r = readSheet(["--path"], env);
      assert.equal(r.status, 0, JSON.stringify(env));
      assert.equal(r.stdout, `${expected}\n`, JSON.stringify(env));
    }
  });

  test("with no arguments it reads the resolved path", () => {
    const xdg = join(tmp, "xdg-read");
    assert.equal(readSheet([], { XDG_CONFIG_HOME: xdg }).status, 1);
    mkdirSync(join(xdg, "hstack"), { recursive: true });
    writeFileSync(join(xdg, "hstack", "models.md"), "builder: auto\r\n");
    const r = readSheet([], { XDG_CONFIG_HOME: xdg });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "builder: auto\n");
  });

  test("a pre-rename sheet is read until the new one exists, and is never modified", () => {
    const xdg = join(tmp, "xdg-legacy");
    const env = { XDG_CONFIG_HOME: xdg };
    const legacy = join(xdg, "oh-my-orchestration", "models.md"); // legacy
    const current = join(xdg, "hstack", "models.md");
    const body = "# omo-sheet: 1\n# budget: small\nreviewer: local/south\n"; // legacy
    mkdirSync(join(legacy, ".."), { recursive: true });
    writeFileSync(legacy, body);

    const old = readSheet([], env);
    assert.equal(old.status, 0, old.stderr);
    assert.equal(old.stdout, body);
    assert.ok(old.stderr.includes(legacy) && old.stderr.includes(current));
    assert.equal(readSheet(["--path"], env).stdout, `${current}\n`);
    assert.equal(readSheet([current], env).status, 1, "an explicit file has no fallback");

    assert.equal(run(["write", file("migrated.md", "reviewer: local/north\n"), current]).status, 0);
    const moved = readSheet([], env);
    assert.equal(moved.stdout, "reviewer: local/north\n");
    assert.equal(moved.stderr, "");
    assert.equal(readFileSync(legacy, "utf8"), body);
  });

  test("a broken new sheet is an error, not a reason to read the pre-rename one", () => {
    const xdg = join(tmp, "xdg-broken");
    mkdirSync(join(xdg, "hstack", "models.md"), { recursive: true });
    mkdirSync(join(xdg, "oh-my-orchestration")); // legacy
    writeFileSync(join(xdg, "oh-my-orchestration", "models.md"), "builder: auto\n"); // legacy
    assert.equal(readSheet([], { XDG_CONFIG_HOME: xdg }).status, 4);
  });

  test("bad arguments exit 2 with usage", () => {
    const path = file("rs-args.md", "a: b\n");
    for (const args of [["--", path], [path, path], ["--bogus"], ["--path", "extra"]]) {
      const r = readSheet(args);
      assert.equal(r.status, 2, args.join(" "));
      assert.match(r.stderr, /usage/);
    }
  });

  test("runs under dash and bash alike", () => {
    const path = join(tmp, "rs-shells.md");
    writeFileSync(path, u16("a: b\r\n"));
    for (const shell of ["dash", "bash", "busybox sh"]) {
      const [cmd, ...pre] = shell.split(" ");
      const r = spawnSync(cmd, [...pre, READ_SHEET, path], { encoding: "utf8" });
      if (r.error?.code === "ENOENT") continue;
      assert.equal(r.status, 0, `${shell}: ${r.stderr}`);
      assert.equal(r.stdout, "a: b\n", shell);
    }
  });
});

// ------------------------------------------------------------ documented shell commands

// The fenced ```sh block under "### 5. Write the sheet" in SKILL.md.
function writeBlock() {
  const text = readFileSync(SKILL_MD, "utf8");
  const step = text.split(/^### /m).find((section) => section.startsWith("5. Write the sheet"));
  assert.ok(step, "SKILL.md has a step 5");
  const blocks = [...step.matchAll(/^```sh\n([\s\S]*?)^```$/gm)].map((m) => m[1]);
  assert.equal(blocks.length, 1, "step 5 holds exactly one sh block");
  return blocks[0];
}

describe("documented shell commands", () => {
  const VARS = ["skills_root", "tmp", "sheet"];

  test("every $skills_root, $tmp, and $sheet use is double-quoted and no <placeholder> paths remain", () => {
    for (const path of [SKILL_MD, MODELS_MD]) {
      const text = readFileSync(path, "utf8");
      for (const name of VARS) {
        for (const m of text.matchAll(new RegExp(`\\$\\{?${name}\\b`, "g"))) {
          assert.equal(text[m.index - 1], '"', `${path}: unquoted ${m[0]} near "${text.slice(m.index - 20, m.index + 20)}"`);
        }
      }
      assert.doesNotMatch(text, /<(?:tmp|sheet|skills-root)>/, path);
      assert.doesNotMatch(text, /cat [^`\n]*> *"?\$sheet/, path);
    }
  });

  test("the documented --path capture survives a skills root with spaces and $(...)", () => {
    const text = readFileSync(SKILL_MD, "utf8");
    const capture = /`(sheet=\$\(sh "\$skills_root\/hstack-setup\/scripts\/read-sheet\.sh" --path\))`/.exec(text);
    assert.ok(capture, "SKILL.md shows the sheet=$(... --path) capture");
    const root = join(tmp, "doc root $(echo pwned)");
    mkdirSync(root, { recursive: true });
    symlinkSync(join(SKILLS_ROOT, "hstack-setup"), join(root, "hstack-setup"));
    const xdg = join(tmp, "doc xdg $(echo pwned)");
    const r = spawnSync("sh", ["-c", `${capture[1]} && printf '%s' "$sheet"`], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: join(tmp, "home"), XDG_CONFIG_HOME: xdg, skills_root: root },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${xdg}/hstack/models.md`);
  });

  const runWrite = (tmpDir, sheet, extra = {}) =>
    spawnSync("sh", ["-c", writeBlock()], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, skills_root: SKILLS_ROOT, tmp: tmpDir, sheet },
      ...extra,
    });

  test("the step 5 write copies the candidate to a path with spaces and $(...)", () => {
    const work = join(tmp, "w tmp $(echo pwned)");
    mkdirSync(work, { recursive: true });
    writeFileSync(join(work, "candidate.md"), "# budget: small\n");
    const sheet = join(tmp, "w cfg $(echo pwned)", "hstack", "models.md");
    const r = runWrite(work, sheet);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(sheet, "utf8"), "# budget: small\n");
  });

  test("the step 5 write goes through a symlink and keeps it", () => {
    const work = mkdtempSync(join(tmp, "wl-"));
    writeFileSync(join(work, "candidate.md"), "# budget: medium\n");
    const target = file("wl-target.md", "builder: auto\n");
    const sheet = join(work, "models.md");
    symlinkSync(target, sheet);
    const r = runWrite(work, sheet);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(lstatSync(sheet).isSymbolicLink());
    assert.equal(readlinkSync(sheet), target);
    assert.equal(readFileSync(target, "utf8"), "# budget: medium\n");
  });

  test("the step 5 write follows symlinks with .. through a symlinked dir without clobbering unrelated files", () => {
    const work = mkdtempSync(join(tmp, "wsym-"));
    mkdirSync(join(work, "real", "sub"), { recursive: true });
    symlinkSync("real/sub", join(work, "link"));
    symlinkSync("link/../sheet", join(work, "models.md"));
    writeFileSync(join(work, "real", "sheet"), "actual\n");
    writeFileSync(join(work, "sheet"), "unrelated\n");
    writeFileSync(join(work, "candidate.md"), "new\n");
    const r = runWrite(work, join(work, "models.md"));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(work, "real", "sheet"), "utf8"), "new\n");
    assert.equal(readFileSync(join(work, "sheet"), "utf8"), "unrelated\n");
  });

  test("the step 5 write refuses an unwritable (read-only) existing sheet", () => {
    if (process.getuid?.() === 0) return;
    const work = mkdtempSync(join(tmp, "wro-"));
    const sheet = join(work, "models.md");
    writeFileSync(sheet, "old\n");
    writeFileSync(join(work, "candidate.md"), "new\n");
    chmodSync(sheet, 0o444);
    try {
      const r = runWrite(work, sheet);
      assert.notEqual(r.status, 0);
      assert.equal(readFileSync(sheet, "utf8"), "old\n");
    } finally {
      chmodSync(sheet, 0o644);
    }
  });

  test("the step 5 write fails without truncating the existing sheet when writing fails (ulimit -f 0)", () => {
    const work = mkdtempSync(join(tmp, "wu-"));
    const destDir = mkdtempSync(join(tmp, "wud-"));
    writeFileSync(join(work, "candidate.md"), "builder: auto\n");
    const sheet = join(destDir, "models.md");
    writeFileSync(sheet, "builder: inherit-parent\n");
    const r = spawnSync("sh", ["-c", `trap '' XFSZ; ulimit -f 0; ${writeBlock()}`], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, skills_root: SKILLS_ROOT, tmp: work, sheet },
    });
    assert.notEqual(r.status, 0);
    assert.equal(readFileSync(sheet, "utf8"), "builder: inherit-parent\n");
    assert.deepEqual(readdirSync(destDir), ["models.md"]);
  });

  test("the step 5 write refuses a FIFO, directory, or dangling symlink without hanging", () => {
    const work = mkdtempSync(join(tmp, "wf-"));
    writeFileSync(join(work, "candidate.md"), "builder: auto\n");

    const fifo = join(work, "sheet.fifo");
    const mk = spawnSync("mkfifo", [fifo], { encoding: "utf8" });
    assert.equal(mk.status, 0, mk.stderr);
    const rFifo = runWrite(work, fifo, { timeout: 2000 });
    assert.equal(rFifo.signal, null, "writing to a FIFO must refuse immediately, not hang");
    assert.notEqual(rFifo.status, 0);

    const dir = join(work, "sheet.dir");
    mkdirSync(dir);
    const rDir = runWrite(work, dir, { timeout: 2000 });
    assert.notEqual(rDir.status, 0);

    const danglingTarget = join(work, "never-created.md");
    const dangling = join(work, "dangling.md");
    symlinkSync(danglingTarget, dangling);
    const rDangling = runWrite(work, dangling, { timeout: 2000 });
    assert.notEqual(rDangling.status, 0);
    assert.throws(() => lstatSync(danglingTarget), { code: "ENOENT" });
  });

  test("the step 5 write fails and leaves the sheet untouched when the candidate is missing or unreadable", () => {
    const work = mkdtempSync(join(tmp, "wm-"));
    const sheet = file("wm-sheet.md", "builder: auto\n");
    const missing = runWrite(work, sheet);
    assert.notEqual(missing.status, 0);
    assert.equal(readFileSync(sheet, "utf8"), "builder: auto\n");
    mkdirSync(join(work, "candidate.md"));
    const dir = runWrite(work, sheet);
    assert.notEqual(dir.status, 0);
    assert.equal(readFileSync(sheet, "utf8"), "builder: auto\n");
    if (process.getuid?.() !== 0) {
      rmSync(join(work, "candidate.md"), { recursive: true });
      writeFileSync(join(work, "candidate.md"), "x\n");
      chmodSync(join(work, "candidate.md"), 0o000);
      const locked = runWrite(work, sheet);
      assert.notEqual(locked.status, 0);
      assert.equal(readFileSync(sheet, "utf8"), "builder: auto\n");
    }
  });
});
