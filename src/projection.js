import { names } from "./model.js";
const residentEstimates = {
  CK: {
    population: 17300,
    popYear: 2025,
    popSource:
      "https://stats.gov.ck/download/511/2025/7423/vital-statistics-june-quarter-report-2025.pdf",
  },
  NU: {
    population: 1666,
    popYear: 2024,
    popSource:
      "https://www.gov.nu/media/pages/projects/18th-government-of-niue-progress-report/a52c1b59df-1777632621/18th-government-of-niue-report-2023-2026-30.04.26.pdf#page=18",
  },
};

function residents(code, base, year) {
  const series = names[code].pop ?? {};
  const popYear = Object.keys(series)
    .map(Number)
    .filter((y) => y <= year)
    .at(-1);
  if (popYear && (!base.population || popYear > base.popYear))
    return { population: series[popYear], popYear };
  return base.population ? {} : residentEstimates[code];
}
// Nominal current / previous period. Use national reports as growth proxies
// only in the year and part of government that each report covers.
export const signals = {
  BR: {
    source: "Receita Federal · I–XI 2026 / I–XI 2025",
    url: "https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/relatorios/arrecadacao-federal/2026/analise-mensal-nov-2026.pdf",
    levels: { "Central government": 2766496 / 2478052 },
    categories: {
      "Income, profits & gains": (911546 + 193363) / (825230 + 172179),
      "Social contributions": 694869 / 634346,
      "Goods & services":
        (443702 + 118783 + 86804 + 91653) / (411125 + 111445 + 78792 + 76744),
      "International trade": 100312 / 83148,
    },
  },
  US: {
    source: "US Treasury · FY 2026 / FY 2025",
    url: "https://fiscaldata.treasury.gov/static-data/published-reports/combined-statements/cs2026/2026_cs-final.pdf#page=16",
    levels: {
      "Central government": (5403328 - 1811795) / (5234617 - 1748294),
      "Social security funds": 1811795 / 1748294,
    },
    categories: {
      "Personal income": 2845527 / 2656044,
      "Corporate income": 381415 / 452089,
      "Social contributions": 1811795 / 1748294,
      "Goods & services": 105995 / 105937,
    },
  },
  CA: {
    source: "Budget Canada · 2026/27 / 2025/26 · A1.9",
    url: "https://budget.canada.ca/2026/report-rapport/anx1-en.html",
    levels: { "Central government": 449.1 / 441.6 },
    categories: {
      "Personal income": 258.7 / 247.7,
      "Corporate income": 102.7 / 104.2,
      "Other income taxes": 14.8 / 14.5,
      "Goods & services": 51.5 / 51.8,
      "Social contributions": 34.3 / 32.5,
    },
  },
  MX: {
    source: "SAT · I–X 2026 / I–X 2025",
    url: "https://www.gob.mx/sat/prensa/ingresos-del-gobierno-federal-crecen-233-mil-964-mdp-de-enero-a-octubre-de-2026",
    levels: { "Central government": 4727182 / 4495842 },
    categories: {},
  },
};
export function projectClock(code, base, gdp, year) {
  const annual = (y) => {
    const row = gdp?.[y];
    return row?.currency === base.currency &&
      Number.isFinite(row.forecast) &&
      row.forecast > 0
      ? row.forecast
      : null;
  };
  const forecast = annual(year),
    // A repeated figure says nothing about growth, so leave out the comparison.
    priorGDP = gdp?.[year]?.method === "held" ? null : annual(year - 1);
  if (base.year === year)
    return { ...base, ...residents(code, base, year), forecast, priorGDP };
  // Preserve last year's modeled total and mix across a year boundary.
  // A published release for that year supersedes the earlier projection.
  if (year > 2026 && base.year < year - 1 && priorGDP && annual(year - 2)) {
    const prev = projectClock(code, base, gdp, year - 1);
    if (prev && forecast) {
      const next = projectClock(code, prev, gdp, year);
      if (next)
        return {
          ...next,
          priorEstimated: true,
          basis: prev.basis,
          rolled: true,
        };
    }
  }
  if (base.year > year || !forecast || !(base.taxGDP > 0)) return null;
  const priorEstimated = base.year < year - 1;
  const prior = priorEstimated
    ? priorGDP
      ? (priorGDP * base.taxGDP) / 100
      : null
    : base.total;
  const factor = priorGDP ? forecast / priorGDP : null;
  // Scale a known total by nominal GDP growth in a single data vintage.
  // For older bases, apply the last tax share to both years' GDP.
  const signal = year === 2026 && !priorEstimated && factor && signals[code];
  const change = signal
    ? base.levels.reduce(
        (sum, [label, value]) =>
          sum + value * ((signal.levels[label] ?? factor) - factor),
        0,
      )
    : 0;
  const total =
    prior && factor ? prior * factor + change : (forecast * base.taxGDP) / 100;
  const breakdown = (key) => {
    const rows = base[key];
    const weights = rows.map(
      ([name, v]) => v * (signal?.[key]?.[name] ?? factor ?? 1),
    );
    const weighted = weights.reduce((s, n) => s + n, 0);
    // Keep omissions as unallocated instead of inflating partial breakdowns.
    const coverage = rows.reduce((s, [, v]) => s + v, 0) / base.total;
    // The Brazilian Treasury rounds components independently to millions.
    // Reconcile that residual only in the projected mix. Keep the release intact.
    const rounded = code === "BR" && Math.abs(1 - coverage) <= 0.00001;
    const baseSum = rounded ? base.total * coverage : base.total;
    const scale =
      weighted && signal ? (total * (rounded ? 1 : coverage)) / weighted : null;
    const result = rows.map(([name, v, , history], i) => {
      const current =
        scale == null ? v * (total / baseSum) : weights[i] * scale;
      const previous = prior == null ? null : v * (prior / baseSum);
      return [
        name,
        current,
        previous,
        priorEstimated
          ? [previous, current].filter((x) => x != null)
          : [...history, current],
      ];
    });
    if (rows.length && Math.abs(1 - coverage) > 0.00001) {
      const diff = (1 - coverage) * total;
      const prev = prior == null ? null : (1 - coverage) * prior;
      result.push([
        diff < 0 ? "Net adjustment" : "Unallocated",
        diff,
        prev,
        [prev, diff].filter((v) => v != null),
      ]);
    }
    return result;
  };
  return {
    ...base,
    ...residents(code, base, year),
    year,
    total,
    prior,
    priorEstimated,
    forecast,
    priorGDP,
    taxGDP: (total / forecast) * 100,
    basis: { total: base.total, year: base.year, taxGDP: base.taxGDP },
    signal: signal?.source ? code : null,
    categories: breakdown("categories"),
    levels: breakdown("levels"),
  };
}
