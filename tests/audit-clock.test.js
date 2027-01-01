import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clockAmounts, codes, time } from "../src/model.js";

const read = (file) =>
  JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url)));
const clocks = read("clocks");
const catalog = read("catalog");
const sum = (rows) => rows.reduce((total, row) => total + row[1], 0);

test("all country clocks have coherent annual units, populations, and trend values", () => {
  assert.equal(Object.keys(clocks).length, 189);
  for (const [code, row] of Object.entries(clocks)) {
    assert.ok(row.total > 0 && Number.isFinite(row.total), `${code} total`);
    assert.ok(row.year >= 2015 && row.year <= 2025, `${code} year`);
    assert.match(row.currency, /^[A-Z]{3}$/, `${code} currency`);
    assert.ok(row.taxGDP > 0 && row.taxGDP < 100, `${code} tax/GDP`);
    if (row.prior != null)
      assert.ok(row.prior > 0 && Number.isFinite(row.prior), `${code} prior`);
    if (row.population != null)
      assert.ok(
        row.population > 0 && row.popYear <= row.year,
        `${code} population`,
      );
    assert.ok(catalog[code], `${code} exists in the country catalog`);
    for (const key of ["categories", "levels"]) {
      for (const [label, current, prior, history] of row[key]) {
        assert.ok(
          label && current > 0 && Number.isFinite(current),
          `${code} ${key} current ${label}`,
        );
        assert.ok(
          prior == null || Number.isFinite(prior),
          `${code} ${key} prior ${label}`,
        );
        assert.ok(
          history.every(Number.isFinite),
          `${code} ${key} history ${label}`,
        );
      }
    }
  }
});

test("reported category and government-level totals disclose their coverage exceptions", () => {
  for (const [code, row] of Object.entries(clocks)) {
    if (row.categories.length) {
      const coverage = sum(row.categories) / row.total;
      assert.ok(
        coverage >= 0.99 && coverage <= 1.011,
        `${code} category coverage ${coverage}`,
      );
    }
    if (row.levels.length && code !== "CU") {
      const coverage = sum(row.levels) / row.total;
      assert.ok(
        coverage >= 0.99 && coverage <= 1.001,
        `${code} government coverage ${coverage}`,
      );
    }
  }
  // Cuba's published extract currently only has social security funds, so it is partial.
  assert.ok(
    Math.abs(sum(clocks.CU.levels) / clocks.CU.total - 0.1433783743) < 1e-9,
  );
  // Chile's category components exceed the headline by about 1.04%; keep the overlap visible.
  assert.ok(
    Math.abs(sum(clocks.CL.categories) / clocks.CL.total - 1.0103950385) < 1e-9,
  );
  assert.equal(clocks.CK.population, undefined);
  assert.equal(clocks.NU.population, undefined);
});

test("clock rate and year-to-date estimates conserve annual totals over local calendar time", () => {
  for (const code of Object.keys(clocks)) {
    const row = clocks[code];
    const start = Date.parse(`${row.year}-01-01T12:00:00Z`);
    const before = time(start, code);
    const after = time(start + 60_000, code);
    assert.ok(
      after.seconds >= before.seconds,
      `${code} local day advances monotonically`,
    );
    const midnight = clockAmounts(row, start, start, code);
    assert.ok(
      midnight.amounts.year >= 0 && midnight.amounts.year <= row.total,
      `${code} YTD bounds`,
    );
    assert.ok(
      midnight.amounts.today >= 0 &&
        midnight.amounts.today <= row.total / before.days,
      `${code} daily bounds`,
    );
    if (row.population)
      assert.equal(
        midnight.amounts.capita,
        midnight.amounts.year / row.population,
      );
    else assert.equal(midnight.amounts.capita, null);
    assert.equal(midnight.rate, row.total / (before.days * 86400));
    assert.equal(
      midnight.amounts.year,
      midnight.rate * (before.elapsed * 86400 + before.seconds),
      `${code} YTD uses the same annual rate`,
    );
  }
});

test("local midnight and DST transitions keep clock progress bounded", () => {
  const cases = [
    ["US", "2026-03-08T06:59:59Z", "2026-03-08T07:00:00Z"],
    ["US", "2026-11-01T05:59:59Z", "2026-11-01T06:00:00Z"],
    ["BR", "2026-01-01T02:59:59Z", "2026-01-01T03:00:00Z"],
    ["IN", "2026-01-01T18:29:59Z", "2026-01-01T18:30:00Z"],
  ];
  for (const [code, a, b] of cases) {
    const x = time(Date.parse(a), code),
      y = time(Date.parse(b), code);
    if (y.elapsed === x.elapsed)
      assert.ok(y.seconds >= x.seconds, `${code} monotonic boundary`);
    assert.ok(
      x.seconds >= 0 &&
        x.seconds <= 86400 &&
        y.seconds >= 0 &&
        y.seconds <= 86400,
    );
  }
});

import { projectClock } from "../src/projection.js";
import { heldGDP, supplements } from "../src/supplements.js";
import { brazilClock } from "../src/brazil.js";
import { yearFractions, ytdComparison, calculate } from "../src/model.js";
import { procurementScenario, revenueGap } from "../src/gap.js";
const gdp = read("gdp");
test("All country projections and both YTD comparisons use matched periods, currencies and denominators", () => {
  let modeled = 0,
    missing = 0;
  const now = Date.parse("2026-12-26T17:25:00Z");
  for (const [code, base] of Object.entries({ ...clocks, BR: brazilClock })) {
    const r = projectClock(code, base, gdp[code], 2026);
    assert.equal(r.year, 2026, code);
    assert.equal(r.basis.year, base.year);
    assert.ok(r.total > 0 && r.prior > 0 && r.population > 0, code);
    if (r.priorEstimated) modeled++;
    else assert.equal(r.prior, base.total);
    for (const key of ["categories", "levels"]) {
      if (!r[key].length) continue;
      assert.ok(
        Math.abs(sum(r[key]) / r.total - 1) < 0.00001,
        code + " " + key,
      );
      assert.ok(
        Math.abs(r[key].reduce((n, row) => n + row[2], 0) / r.prior - 1) <
          0.00001,
        code,
      );
    }
    const period = time(now, code);
    const comp = ytdComparison(r, period);
    const hero = clockAmounts(r, now, now, code);
    assert.ok(Math.abs(comp.amount / hero.amounts.year - 1) < 1e-12, code);
    assert.ok(
      Math.abs(
        comp.prior / r.prior - (period.elapsed + period.seconds / 86400) / 365,
      ) < 1e-12,
      code,
    );
    const p = procurementScenario(code);
    assert.ok(p.fraction > 0 && p.fraction < 0.01, code);
    if (!revenueGap(code)) missing++;
    if (gdp[code][2027]) {
      const next = projectClock(code, base, gdp[code], 2027);
      assert.equal(next.prior, r.total, code);
    }
  }
  assert.equal(modeled, 112);
  assert.equal(missing, 2);
});
test("Germany and South Korea use 2026 GDP growth and published 2025 tax totals", () => {
  for (const code of ["DE", "KR"]) {
    const b = clocks[code],
      g = gdp[code],
      r = projectClock(code, b, g, 2026);
    assert.equal(r.prior, b.total);
    assert.equal(r.total, b.total * (g[2026].forecast / g[2025].forecast));
    assert.notEqual(r.total, b.total);
    assert.equal(
      projectClock(code, b, { 2026: { forecast: 10, currency: "BRL" } }, 2026),
      null,
    );
  }
});
test("Matched year fractions align March dates and never invent a February 29", () => {
  for (const [year, days, elapsed, expected] of [
    [2028, 366, 59, 59 / 365],
    [2028, 366, 60, 59.5 / 365],
    [2029, 365, 59, 60.5 / 366],
  ]) {
    assert.equal(
      yearFractions({ year, days, elapsed, seconds: 43200 }).previous,
      expected,
    );
  }
});
test("Brazil household example scales to 62.5 percent of gross earnings", () => {
  const p = read("BR").personal;
  assert.equal(p.monthly, 5000);
  assert.equal(p.income, 96000);
  const example = calculate("BR", p, p.income, p.monthly, p.share);
  assert.equal(example.indirect, 6480);
  assert.equal(Math.round(example.burden * 365), 107);
});

test("Every clock survives the new year, and a repeated estimate shows no growth", () => {
  const all = Object.entries({ ...clocks, BR: brazilClock });
  const held = [];
  for (const [code, base] of all) {
    const rows = heldGDP(gdp[code], 2027);
    const next = projectClock(code, base, rows, 2027);
    assert.ok(next?.total > 0, code);
    if (rows[2027].method !== "held") {
      assert.equal(rows, gdp[code], code);
      continue;
    }
    held.push(code);
    const last = projectClock(code, base, gdp[code], 2026);
    assert.ok(Math.abs(next.total / last.total - 1) < 1e-12, code);
    assert.equal(next.prior, null, code);
    assert.equal(rows[2027].from, 2026, code);
    // A second year without a reviewed figure must not pass unnoticed.
    assert.equal(heldGDP(rows, 2028)[2028], undefined, code);
  }
  assert.deepEqual(held.sort(), Object.keys(supplements).sort());
});
test("A published forecast replaces a repeated estimate", () => {
  const rows = { ...gdp.LB, 2027: { ...gdp.LB[2026], forecast: 1 } };
  assert.equal(heldGDP(rows, 2027), rows);
  assert.equal(heldGDP(undefined, 2027), undefined);
});
