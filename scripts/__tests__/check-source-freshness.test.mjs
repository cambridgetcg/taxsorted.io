import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  diffCalendarDays,
  evaluateSourceFreshness,
  parseIsoDateUtc,
  shouldFail,
  SOURCE_LEDGERS,
} from "../check-source-freshness.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

function createFixtureRepo(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "taxsorted-freshness-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, content] of Object.entries(files)) {
    const abs = path.join(dir, relPath);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return dir;
}

const BASE_FIXTURE_FILES = {
  "engine/jurisdictions/uk/expert/mtd-income-tax.ts": `
const retrievedOn = "2026-12-08";
const reviewDueOn = "2027-01-12";
`,
  "engine/jurisdictions/uk/itsa/trading-allowance-position.ts": `
const trust = {
  reviewedOn: "2026-12-08",
  reviewDueOn: "2027-01-12",
};
`,
  "frontend/src/app/put-it-right/source-freshness.tsx": `
const REVIEWED_ON = "2026-12-08";
const REVIEW_DUE_ON = "2027-01-12";
`,
};

test("parses valid calendar dates and rejects impossible ones", () => {
  assert.notEqual(parseIsoDateUtc("2027-01-12"), null);
  assert.equal(parseIsoDateUtc("2026-02-29"), null);
  assert.equal(parseIsoDateUtc("2026-13-01"), null);
  assert.equal(diffCalendarDays("2026-12-29", "2027-01-12"), 14);
  assert.equal(diffCalendarDays("2027-01-13", "2027-01-12"), -1);
});

test("classifies fresh, 14-day expiring-soon boundary, due-date boundary, and overdue states", (t) => {
  const rootDir = createFixtureRepo(t, BASE_FIXTURE_FILES);

  const fresh = evaluateSourceFreshness({ rootDir, asOf: "2026-12-28", warnDays: 14 });
  assert.equal(fresh.errors.length, 0);
  assert.equal(fresh.fresh, 3);
  assert.equal(fresh.expiringSoon, 0);
  assert.equal(fresh.overdue, 0);
  assert.equal(shouldFail(fresh, "expiring"), false);

  const exactly14 = evaluateSourceFreshness({ rootDir, asOf: "2026-12-29", warnDays: 14 });
  assert.equal(exactly14.expiringSoon, 3);
  assert.equal(exactly14.overdue, 0);
  assert.equal(shouldFail(exactly14, "none"), false);
  assert.equal(shouldFail(exactly14, "overdue"), false);
  assert.equal(shouldFail(exactly14, "expiring"), true);

  const onDueDate = evaluateSourceFreshness({ rootDir, asOf: "2027-01-12", warnDays: 14 });
  assert.equal(onDueDate.expiringSoon, 3);
  assert.equal(onDueDate.overdue, 0);
  assert.equal(shouldFail(onDueDate, "overdue"), false);
  assert.equal(shouldFail(onDueDate, "expiring"), true);

  const overdue = evaluateSourceFreshness({ rootDir, asOf: "2027-01-13", warnDays: 14 });
  assert.equal(overdue.overdue, 3);
  assert.equal(shouldFail(overdue, "none"), false);
  assert.equal(shouldFail(overdue, "overdue"), true);
  assert.equal(shouldFail(overdue, "expiring"), true);
});

test("detects unregistered reviewDueOn literals in runtime code and ignores tests", (t) => {
  const rootDir = createFixtureRepo(t, {
    ...BASE_FIXTURE_FILES,
    "engine/jurisdictions/uk/personal/new-rule.ts": `export const reviewDueOn = "2027-02-01";\n`,
    "engine/jurisdictions/uk/personal/__tests__/new-rule.test.ts": `const reviewDueOn = "2027-02-01";\n`,
  });

  const summary = evaluateSourceFreshness({ rootDir, asOf: "2026-12-08", warnDays: 14 });
  assert.equal(summary.untrackedCount, 1);
  assert.equal(summary.errors.length, 1);
  assert.match(summary.errors[0], /engine\/jurisdictions\/uk\/personal\/new-rule\.ts/);
  assert.equal(shouldFail(summary, "none"), true);
});

test("filters paid-api scope separately from local/web ledgers", (t) => {
  const rootDir = createFixtureRepo(t, {
    ...BASE_FIXTURE_FILES,
    "engine/jurisdictions/uk/itsa/trading-allowance-position.ts": `
const trust = {
  reviewedOn: "2026-08-25",
  reviewDueOn: "2026-11-25",
};
`,
  });

  const paidOnly = evaluateSourceFreshness({
    rootDir,
    asOf: "2026-12-08",
    warnDays: 14,
    scope: "paid-api",
  });
  assert.equal(paidOnly.total, 1);
  assert.equal(paidOnly.ledgers[0].id, "uk.mtd-income-tax.readiness");
  assert.equal(paidOnly.fresh, 1);
  assert.equal(paidOnly.overdue, 0);
  assert.equal(shouldFail(paidOnly, "expiring"), false);
});

test("real repository has zero untracked ledgers and fresh paid-API MTD admission on 2026-12-08", () => {
  const summary = evaluateSourceFreshness({
    rootDir: REPO_ROOT,
    asOf: "2026-12-08",
    warnDays: 14,
  });
  assert.equal(summary.errors.length, 0);
  assert.equal(summary.untrackedCount, 0);
  assert.equal(summary.total, SOURCE_LEDGERS.length);

  const mtd = summary.ledgers.find((item) => item.id === "uk.mtd-income-tax.readiness");
  assert.ok(mtd);
  assert.equal(mtd.reviewedOn, "2026-12-08");
  assert.equal(mtd.reviewDueOn, "2027-01-12");
  assert.equal(mtd.status, "fresh");
  assert.equal(mtd.daysRemaining, 35);
});
