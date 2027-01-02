import { signalYear, spendingWeights } from "./spending-signals.js";
export const functions = [
  "General public services",
  "Defense",
  "Public order and safety",
  "Economic affairs",
  "Environment",
  "Housing and community amenities",
  "Healthcare",
  "Recreation, culture and religion",
  "Education",
  "Social protection",
];

const types = [
  "Employee compensation",
  "Use of goods and services",
  "Consumption of fixed capital",
  "Interest payments",
  "Subsidies",
  "Grants",
  "Social benefits",
  "Other expenses",
  "Unallocated",
];

export const budgets = {
  CU: {
    currency: "CUP",
    sources: [
      [
        "Ley 174/2024 · Art. 1",
        "https://www.cibercuba.com/s/gacetaoficial/ley-174-de-2024-de-asamblea-nacional-del-poder-popular",
      ],
      [
        "Ley 181/2025 · Art. 4",
        "https://es.scribd.com/document/982664800/goc-2025-o99-1",
      ],
    ],
    labels: ["Current spending", "Capital spending"],
    values: [463186700000, 87402800000],
    previous: [422097100000, 96837800000],
  },
  CK: {
    currency: "NZD",
    sources: [
      [
        "MFEM · 2025/26 · COFOG",
        "https://www.mfem.gov.ck/_files/ugd/dbdf40_ba1fb99a5e6c42c7924fe557a8a23f97.pdf#page=60",
      ],
    ],
    labels: [...functions, "Unallocated"],
    // CIG plus development assistance, thousands of NZ dollars.
    first: [
      51273, 140, 13292, 126819, 20519, 22093, 31423, 1939, 24031, 28685, 613,
    ],
    second: [
      48928, 150, 13965, 94589, 18044, 23321, 29256, 1988, 24702, 30085, 2,
    ],
    // 2024/25 estimated actual, from the same COFOG table.
    previous: [
      44373, 183, 9497, 74154, 7220, 18057, 22969, 3035, 20821, 27794, 1,
    ],
    priorTotal: 228104000,
    totals: [320827000, 285030000],
  },
  NU: {
    currency: "NZD",
    sources: [
      [
        "Ministry of Finance · 2024/25",
        "https://mof.gov.nu/wp-content/uploads/2024/07/Budget-FY-2024_25-Book1-FINAL.pdf#page=21",
      ],
      [
        "Ministry of Finance · 2025/26",
        "https://mof.gov.nu/wp-content/uploads/2025/07/Budget-FY-2025_26-Book1-FINAL-07-23.pdf#page=20",
      ],
      [
        "Ministry of Finance · 2026/27",
        "https://mof.gov.nu/wp-content/uploads/2026/06/Budget-FY-2026_27-FIRST-READING.pdf#page=20",
      ],
    ],
    labels: [
      "Current spending",
      "Capital spending",
      "Investment and development",
    ],
    first: [47383723, 3500000, 17317254],
    second: [52180312, 2778000, 28400000],
    previous: [44119000, 3540000, 22117000],
    priorTotal: 69776000,
    totals: [68200977, 83358312],
  },
};

// A table describes spending for its own year and the six after it.
export const usableMix = (mix, year) =>
  !!mix && mix.year <= year && mix.year >= year - 6;

export const validShare = (share) =>
  Number.isFinite(share) && share > 0 && share < 50;

// Recheck cached shares at display time too. A new year can age out one
// category or change the share of interest before the next feed refresh.
export function partialBreakdown(entries, year, spending) {
  const partial = {};
  let sum =
    spending?.interest > 0 ? (spending.interest / spending.pct) * 100 : 0;
  for (const name of ["Healthcare", "Education", "Defense"]) {
    const entry = entries?.[name];
    if (!usableMix({ year: entry?.[0] }, year) || !validShare(entry[1]))
      continue;
    partial[name] = entry;
    sum += entry[1];
  }
  return Object.keys(partial).length >= 2 && sum <= 85 ? partial : null;
}

function allocation(labels, weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  return labels.map((name, i) => [name, (total * weights[i]) / sum]);
}

// Time is the elapsed fraction of the country's local calendar year.
export function spendingToDate({
  code,
  year,
  fraction,
  profile,
  gdp,
  record,
  feed,
  byService = false,
  breakdownYear,
}) {
  const y = Number(year);
  const budget = budgets[code];
  if (
    (y === 2025 || y === 2026) &&
    budget &&
    record.currency === budget.currency
  ) {
    const prior = y === 2025;
    let values;
    if (budget.values)
      values = (prior ? budget.previous : budget.values).map(
        (v) => v * fraction,
      );
    else {
      // Split at 1 July. Each July–June fiscal year contains 365 days here.
      const first = Math.min(fraction, 181 / 365),
        second = fraction - first;
      const a = allocation(
        budget.labels,
        prior ? budget.previous : budget.first,
        (prior ? budget.priorTotal : budget.totals[0]) * first,
      );
      const b = allocation(
        budget.labels,
        prior ? budget.first : budget.second,
        budget.totals[prior ? 0 : 1] * second,
      );
      values = a.map((r, i) => r[1] + b[i][1]);
    }
    return {
      total: values.reduce((a, b) => a + b, 0),
      items: budget.labels.map((name, i) => [name, values[i]]),
      basis: "budget",
    };
  }
  if (!(record.forecast > 0)) return null;
  const s = profile?.spending;
  const base = gdp?.[2025];
  if (
    s &&
    base?.currency === record.currency &&
    base.forecast > 0 &&
    y >= 2025
  ) {
    const factor = (record.forecast / base.forecast) * fraction;
    const mix = byService && profile.byFunction ? profile.byFunction : s;
    const total = s.total * factor;
    // Only Brazil uses the same tax definition for the clock and the national accounts.
    const taxes = code === "BR" ? record.total * fraction : s.tax * factor;
    const gap = total - taxes - s.other * factor;
    return {
      total,
      items: allocation(
        mix.items.map(([label]) => label),
        spendingWeights(
          code,
          y,
          mix.items,
          s.total,
          gdp[Math.min(y, signalYear)].forecast / base.forecast,
        ),
        total,
      ),
      basis: "national",
      period: mix.period,
      funding: [
        ["Tax receipts", taxes],
        ["Other revenue", s.other * factor],
        [gap >= 0 ? "Financing gap" : "Surplus", Math.abs(gap)],
      ],
    };
  }
  const sourceYear = [y, y - 1, y - 2].find((k) => feed?.years[k]);
  if (!sourceYear) return null;
  const { pct, balance } = feed.years[sourceYear];
  const scale = (record.forecast * fraction) / 100;
  const total = pct * scale;
  const mix = feed.mix;
  // A comparison year can borrow the breakdown of the year it is compared with.
  const chosen = breakdownYear ?? y;
  const items = usableMix(mix, chosen)
    ? allocation(mix.type ? types : functions, mix.weights, total).filter(
        ([, v], i) => mix.weights[i] > 0,
      )
    : [];
  // Without a full table, show what is published and leave the rest unnamed.
  let partial = null;
  const breakdown =
    !items.length &&
    partialBreakdown(feed.partial, chosen, feed.years[sourceYear]);
  if (breakdown) {
    partial = {};
    for (const [name, [shareYear, share]] of Object.entries(breakdown)) {
      items.push([name, (total * share) / 100]);
      partial[name] = shareYear;
    }
    const interest = feed.years[sourceYear].interest;
    if (interest > 0) {
      items.push(["Net debt interest", interest * scale]);
      partial["Net debt interest"] = sourceYear;
    }
    const rest = total - items.reduce((sum, [, v]) => sum + v, 0);
    items.push(["Not broken down", rest]);
  }
  const funding =
    balance == null || balance < -pct
      ? []
      : [
          ["Revenue", (pct + balance) * scale],
          [
            balance <= 0 ? "Financing gap" : "Surplus",
            Math.abs(balance) * scale,
          ],
        ];
  return {
    total,
    items,
    funding,
    sourceYear,
    basis: "imf",
    mixYear: items.length && !partial ? mix.year : null,
    partial,
  };
}

// Group only a tail of multiple small categories. Funding is a separate
// reconciliation, so its rows must never be combined with expenses.
export function spendingRows(items, total) {
  // The remainder is not a category: it stays last and is never grouped.
  const rest = items.filter(([name]) => name === "Not broken down");
  const sorted = items
    .filter(([name]) => name !== "Not broken down")
    .sort((a, b) => b[1] - a[1]);
  const main = [],
    small = [];
  for (const row of sorted) {
    const [name, value] = row;
    const keep = [
      "Healthcare",
      "Education",
      "Defense",
      "National security",
      "Net debt interest",
    ].includes(name);
    (value < total * 0.01 && !keep ? small : main).push(row);
  }
  if (small.length < 2) return [...sorted, ...rest];
  const others = ["Others", small.reduce((sum, [, v]) => sum + v, 0), small];
  return [...main, others, ...rest];
}

// Compare the same set of category names in both years, even for "Others".
// A deficit and a surplus are different funding lines, never growth peers.
export function spendingSeries(props, mode) {
  const { year, gdp, record } = props;
  const options = { ...props, byService: mode === "services", fraction: 1 };
  const current = spendingToDate(options);
  if (!current) return null;
  const previousGDP = gdp?.[year - 1];
  const before = {
    ...options,
    year: year - 1,
    record: { ...record, total: record.prior, forecast: previousGDP?.forecast },
  };
  const prior =
    gdp?.[year]?.method !== "held" && previousGDP?.currency === record.currency
      ? // Never compare partial rows with an older full table.
        spendingToDate({
          ...before,
          ...(current.partial && { breakdownYear: year }),
        })
      : null;
  const fund =
    (mode === "funding" && current.funding?.length > 0) ||
    !current.items.length;
  const key = fund ? "funding" : "items";
  const list = fund
    ? (current.funding ?? [])
    : spendingRows(current.items, current.total);
  const fiscal = current.basis === "budget" && !budgets[props.code].values;
  const priorRows = new Map(prior?.[key]);
  // The remainder is comparable only if both years name the same other rows.
  const names = (list) => list?.map(([name]) => name).join();
  if (!fund && current.partial && names(prior?.items) !== names(current.items))
    priorRows.delete("Not broken down");
  const firstHalf = fiscal
    ? new Map(spendingToDate({ ...options, fraction: 181 / 365 }).items)
    : null;
  const priorHalf =
    fiscal && prior
      ? new Map(spendingToDate({ ...before, fraction: 181 / 365 }).items)
      : null;
  const rows = list.map(([name, annual, parts]) => {
    const labels = parts ? parts.map(([label]) => label) : [name];
    const sum = (lookup) =>
      labels.every((k) => lookup?.has(k))
        ? labels.reduce((v, k) => v + lookup.get(k), 0)
        : null;
    return {
      name,
      annual,
      parts,
      previous: sum(priorRows),
      first: sum(firstHalf),
      previousFirst: sum(priorHalf),
    };
  });
  return {
    rows,
    fund,
    total: current.total,
    hasItems: current.items.length > 0,
    hasFunding: !!current.funding?.length,
    comparable: rows.some((r) => r.previous > 0),
  };
}

export function spendingAmounts(row, period, { fractions, days, seconds }) {
  const { annual, previous, first, previousFirst } = row;
  const accrued = (total, start, fraction) => {
    if (total == null) return null;
    if (start == null) return total * fraction;
    const day = fraction * days;
    return day <= 181
      ? (start * day) / 181
      : start + ((total - start) * (day - 181)) / (days - 181);
  };
  const ytd = accrued(annual, first, fractions.current);
  const prior = accrued(previous, previousFirst, fractions.previous);
  const daily =
    first == null
      ? annual / days
      : fractions.current < 181 / days
        ? first / 181
        : (annual - first) / (days - 181);
  const pace = daily / 86400;
  if (period === "today") return { amount: pace * seconds, pace, ytd, prior };
  if (period === "ytd") return { amount: ytd, pace: prior, ytd, prior };
  const window = (value, start, fraction) => {
    if (value == null) return null;
    const from = fraction - Number(period) / days;
    return accrued(value, start, fraction) - accrued(value, start, from);
  };
  return {
    amount: window(annual, first, fractions.current),
    pace: window(previous, previousFirst, fractions.previous),
    ytd,
    prior,
  };
}
