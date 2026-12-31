import db from "../data/world.json" with { type: "json" };
import brazil from "../data/BR.json" with { type: "json" };

// The World Bank series covers the central government only. In Macao that is
// the whole government, so nothing needs a mark there.
export const partial = (code, source) => source === "taxwb" && code !== "MO";
export const worldBank = (code, tr) =>
  tr("World Bank") +
  (partial(code, "taxwb") ? ", " + tr("central government") : "");
export const taxDays = (rate) => (rate == null ? null : (365 * rate) / 100);
export function indicator(k, y, field) {
  const row = db.data[k]?.[y];
  // Keep the narrower World Bank series out of Brazil's OECD comparisons.
  const get = (f) =>
    k === "BR" &&
    ["tax", "source", "capita"].includes(f) &&
    row?.[db.keys.indexOf("source")] !== "oecd"
      ? null
      : row?.[db.keys.indexOf(f)];
  if (field === "workerDays") return taxDays(get("wage"));
  if (field === "gdpDays") return taxDays(get("tax"));
  if (field === "effort")
    return get("hdi") > 0 && get("tax") != null
      ? get("tax") / get("hdi")
      : null;
  return get(field);
}
export function historyFor(code, national = false) {
  const all = Object.keys(db.data[code] || {}).map((year) => {
    const get = (key) => indicator(code, year, key);
    return {
      year,
      tax: get("tax"),
      source: get("source"),
      hdi: get("hdi"),
      cpi: get("cpi"),
      wage: get("wage"),
    };
  });
  const source =
    ["oecd", "grd", "taxwb"].find((s) =>
      all.some((row) => row.source === s && row.hdi > 0),
    ) || all.findLast((row) => row.tax != null)?.source;
  const taxes =
    national && code === "BR"
      ? brazil.benchmarks.map((b) => ({
          year: String(b.year),
          tax: b.taxGDP,
          hdi: indicator(code, b.year, "hdi"),
          source: "tesouro",
        }))
      : all.filter((row) => row.tax != null && row.source === source);
  return {
    tax: taxes.at(-1),
    wage: all.findLast((r) => r.wage != null),
    ratios: taxes
      .filter((r) => r.hdi > 0 && r.tax != null)
      .map((r) => ({ ...r, value: r.tax / r.hdi })),
    scores: all
      .filter((r) => r.cpi != null && r.year >= 2012)
      .map((r) => ({ ...r, value: r.cpi })),
    survey: Object.entries(db.surveys[code] || {}).at(-1),
  };
}
export function scenario(value) {
  const numeric = value.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(numeric) || Number(numeric) > 100)
    return null;
  return Number(numeric) / 100;
}
