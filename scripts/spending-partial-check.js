// How far are the partial shares from the official ones? Compare them in the
// countries that publish a full IMF table by function.
import { readFileSync, writeFileSync } from "node:fs";
import { json } from "../src/current.js";
import { names } from "../src/model.js";
import {
  series,
  fiscalUrl,
  operationsUrl,
  worldIndicators,
  worldUrl,
  worldRows,
  worldId,
  imfId,
} from "../src/spending-feed.js";
import { usableMix } from "../src/spending.js";

const feed = JSON.parse(readFileSync("data/spending.json"));
const year = new Date().getUTCFullYear();
const population = worldUrl("SP.POP.TOTL", year);
const [totals, operations, people, ...world] = await Promise.all([
  json(fiscalUrl(year)).then(series),
  json(operationsUrl).then(series),
  json(population).then(worldRows),
  ...Object.values(worldIndicators).map((id) =>
    json(worldUrl(id, year)).then(worldRows),
  ),
]);
const round = (v) => Math.round(v * 100) / 100;
const quantile = (sorted, q) => {
  const at = (sorted.length - 1) * q,
    low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low || 0);
};
function summary(differences) {
  const signed = [...differences].sort((a, b) => a - b),
    absolute = differences.map(Math.abs).sort((a, b) => a - b);
  return {
    n: signed.length,
    median: round(quantile(signed, 0.5)),
    medianAbsolute: round(quantile(absolute, 0.5)),
    p90Absolute: round(quantile(absolute, 0.9)),
    maxAbsolute: round(absolute.at(-1)),
  };
}

const compared = Object.keys(feed).filter(
  (code) => feed[code].mix && !feed[code].mix.type,
);
// Positions in the ten IMF functions.
const position = { Healthcare: 6, Education: 8, Defense: 1 };
const functions = Object.fromEntries(
  Object.keys(worldIndicators).map((name, i) => {
    const differences = [];
    for (const code of compared) {
      const { mix } = feed[code];
      for (const y of [mix.year, mix.year - 1]) {
        const value = world[i][worldId(code)]?.[y],
          total = totals[imfId(code)]?.[y]?.GGX_NGDP;
        if (value == null || !(total > 0)) continue;
        const share = (value / total) * 100;
        if (share > 0 && share < 50)
          differences.push(share - mix.weights[position[name]]);
        break;
      }
    }
    return [name, summary(differences)];
  }),
);

// WEO gives net interest. The GFS statement of operations gives gross interest
// expense (G24), so a gap between them is expected.
const interest = [];
for (const code of compared) {
  for (let y = year; y >= year - 6; y--) {
    const weo = totals[imfId(code)]?.[y],
      gross = operations[imfId(code)]?.[y]?.G24_T,
      net = weo?.GGXONLB_NGDP - weo?.GGXCNL_NGDP;
    if (!Number.isFinite(net) || gross == null) continue;
    if (net > 0) interest.push(net - gross);
    break;
  }
}

const latest = (code) => {
  const row = people[worldId(code)] ?? {};
  return row[Math.max(...Object.keys(row))] ?? 0;
};
const codes = Object.keys(feed).filter((code) => names[code]);
// A table older than the clock can show does not count as coverage.
const table = (code) => usableMix(feed[code].mix, year);
const group = (list) => ({
  countries: list.length,
  population: list.reduce((sum, code) => sum + latest(code), 0),
});
const missing = codes.filter((code) => !table(code) && !feed[code].partial);
const coverage = {
  all: group(codes),
  functionTable: group(compared.filter(table)),
  expenseTypeTable: group(
    codes.filter((code) => table(code) && feed[code].mix.type),
  ),
  partial: group(codes.filter((code) => feed[code].partial)),
  none: group(missing),
  shares: Object.fromEntries(
    Object.keys(worldIndicators).map((name) => [
      name,
      codes.filter((code) => feed[code].partial?.[name]).length,
    ]),
  ),
  netInterest: codes.filter(
    (code) =>
      feed[code].partial &&
      feed[code].years[
        [year, year - 1, year - 2].find((y) => feed[code].years[y])
      ]?.interest,
  ).length,
};
// Latest year with both figures, including shares the rules reject.
const observed = (code) =>
  Object.fromEntries(
    Object.keys(worldIndicators).map((name, i) => {
      for (let y = year; y >= year - 6; y--) {
        const value = world[i][worldId(code)]?.[y],
          total = totals[imfId(code)]?.[y]?.GGX_NGDP;
        if (value != null && total > 0)
          return [name, [y, round((value / total) * 100)]];
      }
      return [name, null];
    }),
  );
const result = {
  generated: new Date().toISOString().slice(0, 10),
  units:
    "Differences are partial minus official. Functions: percentage points of total spending. Interest: percentage points of GDP.",
  functions,
  netMinusGrossInterest: summary(interest),
  coverage,
  missing: Object.fromEntries(missing.map((code) => [code, observed(code)])),
};
writeFileSync(
  "data/spending-partial-check.json",
  JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result));
