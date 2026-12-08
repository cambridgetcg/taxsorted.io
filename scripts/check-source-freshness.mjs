#!/usr/bin/env node
/**
 * Checks every tracked source-review deadline (`reviewDueOn` / `REVIEW_DUE_ON`)
 * across engine, API and frontend codebases so expiring primary sources trigger
 * an alert before runtime `source_review_required` / `source-overdue` stops hit.
 *
 * Also scans runtime source trees for any unregistered literal `reviewDueOn` /
 * `REVIEW_DUE_ON` ISO date so new source-freshness gates cannot escape CI.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export const SOURCE_LEDGERS = [
  {
    id: "uk.mtd-income-tax.readiness",
    file: "engine/jurisdictions/uk/expert/mtd-income-tax.ts",
    reviewedPattern: /const\s+retrievedOn\s*=\s*"(\d{4}-\d{2}-\d{2})"/,
    duePattern: /const\s+reviewDueOn\s*=\s*"(\d{4}-\d{2}-\d{2})"/,
    paidApiSurface: true,
    owner: "TaxSorted UK tax rules",
    note: "PG-02 admitted MTD Income Tax source ledger (10 primary sources)",
  },
  {
    id: "uk.itsa.trading-allowance-position",
    file: "engine/jurisdictions/uk/itsa/trading-allowance-position.ts",
    reviewedPattern: /reviewedOn:\s*"(\d{4}-\d{2}-\d{2})"/,
    duePattern: /reviewDueOn:\s*"(\d{4}-\d{2}-\d{2})"/,
    paidApiSurface: false,
    owner: "TaxSorted UK tax rules",
    note: "Trading allowance vs ordinary-deduction ruleset (/plan)",
  },
  {
    id: "uk.recourse.put-it-right",
    file: "frontend/src/app/put-it-right/source-freshness.tsx",
    reviewedPattern: /const\s+REVIEWED_ON\s*=\s*"(\d{4}-\d{2}-\d{2})"/,
    duePattern: /const\s+REVIEW_DUE_ON\s*=\s*"(\d{4}-\d{2}-\d{2})"/,
    paidApiSurface: false,
    owner: "TaxSorted UK tax rules",
    note: "Official challenge, appeal and payment-help routes (/put-it-right)",
  },
];

const SCAN_ROOTS = ["engine", "api/src", "frontend/src"];
const SKIP_DIRS = new Set(["node_modules", "__tests__", "out", ".next", "dist"]);
const LITERAL_REVIEW_DUE_RE = /\b(?:reviewDueOn|REVIEW_DUE_ON)\b\s*[:=]\s*["'](\d{4}-\d{2}-\d{2})["']/;

export function parseIsoDateUtc(value) {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

export function diffCalendarDays(fromIso, toIso) {
  const fromUtc = parseIsoDateUtc(fromIso);
  const toUtc = parseIsoDateUtc(toIso);
  if (fromUtc === null || toUtc === null) {
    throw new Error(`Invalid ISO calendar date in comparison: ${fromIso} vs ${toIso}`);
  }
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

function walkSourceFiles(rootDir, relativeDir, out) {
  const absoluteDir = path.join(rootDir, relativeDir);
  let entries;
  try {
    entries = readdirSync(absoluteDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkSourceFiles(rootDir, path.posix.join(relativeDir, entry.name), out);
    } else if (entry.isFile()) {
      if (!/\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(entry.name)) continue;
      if (/\.test\./.test(entry.name)) continue;
      out.push(path.posix.join(relativeDir, entry.name));
    }
  }
}

export function findUntrackedReviewDueFiles(rootDir, ledgers = SOURCE_LEDGERS) {
  const tracked = new Set(ledgers.map((ledger) => ledger.file));
  const files = [];
  for (const scanRoot of SCAN_ROOTS) {
    walkSourceFiles(rootDir, scanRoot, files);
  }
  const untracked = [];
  for (const relPath of files) {
    if (tracked.has(relPath)) continue;
    const text = readFileSync(path.join(rootDir, relPath), "utf8");
    const match = LITERAL_REVIEW_DUE_RE.exec(text);
    if (match) {
      untracked.push({ file: relPath, reviewDueOn: match[1] });
    }
  }
  return untracked;
}

export function evaluateSourceFreshness({
  rootDir,
  asOf = new Date().toISOString().slice(0, 10),
  warnDays = 14,
  scope = "all",
  ledgers = SOURCE_LEDGERS,
} = {}) {
  if (parseIsoDateUtc(asOf) === null) {
    throw new Error(`Invalid --as-of ISO date: ${asOf}`);
  }
  if (!Number.isInteger(warnDays) || warnDays < 0) {
    throw new Error(`Invalid --warn-days integer: ${warnDays}`);
  }
  if (scope !== "all" && scope !== "paid-api") {
    throw new Error(`Invalid --scope value: ${scope} (expected all or paid-api)`);
  }

  const results = [];
  const errors = [];

  for (const ledger of ledgers) {
    if (scope === "paid-api" && !ledger.paidApiSurface) continue;
    const absPath = path.join(rootDir, ledger.file);
    let content;
    try {
      statSync(absPath);
      content = readFileSync(absPath, "utf8");
    } catch {
      errors.push(`Missing tracked ledger file: ${ledger.file}`);
      continue;
    }

    const reviewedMatch = ledger.reviewedPattern.exec(content);
    const dueMatch = ledger.duePattern.exec(content);
    if (!reviewedMatch || !dueMatch) {
      errors.push(`Could not extract reviewed/due dates from ${ledger.file}`);
      continue;
    }

    const reviewedOn = reviewedMatch[1];
    const reviewDueOn = dueMatch[1];
    if (parseIsoDateUtc(reviewedOn) === null || parseIsoDateUtc(reviewDueOn) === null) {
      errors.push(`Malformed calendar date in ${ledger.file}: reviewedOn=${reviewedOn}, reviewDueOn=${reviewDueOn}`);
      continue;
    }
    if (diffCalendarDays(reviewedOn, reviewDueOn) < 0) {
      errors.push(`reviewDueOn (${reviewDueOn}) precedes reviewedOn (${reviewedOn}) in ${ledger.file}`);
      continue;
    }

    const daysRemaining = diffCalendarDays(asOf, reviewDueOn);
    const status = daysRemaining < 0
      ? "overdue"
      : daysRemaining <= warnDays
        ? "expiring-soon"
        : "fresh";

    results.push({
      id: ledger.id,
      file: ledger.file,
      paidApiSurface: ledger.paidApiSurface,
      owner: ledger.owner,
      note: ledger.note,
      reviewedOn,
      reviewDueOn,
      daysRemaining,
      status,
    });
  }

  const untracked = findUntrackedReviewDueFiles(rootDir, ledgers);
  for (const item of untracked) {
    errors.push(
      `Untracked reviewDueOn literal (${item.reviewDueOn}) found in ${item.file}. Register it in scripts/check-source-freshness.mjs.`,
    );
  }

  const summary = {
    asOf,
    warnDays,
    scope,
    total: results.length,
    fresh: results.filter((r) => r.status === "fresh").length,
    expiringSoon: results.filter((r) => r.status === "expiring-soon").length,
    overdue: results.filter((r) => r.status === "overdue").length,
    untrackedCount: untracked.length,
    errors,
    ledgers: results,
  };

  return summary;
}

export function shouldFail(summary, failOn = "none") {
  if (summary.errors.length > 0) return true;
  if (failOn === "none") return false;
  if (failOn === "overdue") return summary.overdue > 0;
  if (failOn === "expiring") return summary.overdue > 0 || summary.expiringSoon > 0;
  throw new Error(`Invalid --fail-on value: ${failOn} (expected none, overdue, or expiring)`);
}

function parseArgs(argv) {
  const opts = {
    asOf: new Date().toISOString().slice(0, 10),
    warnDays: 14,
    failOn: "none",
    scope: "all",
    json: false,
  };
  for (const arg of argv) {
    if (arg === "--json") {
      opts.json = true;
    } else if (arg.startsWith("--as-of=")) {
      opts.asOf = arg.slice("--as-of=".length);
    } else if (arg.startsWith("--warn-days=")) {
      opts.warnDays = Number(arg.slice("--warn-days=".length));
    } else if (arg.startsWith("--fail-on=")) {
      opts.failOn = arg.slice("--fail-on=".length);
    } else if (arg.startsWith("--scope=")) {
      opts.scope = arg.slice("--scope=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function formatTextReport(summary, failOn) {
  const lines = [
    `Source freshness check (asOf=${summary.asOf}, warnDays=${summary.warnDays}, scope=${summary.scope}, failOn=${failOn})`,
    "",
  ];
  for (const item of summary.ledgers) {
    const surface = item.paidApiSurface ? "paid-api" : "local/web";
    const timing = item.daysRemaining < 0
      ? `${Math.abs(item.daysRemaining)}d overdue`
      : `${item.daysRemaining}d remaining`;
    lines.push(
      `  [${item.status.toUpperCase()}] ${item.id} (${surface}) — reviewed ${item.reviewedOn}, due ${item.reviewDueOn} (${timing}) [${item.file}]`,
    );
  }
  if (summary.errors.length > 0) {
    lines.push("", "Structural errors:");
    for (const err of summary.errors) lines.push(`  - ${err}`);
  }
  return lines.join("\n");
}

function emitGithubAnnotations(summary, failOn) {
  if (process.env.GITHUB_ACTIONS !== "true") return;
  for (const item of summary.ledgers) {
    if (item.status === "overdue") {
      const level = failOn === "none" ? "warning" : "error";
      console.log(
        `::${level} file=${item.file}::Source review overdue for ${item.id}: due ${item.reviewDueOn} (${Math.abs(item.daysRemaining)}d past due as of ${summary.asOf}).`,
      );
    } else if (item.status === "expiring-soon") {
      const level = failOn === "expiring" ? "error" : "warning";
      console.log(
        `::${level} file=${item.file}::Source review expiring soon for ${item.id}: due ${item.reviewDueOn} (${item.daysRemaining}d remaining as of ${summary.asOf}).`,
      );
    }
  }
  for (const err of summary.errors) {
    console.log(`::error::${err}`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const summary = evaluateSourceFreshness({
      rootDir,
      asOf: opts.asOf,
      warnDays: opts.warnDays,
      scope: opts.scope,
    });
    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(formatTextReport(summary, opts.failOn));
      emitGithubAnnotations(summary, opts.failOn);
    }
    if (shouldFail(summary, opts.failOn)) {
      process.exit(1);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}
