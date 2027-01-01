// Reviewed current-price observations in the clock currency where WEO has a gap.
// A new matching IMF forecast takes precedence over these dated fallbacks.
const runRate = (source, currency, observed, url) => ({
  source,
  currency,
  observed,
  url,
  forecast: (observed.reduce((n, x) => n + x, 0) * 365) / 181,
  method: "pace",
});
export const supplements = {
  CU: {
    source: "CEEC · MFP",
    currency: "CUP",
    observed: [],
    forecast: 132910000000 / 0.11,
    method: "deficit",
    proxy: true,
    url: "https://www.netzwerk-cuba.org/wp-content/uploads/2026/10/Reporte-CEEC-sobre-Economia-Cubana-Enero-Junio-2026-1.pdf#page=45",
  },
  NU: {
    source: "ADB",
    currency: "NZD",
    observed: [],
    forecast: 54240000 * 1.01 * 1.038,
    method: "inflation",
    proxy: true,
    url: "https://www.adb.org/where-we-work/niue/economy",
    baseUrl: "https://kidb.adb.org/economies/niue",
  },
  LB: {
    source: "World Bank",
    currency: "USD",
    observed: [],
    forecast: 39260000000,
    method: "annual",
    url: "https://documents1.worldbank.org/curated/en/099643112212622732/pdf/IDU-89614720-b480-47cb-a962-7e7a9210415d.pdf",
  },
  SN: runRate(
    "ANSD",
    "XOF",
    [6292630000000, 6311950000000],
    "https://www.ansd.sn/sites/default/files/2026-10/Rapport_T2_2026_vf.pdf#page=17",
  ),
  PS: runRate(
    "PCBS",
    "USD",
    [4542900000, 5344100000],
    "https://www.pcbs.gov.ps/Statistics/LoadExcelTable?itemId=24161",
  ),
  CK: runRate(
    "CISO",
    "NZD",
    [196800000, 223000000],
    "https://stats.gov.ck/national-accounts-june-quarter-2026/",
  ),
  AF: {
    source: "World Bank",
    currency: "USD",
    observed: [],
    url: "https://thedocs.worldbank.org/en/doc/f2bc573d321cea645142da37660c6d78-0280012026/original/Fall-ADU-November-2026-Full-Final.pdf#page=91",
    method: "fiscal",
    previous: 20301000000,
    current: 23080000000,
    forecast: (20301000000 * 79 + 23080000000 * 286) / 365,
  },
};

// These countries have no IMF forecast, so each new year starts without one.
// Repeat the last reviewed year, labeled as such, until a new figure is added.
// Only the year just before is repeated, so an old figure cannot stay for long.
export function heldGDP(rows, year) {
  const last = rows?.[year - 1];
  if (rows?.[year] || !last?.method || last.method === "held") return rows;
  const { source, currency, url, forecast, proxy } = last;
  return {
    ...rows,
    [year]: {
      source,
      currency,
      url,
      forecast,
      ...(proxy && { proxy }),
      observed: [],
      method: "held",
      from: year - 1,
    },
  };
}

export const previousGDP = {
  CK: {
    source: "CISO",
    currency: "NZD",
    observed: [],
    forecast: 715400000,
    url: "https://stats.gov.ck/national-accounts-annual-2025/",
  },
  NU: {
    source: "ADB",
    currency: "NZD",
    observed: [],
    forecast: 54240000,
    url: supplements.NU.baseUrl,
  },
  CU: {
    source: "CEEC · MFP",
    currency: "CUP",
    observed: [],
    forecast: 67642000000 / 0.054,
    proxy: true,
    url: supplements.CU.url.replace("page=45", "page=44"),
  },
};
