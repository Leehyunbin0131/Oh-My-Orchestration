#!/usr/bin/env node
/**
 * Generate minimalist SVG token-usage comparison charts for
 * README.md (assets/token-comparison.svg) and README.ko.md (assets/token-comparison-ko.svg).
 *
 * Pure Node.js ESM with zero external dependencies.
 * Data source: dgpt-cli (4616436e, packages/tui, L1-L4, Node v26.15.0),
 * publicly recorded in Issue #8, PR #9 (f9e046d), and PR #12 (b467ddb).
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = dirname(HERE);

const DATA = [
  {
    id: "single",
    tokens: 3_764_032,
    valueLabel: "3.76M",
    color: "#64748B",
    en: "Single model",
    ko: "싱글 모델",
  },
  {
    id: "legacy",
    tokens: 23_398_699,
    valueLabel: "23.40M",
    color: "#E11D48",
    en: "Previous orchestration",
    ko: "기존 오케스트레이션",
  },
  {
    id: "hstack",
    tokens: 3_826_080,
    valueLabel: "3.83M",
    color: "#059669",
    en: "hstack",
    ko: "hstack",
  },
];

const TITLES = {
  en: "Token Usage",
  ko: "토큰 소모량",
};

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderSvg(lang) {
  const title = TITLES[lang];
  const W = 640;
  const H = 166;
  const padX = 24;
  const labelW = 164;
  const plotX = padX + labelW;
  const plotW = 372;
  const maxVal = 24_000_000;
  const rowStartY = 54;
  const rowStep = 34;
  const barH = 22;

  const singleX = plotX + (DATA[0].tokens / maxVal) * plotW;

  const fontSans =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Noto Sans KR', Helvetica, Arial, sans-serif";
  const fontMono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

  const rows = DATA.map((d, i) => {
    const y = rowStartY + i * rowStep;
    const barW = Math.max(4, Math.round(((d.tokens / maxVal) * plotW) * 10) / 10);
    const valX = Math.round((plotX + barW + 10) * 10) / 10;
    const isHstack = d.id === "hstack";
    const nameWeight = isHstack ? "700" : "600";
    const nameColor = isHstack ? "#047857" : "#0F172A";

    return [
      `  <text x="${padX}" y="${y + 15.5}" font-family="${fontSans}" font-size="13" font-weight="${nameWeight}" fill="${nameColor}">${esc(d[lang])}</text>`,
      `  <rect x="${plotX}" y="${y}" width="${barW}" height="${barH}" rx="5" fill="${d.color}"/>`,
      `  <text x="${valX}" y="${y + 15.5}" font-family="${fontMono}" font-size="12.5" font-weight="700" fill="#0F172A">${esc(d.valueLabel)}</text>`,
    ].join("\n");
  }).join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>
  <text x="${padX}" y="32" font-family="${fontSans}" font-size="14" font-weight="700" fill="#0F172A">${esc(title)}</text>
  <line x1="${singleX.toFixed(1)}" y1="${rowStartY - 4}" x2="${singleX.toFixed(1)}" y2="${rowStartY + 2 * rowStep + barH + 4}" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="3 3"/>
${rows}
</svg>
`;
}

writeFileSync(join(ASSETS_DIR, "token-comparison.svg"), renderSvg("en"), "utf8");
writeFileSync(join(ASSETS_DIR, "token-comparison-ko.svg"), renderSvg("ko"), "utf8");
console.log("Generated minimalist assets/token-comparison.svg and assets/token-comparison-ko.svg");
