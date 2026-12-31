import world from "../data/world.json" with { type: "json" };
import catalog from "../data/catalog.json" with { type: "json" };
import urls from "../data/sources.json" with { type: "json" };
export const treasury =
  "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/deposits_withdrawals_operating_cash?fields=record_date,transaction_catg,transaction_today_amt&filter=transaction_type:eq:Deposits&sort=-record_date&page%5Bsize%5D=10000";
export const departments = {
  "Withheld income & FICA": ["Taxes - Withheld Individual/FICA"],
  "Non-withheld income": [
    "Taxes - Non Withheld Ind/SECA Electronic",
    "Taxes - Non Withheld Ind/SECA Other",
  ],
  "Corporate income": ["Taxes - Corporate Income"],
  "Customs, taxes & fees": ["DHS - Customs Duties, Taxes, and Fees"],
  "Excise taxes": ["Taxes - Miscellaneous Excise"],
  "Estate & gift": ["Taxes - Estate and Gift"],
  "Federal unemployment": ["Taxes - Federal Unemployment (FUTA)"],
  "Railroad retirement": ["Taxes - Railroad Retirement"],
  "Other IRS deposits": ["Taxes - IRS Collected Estate, Gift, misc"],
};
export const bureaus = {
  Agriculture: [
    "Dept of Agriculture (USDA) - misc",
    "USDA - Commodity Credit Corporation",
    "USDA - Federal Crop Insurance Corp Fund",
    "USDA - Rural Services",
  ],
  Commerce: ["Dept of Commerce (DOC)"],
  Defense: ["Dept of Defense (DoD) - misc", "DoD - Health"],
  Education: ["Dept of Education (ED)"],
  Energy: ["Dept of Energy (DOE)"],
  "Health & Human Services": [
    "Dept of Health & Human Serv (HHS) - misc",
    "HHS - Marketplace Receipts",
    "HHS - Medicare Premiums",
  ],
  "Homeland Security": [
    "Dept of Homeland Security (DHS) - misc",
    "DHS - Customs Duties, Taxes, and Fees",
    "DHS - Fed Emergency Mgmt Agency (FEMA)",
    "DHS - Seized Assets",
    "DHS - Transportation Security Admn (TSA)",
  ],
  "Housing & Urban Development": [
    "Dept of Housing & Urban Dev (HUD) - misc",
    "HUD - Federal Housing Admin (FHA)",
  ],
  Interior: [
    "Dept of Interior (DOI) - misc",
    "DOI - Fish and Wildlife and Parks",
    "DOI - Gas and Oil Lease Sales Proceeds",
    "DOI - Land and Minerals Management",
    "DOI - Water and Science",
  ],
  Justice: ["Dept of Justice (DOJ)"],
  Labor: ["Dept of Labor (DOL) - misc", "DOL - Pension Benefit Guaranty Corp."],
  State: ["Dept of State (DOS)"],
  Transportation: ["Dept of Transportation (DOT)"],
  "Treasury operations": [
    "Dept of Treasury (TREAS) - misc",
    "TREAS - Bureau of Engraving and Printing",
    "TREAS - Comptroller of the Currency",
    "TREAS - Federal Financing Bank",
    "TREAS - GSE Proceeds",
    "TREAS - United States Mint",
  ],
  "Veterans Affairs": ["Dept of Veterans Affairs (VA)"],
};
const groups = Object.values({ ...departments, ...bureaus }),
  accounts = new Set(groups.flat());
export function daily(input) {
  let days = {};
  for (let d of input.data) {
    if (!accounts.has(d.transaction_catg)) continue;
    if (
      !/^\d{4}-\d\d-\d\d$/.test(d.record_date) ||
      !Number.isFinite(+d.transaction_today_amt)
    )
      throw Error("Unexpected Treasury row");
    (days[d.record_date] ??= {})[d.transaction_catg] =
      +d.transaction_today_amt * 1e6;
  }
  let series = Object.keys(days)
    .sort()
    .reverse()
    .slice(0, 100)
    .map((day) => [
      day,
      ...groups.map((keys) => keys.reduce((s, k) => s + days[day][k], 0)),
    ]);
  if (
    series.length < 76 ||
    series.some((row) => row.slice(1).some((v) => !Number.isFinite(v)))
  )
    throw Error("Incomplete Treasury data");
  return series;
}
export function rolling(series, n, department = false) {
  const end = Date.parse(series[0][0]),
    span = n * 864e5;
  const window = (i) =>
    n === 1
      ? [series[i]]
      : series.filter(
          ([day]) =>
            end - Date.parse(day) >= i * span &&
            end - Date.parse(day) < (i + 1) * span,
        );
  if (end - Date.parse(series.at(-1)[0]) < span * 2)
    throw Error("Insufficient history");
  return Object.keys(department ? bureaus : departments)
    .map((label, index) => {
      const i = index + (department ? Object.keys(departments).length : 0);
      let sum = (j) => window(j).reduce((s, r) => s + r[i + 1], 0);
      return [
        label,
        sum(0),
        sum(1),
        series
          .slice(0, n === 1 ? 20 : 2 * n)
          .reverse()
          .map((r) => r[i + 1]),
      ];
    })
    .sort((a, b) => b[1] - a[1]);
}
const levels = {
  S1311: "Central government",
  S1312: "State / regional",
  S1313: "Local government",
  S1314: "Social security funds",
};
const cats = {
  T_1100: "Personal income",
  T_1200: "Corporate income",
  T_2000: "Social contributions",
  T_3000: "Payroll",
  T_4000: "Property",
  T_5000: "Goods & services",
  T_6000: "Other taxes",
  rest: "Other income taxes",
  T_1000: "Income & profits",
};
// Some OECD XDC extracts attach the wrong ISO label to these national
// currency series. The amounts themselves are in the domestic units.
export function currencyFor(code, raw) {
  return (
    {
      BB: { BOB: "BBD" },
      BZ: { BBD: "BZD" },
      BO: { BZD: "BOB" },
      MR: { MRO: "MRU" },
      ZM: { ZMK: "ZMW" },
    }[code]?.[raw] || raw
  );
}
// The World Bank series covers the central government and leaves out most social
// contributions. Those taxes are part of the total, so a newer World Bank year
// replaces the latest wider figure only when it is higher.
function fallbackYear(code, fallback) {
  const share = (year) => world.data[code][year][world.keys.indexOf("tax")];
  const years = Object.keys(fallback);
  const newest = years.at(-1);
  const wide = years.findLast((year) => fallback[year][1] !== "taxwb");
  return wide && share(wide) >= share(newest) ? wide : newest;
}
export function compile(amounts, levelCSV, ratios) {
  const grouped = {},
    out = {};
  for (const file of [amounts, levelCSV, ratios]) {
    const [header, ...lines] = file.trim().split(/\r?\n/);
    if (
      !header.startsWith(
        "DATAFLOW,REF_AREA,MEASURE,SECTOR,STANDARD_REVENUE,CTRY_SPECIFIC_REVENUE,UNIT_MEASURE,FREQ,TIME_PERIOD,OBS_VALUE,OBS_STATUS,UNIT_MULT,",
      )
    )
      throw Error("OECD schema changed");
    for (const line of lines) {
      let [
        ,
        code,
        measure,
        sector,
        category,
        ,
        unit,
        ,
        year,
        value,
        ,
        exp,
        ,
        ,
        currency,
      ] = line.split(",");
      if (
        !value ||
        (unit !== "XDC" && unit !== "PT_B1GQ") ||
        measure !== "TAX_REV" ||
        !/^\d{4}$/.test(year) ||
        !Number.isFinite(+value)
      )
        continue;
      if (unit === "PT_B1GQ") {
        if (sector === "S13" && category === "_T" && +value > 0) {
          const rec = grouped[code]?.[year];
          if (rec?._T) rec.taxGDP = +value;
        }
        continue;
      }
      let rec = ((grouped[code] ??= {})[year] ??= { currency });
      rec[sector === "S13" ? category : sector] = Math.round(value * 10 ** exp);
    }
  }
  for (const [code, c] of Object.entries(catalog)) {
    let data = grouped[c.iso3] || {};
    let year = +Object.keys(data)
      .filter((y) => data[y]._T > 0 && y >= 2015)
      .at(-1);
    let p = Object.keys(c.pop || {}).at(-1);
    if (year) {
      let a = data[year],
        prior = data[year - 1];
      const split = a.T_1100 > 0 && a.T_1200 > 0;
      for (let r of Object.values(data))
        if (r.T_1000 != null && r.T_1100 != null && r.T_1200 != null)
          r.rest = r.T_1000 - r.T_1100 - r.T_1200;
      function rows(labels) {
        return Object.entries(labels)
          .filter(
            ([k]) =>
              a[k] > 0 &&
              (k !== "rest" || a[k] > a._T * 0.00001) &&
              (!Object.hasOwn(cats, k) ||
                (split
                  ? k !== "T_1000"
                  : !["rest", "T_1100", "T_1200"].includes(k))),
          )
          .map(([k, name]) => [
            name,
            a[k],
            prior?.[k] ?? null,
            Object.values(data)
              .filter((r) => r.currency === a.currency && r[k] != null)
              .map((r) => r[k]),
          ])
          .sort((a, b) => b[1] - a[1]);
      }
      out[code] = {
        year,
        currency: currencyFor(code, a.currency),
        total: a._T,
        taxGDP: a.taxGDP,
        prior: prior?._T,
        categories: rows(cats),
        levels: rows(levels),
        source: "oecd",
      };
    } else if (c.fallback) {
      year = +fallbackYear(code, c.fallback);
      if (year) {
        const [total, source] = c.fallback[year],
          prev = c.fallback[year - 1];
        const row = world.data[code]?.[year];
        out[code] = {
          year,
          taxGDP:
            row?.[world.keys.indexOf("source")] === source
              ? row[world.keys.indexOf("tax")]
              : undefined,
          currency: "USD",
          total,
          source,
          prior: prev?.[1] === source ? prev[0] : null,
          categories: [],
          levels: [],
        };
      }
    }
    if (out[code]) {
      const py = c.pop?.[year] ? year : +p;
      Object.assign(out[code], { population: c.pop?.[py], popYear: py });
    }
  }
  if (
    Object.keys(out).length < 160 ||
    ["US", "BR", "MX", "CA"].some(
      (k) =>
        !out[k]?.taxGDP || !out[k]?.categories.length || !out[k]?.levels.length,
    )
  )
    throw Error("Incomplete OECD update");
  return out;
}
export async function refresh(key) {
  async function get(url) {
    let r = await fetch(url, {
      headers: {
        "User-Agent":
          "TAXDAQ/1.0 (+https://taxdaq.org/sources)",
        Accept: url === treasury ? "application/json" : "text/csv",
      },
      signal: AbortSignal.timeout(55000),
    });
    if (!r.ok) throw Error("Feed HTTP " + r.status);
    return r;
  }
  if (key === "daily") return daily(await (await get(treasury)).json());
  return compile(
    ...(await Promise.all(
      [urls.amounts, urls.levels, urls.ratios].map(async (url) =>
        (await get(url)).text(),
      ),
    )),
  );
}
