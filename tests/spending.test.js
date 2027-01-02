import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  spendingToDate,
  budgets,
  spendingRows,
  spendingSeries,
  spendingAmounts,
  usableMix,
} from "../src/spending.js";
import {
  spendingFeed,
  spendingShare,
  fillPartial,
  fetchSpending,
  fiscalUrl,
  worldRows,
} from "../src/spending-feed.js";
import { names } from "../src/model.js";
import { projectClock } from "../src/projection.js";
import { brazilClock } from "../src/brazil.js";
import { forLanguage } from "../src/locale.js";
const data = (name) => JSON.parse(readFileSync("data/" + name + ".json"));
const profiles = Object.fromEntries(
  ["US", "BR", "CA", "MX"].map((k) => [k, data(k)]),
);
const clocks = data("clocks"),
  gdp = data("gdp"),
  feed = data("spending");
function inputs(code, year = 2026) {
  const record = projectClock(
    code,
    code === "BR" ? brazilClock : clocks[code],
    gdp[code],
    year,
  );
  return {
    code,
    year,
    record,
    gdp: gdp[code],
    feed: feed[code],
    profile: profiles[code],
  };
}
const near = (a, b) =>
  assert.ok(Math.abs(a - b) < Math.max(0.01, b * 1e-10), a + " != " + b);
test("Each clock starts spending at zero and reconciles categories and financing independently", () => {
  let count = 0;
  for (const code of Object.keys(clocks)) {
    const base = inputs(code);
    assert.equal(spendingToDate({ ...base, fraction: 0 }).total, 0, code);
    const { total, items, funding } = spendingToDate({
      ...base,
      fraction: 0.72,
    });
    assert.ok(total > 0 && Number.isFinite(total), code);
    if (items.length) {
      count++;
      near(
        items.reduce((a, [, v]) => a + v, 0),
        total,
      );
      for (const [name, value] of items) {
        assert.ok(value >= 0 && Number.isFinite(value), code + name);
        assert.notEqual(forLanguage("pt-BR").tr(name), name);
      }
    }
    if (funding?.length)
      near(
        funding.reduce((a, [name, v]) => a + (name === "Surplus" ? -v : v), 0),
        total,
      );
  }
  assert.ok(count >= 100);
});
test("Brazil uses the same tax receipts and spending total across views", () => {
  const base = { ...inputs("BR"), fraction: 0.6 };
  const a = spendingToDate(base),
    b = spendingToDate({ ...base, byService: true });
  assert.equal(a.total, b.total);
  assert.notDeepEqual(a.items, b.items);
  near(a.funding[0][1], base.record.total * base.fraction);
  near(
    b.total,
    ((profiles.BR.spending.total * base.record.forecast) /
      base.gdp[2025].forecast) *
      base.fraction,
  );
});
test("July fiscal years and missing data are handled explicitly", () => {
  for (const code of ["NU", "CK"]) {
    const base = inputs(code),
      [a, b] = budgets[code].totals;
    near(
      spendingToDate({ ...base, fraction: 181 / 365 }).total,
      (a * 181) / 365,
    );
    near(
      spendingToDate({ ...base, fraction: 182 / 365 }).total,
      (a * 181 + b) / 365,
    );
  }
  const de = inputs("DE");
  assert.equal(spendingToDate({ ...de, feed: null, fraction: 1 }), null);
  assert.equal(
    spendingToDate({
      ...de,
      feed: { years: { 2022: { pct: 35 } } },
      fraction: 1,
    }),
    null,
  );
  const imf = spendingToDate({ ...de, fraction: 0.5 });
  near(imf.total, (de.record.forecast * de.feed.years[2026].pct) / 200);
});
test("Only groups multiple categories below one percent and preserves the full spending total", () => {
  const items = [
    ["Defense", 0.1],
    ["Education", 0.1],
    ["Healthcare", 0.1],
    ["Transport", 1],
    ["Environment", 0.4],
    ["Culture", 0.3],
    ["Pensions", 98],
  ];
  const rows = spendingRows(items, 100);
  assert.deepEqual(rows.at(-1), ["Others", 0.7, items.slice(4, 6)]);
  assert.deepEqual(
    rows.slice(0, -1).map(([k]) => k),
    ["Pensions", "Transport", "Defense", "Education", "Healthcare"],
  );
  assert.equal(spendingRows(items.slice(0, 5), 100).length, 5);
  for (const code of Object.keys(clocks)) {
    for (const byService of [true, false]) {
      const { items, total } = spendingToDate({
        ...inputs(code),
        fraction: 0.87,
        byService,
      });
      if (items.length)
        near(
          spendingRows(items, total).reduce((s, [, v]) => s + v, 0),
          total,
        );
    }
  }
});
test("Category forecasts combine federal changes and national totals", () => {
  for (const [code, mode] of [
    ["US", "items"],
    ["BR", "services"],
    ["BR", "items"],
  ]) {
    const data = inputs(code);
    const { rows, total } = spendingSeries(data, mode);
    near(
      rows.reduce((sum, r) => sum + r.annual, 0),
      total,
    );
    near(
      rows.reduce((sum, r) => sum + r.previous, 0),
      data.profile.spending.total,
    );
    const changes = new Set(
      rows.map((r) => (r.annual / r.previous).toFixed(4)),
    );
    assert.ok(changes.size >= 4, code + " " + mode);
    if (mode !== "items" || code === "US") {
      const health = rows.find((r) => r.name === "Healthcare");
      const defense = rows.find((r) => r.name === "Defense");
      assert.notEqual(
        (health.annual / health.previous).toFixed(4),
        (defense.annual / defense.previous).toFixed(4),
      );
    }
  }
});
test("Years after the last federal report keep its spending mix", () => {
  for (const code of ["BR", "US"]) {
    for (const year of [2027, 2028]) {
      const growth = gdp[code][year].forecast / gdp[code][year - 1].forecast;
      for (const mode of ["services", "items"]) {
        const { rows } = spendingSeries(inputs(code, year), mode);
        for (const { name, annual, previous } of rows)
          assert.ok(
            Math.abs(annual / previous - growth) < 1e-9,
            [code, year, mode, name, annual / previous, growth].join(" "),
          );
      }
    }
  }
});
test("All country windows reconcile to local calendar-year estimates", () => {
  for (const code of Object.keys(clocks)) {
    const props = inputs(code);
    const seconds = 36000,
      days = 365,
      frac = (181 + seconds / 86400) / days;
    const when = {
      seconds,
      days,
      fractions: { current: frac, previous: frac },
    };
    const { rows, fund, total } = spendingSeries(props, "services");
    assert.ok(rows.length, code);
    for (const period of ["today", "1", "30", "ytd"]) {
      let sum = 0;
      for (const row of rows) {
        const { amount, pace, ytd, prior } = spendingAmounts(row, period, when);
        assert.ok(Number.isFinite(amount) && amount >= 0, code);
        assert.ok(pace == null || Number.isFinite(pace));
        if (period === "ytd") {
          near(amount, ytd);
          assert.equal(pace, prior);
        }
        if (period === "today") near(amount, pace * seconds);
        sum += row.name === "Surplus" ? -amount : amount;
      }
      const elapsed =
        period === "today"
          ? seconds / 86400
          : period === "ytd"
            ? frac * days
            : +period;
      const value = (f) =>
        spendingToDate({ ...props, fraction: f, byService: true }).total;
      near(sum, value(frac) - value(frac - elapsed / days));
    }
  }
});

// A minimal SDMX response: rows of [country, indicator, year, value].
function sdmx(rows) {
  const ids = (i) => [...new Set(rows.map((r) => r[i]))];
  const [countries, metrics, years] = [0, 1, 2].map(ids);
  const series = {};
  for (const [code, metric, year, value] of rows) {
    const key = countries.indexOf(code) + ":" + metrics.indexOf(metric);
    (series[key] ??= { observations: {} }).observations[years.indexOf(year)] = [
      String(value),
    ];
  }
  const dimension = (id, values) => ({
    id,
    values: values.map((v) => ({ id: v })),
  });
  return {
    data: {
      structures: [
        {
          dimensions: {
            series: [
              dimension("COUNTRY", countries),
              dimension("INDICATOR", metrics),
            ],
            observation: [{ values: years.map((value) => ({ value })) }],
          },
        },
      ],
      dataSets: [{ series }],
    },
  };
}
// Every country spends 20% of GDP and pays net interest of 2% of GDP.
const weo = (change = {}) =>
  sdmx(
    Object.keys(names).flatMap((code) => {
      const id = { XK: "KOS", PS: "WBG" }[code] || names[code].iso3;
      return [2020, 2021, 2024, 2025, 2026].flatMap((year) => {
        const row = {
          GGX_NGDP: 20,
          GGXCNL_NGDP: -3,
          GGXONLB_NGDP: -1,
          ...change,
        };
        return Object.entries(row)
          .filter(([, v]) => v != null)
          .map(([metric, v]) => [id, metric, year, v]);
      });
    }),
  );
const world = (health, education, defense) => ({
  Healthcare: health && { IND: health, XKX: health, PSE: health },
  Education: education && { IND: education },
  Defense: defense && { IND: defense },
});
const build = (values, previous, totals = weo()) =>
  spendingFeed(totals, null, 2026, previous, null, values);
const india = world({ 2024: 2 }, { 2025: 3 }, { 2026: 1 });

test("Partial shares use the latest year with both figures, as a share of spending", () => {
  const out = build(india);
  assert.deepEqual(out.IN.partial, {
    Healthcare: [2024, 10],
    Education: [2025, 15],
    Defense: [2026, 5],
  });
  assert.equal(out.IN.years[2026].interest, 2);
  assert.deepEqual(Object.keys(out.IN.years), ["2024", "2025", "2026"]);
  for (const code of ["BR", "US", "CA", "MX", "CU", "CK", "NU"])
    assert.equal(out[code].partial, undefined, code);
  assert.deepEqual(
    build(world({ 2024: 2 }, { 2023: 3, 2024: 4 })).IN.partial.Education,
    [2024, 20],
  );
  assert.match(fiscalUrl(2026), /GGXONLB_NGDP.*startPeriod=2020/);
});
test("Partial shares stay inside their bounds", () => {
  const totals = { 2019: { GGX_NGDP: 20 }, 2020: { GGX_NGDP: 20 } };
  assert.deepEqual(spendingShare({ 2020: 2 }, totals, 2026), [2020, 10]);
  assert.equal(spendingShare({ 2019: 2 }, totals, 2026), null);
  assert.equal(spendingShare({ 2020: 10 }, totals, 2026), null);
  assert.equal(spendingShare({ 2020: 0 }, totals, 2026), null);
  assert.deepEqual(spendingShare({ 2020: 9.99 }, totals, 2026), [2020, 49.95]);
  assert.equal(build(world({ 2025: 2 })).IN.partial, undefined);
  assert.equal(build(world({ 2025: 2 }, { 2025: 12 })).IN.partial, undefined);
  // Interest is 10% of spending: shares may add to 75%, not more.
  const at = (defense) =>
    build(world({ 2025: 6 }, { 2025: 6 }, { 2025: defense })).IN.partial;
  assert.ok(at(3));
  assert.equal(at(3.01), undefined);
});
test("Interest is only stored when positive and only without a full table", () => {
  for (const GGXONLB_NGDP of [-3, -4, null]) {
    const out = build(india, {}, weo({ GGXONLB_NGDP }));
    assert.equal(out.IN.years[2026].interest, undefined);
  }
  const mix = { year: 2025, weights: Array(10).fill(10) };
  const previous = { IN: { mix, years: { 2026: { pct: 20, interest: 9 } } } };
  const out = build(india, previous);
  assert.equal(out.IN.partial, undefined);
  assert.equal(out.IN.years[2026].interest, undefined);
  assert.equal(previous.IN.years[2026].interest, 9);
});
test("A World Bank outage keeps the shares already published", async () => {
  const previous = build(india);
  const out = build(world(null, { 2025: 4 }, null), previous);
  assert.deepEqual(out.IN.partial, {
    Healthcare: [2024, 10],
    Education: [2025, 20],
    Defense: [2026, 5],
  });
  assert.throws(() => worldRows([{ message: "error" }]));
  assert.throws(() => worldRows([{ pages: 1 }, []]));
  const original = globalThis.fetch,
    log = console.error,
    year = new Date().getUTCFullYear();
  const totals = weo();
  totals.data.structures[0].dimensions.observation[0].values.forEach(
    (v) => (v.value += year - 2026),
  );
  globalThis.fetch = async (url) => {
    if (url.includes("worldbank")) throw Error("offline");
    if (url.includes("/WEO/")) return Response.json(totals);
    return new Response("", { status: 500 });
  };
  console.error = () => {};
  try {
    const old = structuredClone(previous);
    old.IN.partial = { Healthcare: [year - 1, 7], Defense: [year, 8] };
    assert.deepEqual((await fetchSpending(old)).IN.partial, old.IN.partial);
  } finally {
    globalThis.fetch = original;
    console.error = log;
  }
});
test("Cached spending shares must still qualify in the display year", () => {
  const show = (defenseYear, defense, fraction = 1) =>
    spendingToDate({
      code: "SD",
      year: 2028,
      fraction,
      record: { forecast: 1000, currency: "SDG" },
      feed: {
        years: { 2028: { pct: 20, balance: -3, interest: 2 } },
        partial: { Healthcare: [2023, 35], Defense: [defenseYear, defense] },
      },
    });
  for (const rejected of [
    show(2021, 9.41),
    show(2022, 40.01),
    show(2022, -1),
    show(2022, 40.01, 0),
  ]) {
    assert.equal(rejected.partial, null);
    assert.deepEqual(rejected.items, []);
    assert.ok(rejected.funding.length);
  }
  assert.equal(show(2022, 40).items.at(-1)[1], 30);
  assert.equal(show(2022, 40, 0).partial.Defense, 2022);
});

test("The remainder reconciles to the total and sorts last", () => {
  const record = { forecast: 1000, currency: "INR" };
  const row = build(india).IN;
  const args = { code: "IN", year: 2026, fraction: 1, record, feed: row };
  const out = spendingToDate(args);
  assert.deepEqual(out.items, [
    ["Healthcare", 20],
    ["Education", 30],
    ["Defense", 10],
    ["Net debt interest", 20],
    ["Not broken down", 120],
  ]);
  assert.equal(out.basis, "imf");
  assert.equal(out.mixYear, null);
  assert.deepEqual(out.partial, {
    Healthcare: 2024,
    Education: 2025,
    Defense: 2026,
    "Net debt interest": 2026,
  });
  const plain = spendingToDate({
    ...args,
    feed: { years: { 2026: { pct: 20, balance: -3 } } },
  });
  assert.deepEqual(plain.items, []);
  assert.equal(plain.partial, null);
  assert.deepEqual(plain.funding, out.funding);
  const noInterest = spendingToDate({
    ...args,
    feed: { ...row, years: { 2026: { pct: 20, balance: -3 } } },
  });
  assert.deepEqual(
    noInterest.items.map(([k]) => k),
    ["Healthcare", "Education", "Defense", "Not broken down"],
  );
  assert.equal(noInterest.items.at(-1)[1], 140);
  const small = [
    ["Healthcare", 0.1],
    ["Education", 0.1],
    ["Defense", 0.1],
    ["Net debt interest", 0.1],
    ["Not broken down", 0.5],
  ];
  assert.deepEqual(
    spendingRows(small, 100).map(([k]) => k),
    small.map(([k]) => k),
  );
  assert.equal(spendingRows(out.items, out.total).at(-1)[0], "Not broken down");
  const grouped = [
    ["A", 0.1],
    ["B", 0.1],
    ["Not broken down", 99],
  ];
  assert.deepEqual(
    spendingRows(grouped, 100).map(([k]) => k),
    ["Others", "Not broken down"],
  );
});
test("A stored feed from before partial shares is filled from the snapshot", () => {
  const bundled = build(india);
  const old = structuredClone(bundled);
  delete old.IN.partial;
  for (const row of Object.values(old))
    for (const v of Object.values(row.years)) delete v.interest;
  old.IN.years[2026].pct = 25;
  const filled = fillPartial(old, bundled, 2026);
  assert.deepEqual(filled.IN.partial, bundled.IN.partial);
  assert.deepEqual(filled.IN.years[2026], {
    pct: 25,
    balance: -3,
    interest: 2,
  });
  assert.equal(old.IN.partial, undefined);
  // Once a stored feed has either field, its own gaps are kept.
  const fresh = build(world({ 2025: 2 }, { 2025: 2 }));
  fresh.XK = { years: { 2026: { pct: 20 } } };
  assert.equal(fillPartial(fresh, bundled, 2026), fresh);
  const mix = { year: 2025, weights: Array(10).fill(10) };
  const table = { IN: { mix, years: old.IN.years } };
  assert.equal(fillPartial(table, bundled, 2026).IN, table.IN);
  table.IN.mix = { ...mix, year: 2019 };
  assert.deepEqual(
    fillPartial(table, bundled, 2026).IN.partial,
    bundled.IN.partial,
  );
});
test("A table too old to show gets a partial breakdown, compared like with like", () => {
  const mix = { year: 2020, weights: Array(10).fill(10) };
  const values = world({ 2024: 2 }, { 2025: 3 }, { 2025: 1 });
  const row = build(values, { IN: { mix, years: {} } }).IN;
  assert.equal(row.partial, undefined, "2020 still counts in 2026");
  const old = { year: 2019, weights: mix.weights };
  const stale = build(values, { IN: { mix: old, years: {} } }).IN;
  assert.equal(stale.mix, old);
  assert.ok(stale.partial);
  assert.equal(stale.years[2026].interest, 2);
  const record = { forecast: 1000, prior: 1, currency: "INR" };
  const gdp = {
    2025: { forecast: 900, currency: "INR" },
    2026: { forecast: 1000, currency: "INR" },
  };
  // The 2019 table covers 2025 but not 2026.
  const props = { code: "IN", year: 2026, record, gdp, feed: stale };
  assert.ok(usableMix(old, 2025) && !usableMix(old, 2026));
  for (const { name, annual, previous } of spendingSeries(props, "items").rows)
    assert.ok(Math.abs(annual / previous - 1000 / 900) < 1e-9, name);
  // Without last year's interest the two remainders are not the same thing.
  const years = { ...stale.years, 2025: { pct: 20, balance: -3 } };
  const { rows } = spendingSeries(
    { ...props, feed: { ...stale, years } },
    "items",
  );
  assert.equal(rows.at(-1).previous, null);
  assert.ok(rows[0].previous > 0);
});
test("No clock shows an expired table with nothing when shares qualify", () => {
  let count = 0;
  for (const code of Object.keys(clocks)) {
    const row = feed[code];
    if (!row?.mix || usableMix(row.mix, 2027) || !row.partial) continue;
    const props = inputs(code, 2027);
    const out = spendingToDate({ ...props, fraction: 1 });
    assert.equal(out.items.at(-1)?.[0], "Not broken down", code);
    const before = spendingToDate({
      ...props,
      year: 2026,
      record: inputs(code, 2026).record,
      fraction: 1,
      breakdownYear: 2027,
    });
    assert.ok(before.partial, code);
    count++;
  }
  assert.ok(count >= 3);
});
test("The bundled snapshot fills gaps without touching full tables", () => {
  for (const code of ["IN", "NG", "BD"]) {
    assert.ok(feed[code].partial, code);
    const out = spendingToDate({ ...inputs(code), fraction: 0.5 });
    assert.equal(out.items.at(-1)[0], "Not broken down", code);
    near(
      out.items.reduce((sum, [, v]) => sum + v, 0),
      out.total,
    );
  }
  for (const [code, row] of Object.entries(feed)) {
    if (usableMix(row.mix, 2027)) {
      assert.equal(row.partial, undefined, code);
      for (const v of Object.values(row.years))
        assert.equal(v.interest, undefined, code);
    }
    for (const v of Object.values(row.years))
      assert.ok(v.interest === undefined || v.interest > 0, code);
    const shares = Object.values(row.partial ?? {});
    if (row.partial) assert.ok(shares.length >= 2, code);
    for (const [year, share] of shares)
      assert.ok(year >= 2021 && share > 0 && share < 50, code);
  }
});
