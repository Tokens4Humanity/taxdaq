import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A second implementation, written separately from scripts/neighbor-prices.py.
// Ranges and the placebo are random redraws, so they are checked, not redone.
const data = JSON.parse(readFileSync("data/neighbor-prices.json", "utf8"));
const { counts, fields, results, checks } = data;
const rows = data.observations.map((values) =>
  Object.fromEntries(fields.map((name, i) => [name, values[i]])),
);

const FACTS = [
  ["log_quantity"],
  ["direct", "auction", "register"],
  ["days"],
  ["bps"],
  ["log_population"],
];
const FLAGS = ["direct", "auction", "register", "bps", "same_seller"];
const SIGNED = ["log_gap", "log_quantity", ...FACTS.flat().slice(1)];

const mean = (values) => values.reduce((s, x) => s + x, 0) / values.length;
const median = (values) => {
  const s = [...values].sort((x, y) => x - y);
  const half = s.length >> 1;
  return s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2;
};
const typical = (values) => Math.expm1(median(values.map(Math.abs)));
const group = (list, key) => {
  const groups = new Map();
  for (const row of list) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return [...groups.values()];
};

function distance(list, column) {
  const both = list.filter((r) => r.log_gap !== null && r[column] !== null);
  const near = typical(both.map((r) => r.log_gap));
  const far = typical(both.map((r) => r[column]));
  return { observations: both.length, near, far, ratio: near / far };
}

function seller(list) {
  const kind = (flag, from = list) =>
    from.filter((r) => r.same_seller === flag);
  const gaps = (from) => from.map((r) => r.log_gap);
  const [same, different] = [kind(1), kind(0)];
  const differences = group(list, "medicine")
    .map((m) => [kind(1, m), kind(0, m)])
    .filter(([s, d]) => s.length && d.length)
    .map(([s, d]) => mean(gaps(d).map(Math.abs)) - mean(gaps(s).map(Math.abs)));
  return {
    same: { observations: same.length, value: typical(gaps(same)) },
    different: {
      observations: different.length,
      value: typical(gaps(different)),
    },
    ratio: typical(gaps(different)) / typical(gaps(same)),
    medicines: differences.length,
    within: Math.exp(mean(differences)),
    samePrice: mean(same.map((r) => (Math.abs(r.log_gap) < 1e-5 ? 1 : 0))),
  };
}

// Least squares without intercept. A column with no variation gets weight 0.
function fit(list, names) {
  const n = names.length;
  const m = names.map(() => new Array(n + 1).fill(0));
  for (const r of list)
    names.forEach((a, i) => {
      names.forEach((b, j) => (m[i][j] += r[a] * r[b]));
      m[i][n] += r[a] * r.log_gap;
    });
  const scale = m.map((row, i) => row[i] || 1);
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (Math.abs(m[i][i]) <= 1e-10 * scale[i]) continue;
    used[i] = true;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = m[k][i] / m[i][i];
      for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j];
    }
  }
  return m.map((row, i) => (used[i] ? row[n] / row[i] : 0));
}

// Each observation's gap less the prediction from the other states.
function residuals(list, names = FACTS.flat()) {
  return group(list, "state").flatMap((held) => {
    const beta = fit(
      list.filter((r) => r.state !== held[0].state),
      names,
    );
    return held.map((r) => ({
      ...r,
      log_gap:
        r.log_gap - names.reduce((s, name, i) => s + beta[i] * r[name], 0),
    }));
  });
}

function explained(list, names) {
  const squares = (from) => from.reduce((s, r) => s + r.log_gap ** 2, 0);
  return 1 - squares(residuals(list, names)) / squares(list);
}

function habit(list) {
  const products = [];
  const squares = [];
  for (const pair of group(list, "pair")) {
    if (pair.length < 5) continue;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < pair.length; i++)
      for (let j = i + 1; j < pair.length; j++) {
        const [x, y] = [pair[i], pair[j]];
        if (x.buy_a === y.buy_a || x.buy_b === y.buy_b) continue;
        sum += x.log_gap * y.log_gap;
        n++;
      }
    if (!n) continue;
    products.push(sum / n);
    squares.push(mean(pair.map((r) => r.log_gap ** 2)));
  }
  return { pairs: products.length, share: mean(products) / mean(squares) };
}

const close = (actual, expected, label, tolerance = 0.001) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: recomputed ${actual}, file says ${expected}`,
  );

// Every {value, range} anywhere in the results, with its path.
function* estimates(node, path) {
  if (!node || typeof node !== "object") return;
  if (node.range) yield [path, node];
  for (const [key, child] of Object.entries(node))
    yield* estimates(child, `${path}.${key}`);
}

test("the observations are complete and consistent", () => {
  assert.ok(rows.length > 0);
  for (const values of data.observations)
    assert.equal(values.length, fields.length);
  const keys = new Set(rows.map((r) => `${r.pair}:${r.medicine}`));
  assert.equal(keys.size, rows.length, "one row per pair and medicine");
  for (const r of rows) {
    assert.notEqual(r.a, r.b);
    assert.ok(Number.isFinite(r.log_gap));
    assert.ok(Math.abs(r.days) <= 90);
    for (const flag of FLAGS)
      assert.ok([-1, 0, 1].includes(r[flag]), `${flag} is ${r[flag]}`);
    for (const name of SIGNED) assert.ok(Number.isFinite(r[name]), name);
  }
  for (const pair of group(rows, "pair"))
    for (const name of ["a", "b", "state"])
      assert.equal(new Set(pair.map((r) => r[name])).size, 1, name);
});

test("the counts match the observations", () => {
  const distinct = (values) => new Set(values).size;
  const found = {
    observations: rows.length,
    pairs: distinct(rows.map((r) => r.pair)),
    cities: distinct(rows.flatMap((r) => [r.a, r.b])),
    medicines: distinct(rows.map((r) => r.medicine)),
    states: distinct(rows.map((r) => r.state)),
    same_seller: rows.filter((r) => r.same_seller === 1).length,
    over_three_times: rows.filter((r) => Math.abs(r.log_gap) > Math.log(3))
      .length,
  };
  const excluded = rows.length - checks.under_three_times.counts.observations;
  assert.equal(counts.excluded_at_full_precision, excluded);
  // Only observations within half a rounding unit can change sides.
  const possible = rows.filter(
    (r) => Math.abs(Math.abs(r.log_gap) - Math.log(3)) <= 0.000005,
  );
  assert.ok(Math.abs(excluded - found.over_three_times) <= possible.length);
  for (const [name, value] of Object.entries(found))
    assert.equal(counts[name], value, name);
  for (const name of ["city_purchases", "unmatched_purchases"])
    assert.ok(Number.isInteger(counts[name]) && counts[name] >= 0, name);
});

test("the observations name no city, company or record", () => {
  for (const values of data.observations)
    for (const x of values) {
      assert.ok(x === null || Number.isFinite(x), `not a number: ${x}`);
      if (Number.isInteger(x))
        assert.ok(
          ![7, 14].includes(String(Math.abs(x)).length),
          `looks like an official code: ${x}`,
        );
    }
});

test("the typical gap reproduces", () => {
  close(typical(rows.map((r) => r.log_gap)), results.typical_gap.value, "gap");
});

test("the comparison with distant cities reproduces", () => {
  for (const [column, reported] of [
    ["far_same_state", results.distance],
    ["far_other_state", results.distance.other_state],
  ]) {
    const found = distance(rows, column);
    assert.equal(found.observations, reported.observations, column);
    for (const name of ["near", "far", "ratio"])
      close(found[name], reported[name].value, `${column} ${name}`);
  }
});

test("the seller comparison reproduces", () => {
  const found = seller(rows);
  const reported = results.seller;
  for (const name of ["same", "different"]) {
    assert.equal(found[name].observations, reported[name].observations, name);
    close(found[name].value, reported[name].value, name);
  }
  close(found.ratio, reported.ratio.value, "ratio");
  assert.equal(found.medicines, reported.within_medicine.medicines);
  close(found.within, reported.within_medicine.value, "within medicine");
  close(found.samePrice, reported.same_price_share.value, "same price");
});

// The file keeps one state per pair, so pairs that cross a state line cannot
// be left out of training here. Hence the wider tolerance.
test("the share explained by the facts of the purchase reproduces", () => {
  close(explained(rows), results.facts.explained.value, "explained", 0.01);
  for (const names of FACTS) {
    const name = names.length > 1 ? "method" : names[0];
    const each = results.facts.each[name];
    close(explained(rows, names), each?.value ?? each, name, 0.01);
  }
});

test("the share of the gap that repeats reproduces", () => {
  const found = habit(rows);
  const reported = results.habit;
  assert.equal(found.pairs, reported.pairs);
  close(found.share, reported.share.value ?? reported.share, "share");
  const placebo = reported.placebo.value ?? reported.placebo;
  assert.ok(Math.abs(placebo) < 0.1, `placebo is ${placebo}`);
  close(
    habit(residuals(rows)).share,
    reported.after_facts.value ?? reported.after_facts,
    "after facts",
    0.01,
  );
  // other_sellers is not redone: it needs seller ids, which the file omits.
  assert.ok(reported.other_sellers.pairs <= reported.pairs);
  assert.ok(Number.isFinite(reported.other_sellers.value));
});

test("swapping the two cities changes nothing", () => {
  const swapped = rows.map((r) => {
    if (r.pair % 2) return r;
    const out = { ...r, a: r.b, b: r.a, buy_a: r.buy_b, buy_b: r.buy_a };
    for (const name of SIGNED) out[name] = -r[name];
    return out;
  });
  close(habit(swapped).share, habit(rows).share, "share", 1e-9);
  close(explained(swapped), explained(rows), "explained", 1e-9);
});

test("every range is ordered and sits around its value", () => {
  const all = [...estimates(results, "results")];
  assert.ok(all.length > 0);
  for (const [path, { value, range }] of all) {
    const [low, high] = range;
    assert.ok(low <= high, path);
    const slack = (high - low) / 2 + 0.001;
    assert.ok(value >= low - slack && value <= high + slack, path);
  }
});

// The decision rules of docs/experiments/neighbor-prices/plan.md, and what
// they gave. A rebuild that changes a verdict must change the note too.
test("the verdicts are the ones the note reports", () => {
  const { distance: d, seller: s, facts, habit: h } = results;
  assert.ok(
    !(d.ratio.value <= 0.9 && d.ratio.range[1] < 1),
    "distance: rule not met",
  );
  assert.ok(s.ratio.value >= 1.25 && s.ratio.range[0] > 1, "seller: rule met");
  assert.ok(facts.explained.value < 0.1, "facts: under 10%");
  assert.ok(h.share.value >= 0.1 && h.share.value < 0.25, "habit: middle band");
  assert.ok(
    h.share.range[0] < 0.1 && h.share.range[1] >= 0.25,
    "habit: the range spans all three verdicts",
  );
});

// Figures added after seeing the results. They decide nothing.
const later = data.after_results;

test("the average of each pair's own share reproduces", () => {
  const shares = group(rows, "pair")
    .map((pair) => habit(pair))
    .filter((found) => found.pairs)
    .map((found) => found.share);
  assert.equal(shares.length, later.habit_each_pair.pairs);
  close(mean(shares), later.habit_each_pair.value, "each pair");
});

// The median when each observation has its own weight.
function weightedMedian(entries) {
  const sorted = entries.filter(([, w]) => w > 0).sort((x, y) => x[0] - y[0]);
  const half = sorted.reduce((s, [, w]) => s + w, 0) / 2;
  let below = 0;
  for (let i = 0; i < sorted.length; i++) {
    below += sorted[i][1];
    if (Math.abs(below - half) <= 1e-9 * half)
      return (sorted[i][0] + sorted[i + 1][0]) / 2;
    if (below > half) return sorted[i][0];
  }
}

// Different sellers, weighted to the medicines (or pairs) of the same seller.
function sameMix(key) {
  const same = [];
  const different = [];
  for (const cell of group(rows, key)) {
    const own = cell.filter((r) => r.same_seller === 1);
    const other = cell.filter((r) => r.same_seller === 0);
    if (!other.length) continue;
    for (const r of own) same.push([Math.abs(r.log_gap), 1]);
    for (const r of other)
      different.push([Math.abs(r.log_gap), own.length / other.length]);
  }
  const [a, b] = [same, different].map((g) => Math.expm1(weightedMedian(g)));
  return { same_rows_used: same.length, same: a, different: b, value: b / a };
}

test("the seller comparisons with the same mix reproduce", () => {
  for (const [name, key] of [
    ["seller_same_medicine_mix", "medicine"],
    ["seller_same_pair_mix", "pair"],
  ]) {
    const found = sameMix(key);
    assert.equal(found.same_rows_used, later[name].same_rows_used, name);
    for (const figure of ["same", "different", "value"])
      close(found[figure], later[name][figure], `${name} ${figure}`);
  }
});

test("equal prices and the weight of large gaps reproduce", () => {
  const other = rows.filter((r) => r.same_seller === 0);
  close(
    mean(other.map((r) => (r.log_gap === 0 ? 1 : 0))),
    later.different_seller_same_price.value,
    "different seller, same price",
  );
  const squares = (from) => from.reduce((s, r) => s + r.log_gap ** 2, 0);
  const large = rows.filter((r) => Math.abs(r.log_gap) >= Math.log(3));
  close(
    squares(large) / squares(rows),
    later.squared_gap_from_over_three_times.value,
    "squared gaps",
  );
});

test("every check of the plan is reported", () => {
  assert.ok(Object.keys(checks).length >= 7);
  for (const [name, check] of Object.entries(checks))
    assert.ok(check.counts && check.results, name);
});

test("a planted habit is recovered, and none is found without one", () => {
  let seed = 1;
  const uniform = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const normal = () =>
    Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  // Medicines come two to a purchase and share its noise. Counting those
  // products as repetition would raise the share.
  const plant = (habitSize, noise) =>
    Array.from({ length: 600 }, (_, pair) => {
      const own = habitSize * normal();
      return Array.from({ length: 4 }, (_, buy) => {
        const shared = noise * normal();
        return [0, 1].map(() => ({
          pair,
          log_gap: own + shared,
          buy_a: `${pair}.${buy}`,
          buy_b: `${pair}.${buy}`,
        }));
      }).flat();
    }).flat();
  close(habit(plant(0.6, 0.8)).share, 0.36, "planted", 0.05);
  close(habit(plant(0, 1)).share, 0, "no habit", 0.05);
});
