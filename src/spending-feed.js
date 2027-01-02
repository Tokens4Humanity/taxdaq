import { names } from "./model.js";
import { json } from "./current.js";
import { budgets, usableMix } from "./spending.js";

const base = "https://api.imf.org/external/sdmx/3.0/data/dataflow/";
const indicators = Array.from(
  { length: 10 },
  (_, i) => "GF" + String(i + 1).padStart(2, "0") + "_T",
);
// Six earlier years are needed to match World Bank observations to WEO spending.
export const fiscalUrl = (year) =>
  base +
  "IMF.RES/WEO/+/*.GGX_NGDP+GGXCNL_NGDP+GGXONLB_NGDP.A?startPeriod=" +
  (year - 6);
export const mixUrl =
  base +
  "IMF.STA/GFS_COFOG/+/*.S13.G2MF." +
  indicators.join("+") +
  ".POTO_PT.A?lastNObservations=6";

const expenses = Array.from({ length: 8 }, (_, i) => "G2" + (i + 1) + "_T");
export const operationsUrl =
  base +
  "IMF.STA/GFS_SOO/+/*.S13.*.G2_T+" +
  expenses.join("+") +
  "+G1_T+GNLB_T.POGDP_PT.A?lastNObservations=6";

// General government health (WHO), education (UNESCO) and military (SIPRI)
// spending, each in percent of GDP, from the World Bank API.
export const worldIndicators = {
  Healthcare: "SH.XPD.GHED.GD.ZS",
  Education: "SE.XPD.TOTL.GD.ZS",
  Defense: "MS.MIL.XPND.GD.ZS",
};
export const worldUrl = (indicator, year) =>
  "https://api.worldbank.org/v2/country/all/indicator/" +
  indicator +
  "?format=json&per_page=20000&date=" +
  (year - 6) +
  ":" +
  year;
export const imfId = (code) =>
  ({ XK: "KOS", PS: "WBG" })[code] || names[code].iso3;
export const worldId = (code) =>
  ({ XK: "XKX", PS: "PSE" })[code] || names[code].iso3;
// These countries have their own national or budget breakdown.
const covered = (code) =>
  code in budgets || ["BR", "US", "CA", "MX"].includes(code);

export function worldRows(response) {
  const [meta, data] = response;
  if (meta?.pages !== 1 || !Array.isArray(data))
    throw Error("Unexpected World Bank response");
  const rows = {};
  for (const { countryiso3code: id, date, value } of data)
    if (id && typeof value === "number" && Number.isFinite(value))
      (rows[id] ??= {})[date] = value;
  if (Object.keys(rows).length < 100)
    throw Error("Incomplete World Bank response");
  return rows;
}

const usable = (entry, year) =>
  entry && entry[0] >= year - 6 && entry[0] <= year;
const validShare = (share) => share > 0 && share < 50;

// Share of total spending for the latest year that has both observations.
export function spendingShare(values, totals, year) {
  for (let y = year; y >= year - 6; y--) {
    const value = values?.[y],
      total = totals?.[y]?.GGX_NGDP;
    if (value == null || !(total > 0 && total < 200)) continue;
    const share = Math.round((value / total) * 10000) / 100;
    return validShare(share) ? [y, share] : null;
  }
  return null;
}

export function series({ data }) {
  const { series, observation } = data.structures[0].dimensions;
  const rows = {};
  for (const [key, row] of Object.entries(data.dataSets[0].series)) {
    const ids = key.split(":").map((k, i) => series[i].values[k].id);
    const id = ids[0],
      metric = ids[series.findIndex((d) => d.id === "INDICATOR")];
    for (const [index, [v]] of Object.entries(row.observations || {})) {
      const y = +observation[0].values[index].value;
      if (v == null || !Number.isFinite(+v) || !Number.isInteger(y)) continue;
      ((rows[id] ??= {})[y] ??= {})[metric] = +v;
    }
  }
  return rows;
}

export function spendingFeed(
  totals,
  shares,
  year,
  previous = {},
  operations,
  world = {},
) {
  const annual = series(totals),
    types = operations ? series(operations) : {},
    functions = shares ? series(shares) : {};
  const output = {};
  for (const [code, country] of Object.entries(names)) {
    const id = imfId(code);
    const years = { ...previous[code]?.years };
    for (const [y, row] of Object.entries(annual[id] || {})) {
      if (
        +y < year - 2 ||
        +y > year + 2 ||
        !(row.GGX_NGDP > 0 && row.GGX_NGDP < 200)
      )
        continue;
      years[y] = { pct: row.GGX_NGDP, balance: row.GGXCNL_NGDP ?? null };
    }
    let mix = previous[code]?.mix;
    for (const [y, row] of Object.entries(functions[id] || {})) {
      if (+y > year || +y < year - 6 || (!mix?.type && +y < (mix?.year || 0)))
        continue;
      const weights = indicators.map((k) => row[k]);
      if (
        weights.every((v) => Number.isFinite(v) && v >= 0) &&
        Math.abs(weights.reduce((a, b) => a + b) - 100) < 0.1
      )
        mix = { year: +y, weights };
    }
    // A general-government expense breakdown is a fallback when functions are missing.
    // Revenue less net lending includes investment. Leave any residual unallocated.
    if (!mix || mix.type || mix.year < year - 6) {
      for (const [y, row] of Object.entries(types[id] || {})) {
        if (+y > year || +y < year - 6 || +y < (mix?.year || 0)) continue;
        const total = row.G1_T - row.GNLB_T;
        const weights = expenses.map((k) => row[k] ?? 0);
        const sum = weights.reduce((a, b) => a + b, 0);
        if (
          total >= row.G2_T &&
          row.G2_T >= sum - 0.01 &&
          sum > total * 0.65 &&
          sum <= total &&
          weights.every((v) => v >= 0)
        ) {
          mix = { year: +y, type: true, weights: [...weights, total - sum] };
        }
      }
    }
    if (!Object.keys(years).length) continue;
    // A table too old to show leaves the country as exposed as having none.
    const table = usableMix(mix, year);
    // Net interest is the gap between the primary and the overall balance.
    for (const [y, row] of Object.entries(years)) {
      const observed = annual[id]?.[y];
      const interest =
        Math.round((observed?.GGXONLB_NGDP - observed?.GGXCNL_NGDP) * 1000000) /
        1000000;
      if (table) {
        const { interest: _, ...rest } = row;
        years[y] = rest;
      } else if (interest > 0) years[y] = { ...row, interest };
    }
    output[code] = { years, mix };
    if (table || covered(code)) continue;
    const partial = {};
    for (const name of Object.keys(worldIndicators)) {
      // A failed request keeps the share already published.
      const entry = world[name]
        ? spendingShare(world[name][worldId(code)], annual[id], year)
        : previous[code]?.partial?.[name];
      if (usable(entry, year) && validShare(entry[1])) partial[name] = entry;
    }
    const shown = years[[year, year - 1, year - 2].find((y) => years[y])];
    const interest = shown?.interest ? (shown.interest / shown.pct) * 100 : 0;
    const sum = Object.values(partial).reduce((v, [, s]) => v + s, interest);
    if (Object.keys(partial).length >= 2 && sum <= 85)
      output[code].partial = partial;
  }
  if (Object.values(output).filter((r) => r.years[year]).length < 160)
    throw Error("Incomplete IMF spending data");
  return output;
}
// A stored feed from before partial breakdowns has neither field. Fill each one
// from the bundled snapshot only while the whole stored feed lacks it.
export function fillPartial(live, bundled, year) {
  const rows = Object.values(live);
  const noShares = !rows.some((row) => row.partial);
  const noInterest = !rows.some((row) =>
    Object.values(row.years).some((v) => v.interest != null),
  );
  if (!noShares && !noInterest) return live;
  return Object.fromEntries(
    Object.entries(live).map(([code, row]) => {
      const seed = bundled[code];
      if (!seed || usableMix(row.mix, year)) return [code, row];
      const next = { ...row };
      if (noShares && seed.partial) next.partial = seed.partial;
      if (noInterest)
        next.years = Object.fromEntries(
          Object.entries(row.years).map(([y, v]) => {
            const interest = seed.years[y]?.interest;
            return [y, interest == null ? v : { ...v, interest }];
          }),
        );
      return [code, next];
    }),
  );
}
export async function fetchSpending(old) {
  const year = new Date().getUTCFullYear();
  const [totals, shares, operations, ...world] = await Promise.all([
    json(fiscalUrl(year)),
    json(mixUrl).catch(() => null),
    json(operationsUrl).catch(() => null),
    ...Object.values(worldIndicators).map((indicator) =>
      json(worldUrl(indicator, year))
        .then(worldRows)
        .catch((e) => {
          console.error("World Bank unavailable", indicator, String(e));
          return null;
        }),
    ),
  ]);
  return spendingFeed(
    totals,
    shares,
    year,
    old,
    operations,
    Object.fromEntries(
      Object.keys(worldIndicators).map((name, i) => [name, world[i]]),
    ),
  );
}
