import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { compile } from "../src/feed.js";

const read = (file) =>
  JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url)));
const [catalog, world, clocks, urls] = [
  "catalog",
  "world",
  "clocks",
  "sources",
].map(read);
const share = (code, year) => world.data[code][year][world.keys.indexOf("tax")];

// The smallest OECD extract compile() accepts, with the published totals.
// Countries without OECD detail take their figure from the committed catalog.
function extract() {
  const header =
    "DATAFLOW,REF_AREA,MEASURE,SECTOR,STANDARD_REVENUE,CTRY_SPECIFIC_REVENUE,UNIT_MEASURE,FREQ,TIME_PERIOD,OBS_VALUE,OBS_STATUS,UNIT_MULT,REVENUE_CODE,DECIMALS,CURRENCY";
  const files = { amounts: [header], levels: [header], ratios: [header] };
  for (const [code, row] of Object.entries(clocks)) {
    if (row.source !== "oecd") continue;
    const line = (sector, category, unit, value) =>
      `OECD,${catalog[code].iso3},TAX_REV,${sector},${category},_T,${unit},A,${row.year},${value},A,0,,,${row.currency}`;
    files.amounts.push(
      line("S13", "_T", "XDC", row.total),
      line("S13", "T_2000", "XDC", 1),
    );
    files.levels.push(line("S1311", "_T", "XDC", 1));
    files.ratios.push(line("S13", "_T", "PT_B1GQ", row.taxGDP));
  }
  return Object.fromEntries(
    Object.entries(files).map(([name, lines]) => [name, lines.join("\n")]),
  );
}
const files = extract();
const compiled = compile(files.amounts, files.levels, files.ratios);
const derived = Object.keys(clocks).filter((k) => clocks[k].source !== "oecd");

test("fallback clocks use the latest year within the broadest coverage", () => {
  assert.ok(derived.length > 40);
  for (const code of derived) {
    const rows = Object.entries(catalog[code].fallback);
    const wider = rows.filter(([, [, source]]) => source !== "taxwb");
    const eligible = code === "MO" || !wider.length ? rows : wider;
    const latest = Math.max(...eligible.map(([year]) => Number(year)));
    assert.equal(compiled[code].year, latest, code);
  }
});

// Read by hand from the two source files, UNU-WIDER 2025 and World Bank WDI.
test("a higher central-only percentage does not displace broader coverage", () => {
  for (const [code, year, percent, source] of [
    ["AE", 2022, "20.00", "grd"],
    ["AL", 2023, "25.47", "grd"],
    ["BA", 2023, "37.14", "grd"],
    ["BY", 2023, "35.34", "grd"],
    ["CY", 2023, "28.15", "grd"],
    ["ET", 2023, "6.82", "grd"],
    ["GW", 2023, "9.17", "grd"],
    ["MK", 2023, "29.55", "grd"],
    ["RU", 2023, "30.47", "grd"],
    ["TJ", 2022, "19.74", "grd"],
    ["TZ", 2023, "11.48", "grd"],
    // The newer central-only share is higher for Lebanon and Saudi Arabia.
    ["LB", 2021, "5.78", "grd"],
    ["MO", 2024, "27.46", "taxwb"],
    ["SA", 2023, "7.99", "grd"],
    // The World Bank is the only source.
    ["AD", 2024, "15.57", "taxwb"],
    ["IQ", 2019, "1.46", "taxwb"],
    // No newer World Bank year.
    ["IN", 2023, "17.32", "grd"],
    ["VE", 2015, "20.19", "grd"],
  ]) {
    const row = compiled[code];
    assert.deepEqual(
      [code, row.year, row.taxGDP.toFixed(2), row.source],
      [code, year, percent, source],
    );
  }
});

test("the bundled clocks match a new compile of the bundled data", () => {
  for (const code of derived)
    assert.deepEqual(clocks[code], compiled[code], code);
});

// What the database held while the newest year won.
const stored = structuredClone(clocks);
for (const code of derived) {
  const year = Object.keys(catalog[code].fallback).at(-1);
  const [total, source] = catalog[code].fallback[year];
  Object.assign(stored[code], {
    year: +year,
    taxGDP: share(code, year),
    total,
    source,
    prior: null,
  });
}
// An OECD row does come from the live feed, so it can differ from the build.
stored.DE.total *= 1.1;
// The Worker reads the names of the built files, and no build is needed here.
// The browser renderer opens a channel that would keep this process alive.
const replaced = {
  "virtual:manifest":
    'export default { "src/client.jsx": { file: "client.js", css: ["client.css"] } }',
  "virtual:renderer": 'export { renderToString } from "react-dom/server"',
};
let vite, worker;
before(async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 31, 12) });
  vite = await createServer({
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: {
        "./dist/.vite/manifest.json": "virtual:manifest",
        "react-dom/server.browser": "virtual:renderer",
      },
    },
    plugins: [
      {
        name: "replaced",
        resolveId: (id) => (id in replaced ? id : null),
        load: (id) => replaced[id],
      },
    ],
  });
  worker = await vite.ssrLoadModule("/worker.jsx");
});
after(async () => {
  await vite.close();
  mock.timers.reset();
});
const rows = {
  clocks: { name: "clocks", refreshed: "", payload: JSON.stringify(stored) },
};
const env = {
  DB: {
    prepare: () => ({
      all: async () => ({ results: Object.values(rows) }),
      bind: (name, refreshed, payload) => ({
        run: async () => {
          rows[name] = { name, refreshed, payload };
        },
      }),
    }),
  },
};
const get = async (path) =>
  (
    await worker.default.fetch(new Request("https://taxdaq.org" + path), env)
  ).text();
const served = async (code) => {
  const { clocks } = JSON.parse(await get("/api/feeds?country=" + code));
  return clocks[code].taxGDP.toFixed(2);
};
// React separates neighboring strings with empty comments.
const page = async (path) => (await get(path)).replaceAll("<!-- -->", "");
const vintage = async (path) => {
  const html = await page(path);
  assert.match(html, /class="digits"/, path + " has a clock");
  return html.match(/<p class="vintage">(.*?)<\/p>/)?.[1];
};

test("the API replaces stored rows from the previous release, except those the OECD updates", async () => {
  assert.equal(await served("RU"), "30.47");
  assert.equal(await served("AE"), "20.00");
  assert.equal(await served("LB"), "5.78");
  // Germany is 38.43% in the build and 10% higher in the database.
  assert.equal(await served("DE"), "42.27");
});

test("the weekly refresh publishes after the change of year and size", async () => {
  const web = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const name = Object.keys(files).find((key) => urls[key] === url);
    assert.ok(name, "Unexpected request " + url);
    return new Response(files[name]);
  };
  try {
    await worker.publish(env, "clocks");
  } finally {
    globalThis.fetch = web;
  }
  const { RU, AE } = JSON.parse(rows.clocks.payload);
  assert.deepEqual([RU.year, RU.source], [2023, "grd"]);
  assert.deepEqual([AE.year, AE.source], [2022, "grd"]);
  assert.equal(await served("RU"), "30.47");
  assert.equal(await served("DE"), "38.43");
});

test("the clock names the year and the coverage behind an older or narrower figure", async () => {
  for (const [path, note] of [
    ["/countries/russia", "2023 data"],
    ["/pt-br/countries/russia", "Dados de 2023"],
    ["/countries/lebanon", "2021 data"],
    ["/countries/andorra", "2024 data, central government"],
    ["/pt-br/countries/andorra", "Dados de 2024, governo central"],
    // The OECD published 2025 for Germany and 2024 for Argentina.
    ["/countries/germany", undefined],
    ["/countries/argentina", undefined],
    // The government of Macao collects all of its taxes.
    ["/countries/macao-sar-china", undefined],
  ])
    assert.equal(await vintage(path), note, path);
});

test("a new year marks only the figures the usual publishing delay does not explain", async () => {
  mock.timers.setTime(Date.UTC(2027, 0, 2, 12));
  try {
    for (const [path, note] of [
      ["/countries/united-states", undefined],
      ["/countries/brazil", undefined],
      ["/countries/germany", undefined],
      ["/countries/argentina", "2024 data"],
      ["/countries/russia", "2023 data"],
      ["/countries/macao-sar-china", "2024 data"],
      ["/countries/saudi-arabia", "2023 data"],
    ])
      assert.equal(await vintage(path), note, path);
  } finally {
    mock.timers.setTime(Date.UTC(2026, 11, 31, 12));
  }
});

test("rankings name the rows that cover the central government only", async () => {
  const marked = async (path) =>
    [
      ...(await page(path)).matchAll(
        /<button class="[^"]*">\d+<img[^>]*><span>([^<]*)<small[^>]*>([^<]*)<\/small>/g,
      ),
    ].map(([, name, note]) => [name, note].join(": "));
  // The World Bank is the source of 15 rows for 2024, Macao included.
  for (const field of ["tax", "capita", "gdpDays", "effort"]) {
    const english = await marked("/countries?year=2024&indicator=" + field);
    assert.ok(english.includes("Russia: central government"), field);
    assert.ok(!english.some((row) => row.startsWith("Macao")), field);
    if (field === "tax") assert.equal(english.length, 14);
  }
  const portuguese = await marked("/pt-br/countries?year=2024");
  assert.ok(portuguese.includes("Rússia: governo central"));
  assert.deepEqual(
    await marked("/countries?year=2024&indicator=workerDays"),
    [],
  );
});

test("the sources page says what each fallback series covers", async () => {
  const basis = async (path) =>
    (await page(path)).match(/<section class="base"[^]*?<\/section>/)[0];
  assert.match(
    await basis("/sources?country=AD"),
    /World Bank tax-to-GDP ratio × nominal GDP in 2024 \(derived USD estimate, central government only, without most social contributions\)/,
  );
  assert.match(
    await basis("/sources?country=AE"),
    /UNU-WIDER tax-to-GDP ratio × nominal GDP in 2022 \(derived USD estimate, government coverage varies, may include taxes on oil and mining\)/,
  );
  // The government of Macao collects all of its taxes.
  assert.match(
    await basis("/sources?country=MO"),
    /World Bank tax-to-GDP ratio × nominal GDP in 2024 \(derived USD estimate, government coverage varies\)/,
  );
});

test("the sources page names the year of the share it applies", async () => {
  // Tajikistan has World Bank shares for 2023 and 2024, and the clock uses 2022.
  assert.match(
    await page("/sources?country=TJ"),
    /We apply the 2022 tax-to-GDP share to both years\./,
  );
  assert.match(
    await page("/pt-br/sources?country=RU"),
    /Aplicamos aos dois anos a proporção de tributos no PIB de 2023\./,
  );
});

test("held GDP is explained in both languages and has no comparator", async () => {
  mock.timers.setTime(Date.UTC(2027, 0, 2, 12));
  try {
    for (const code of ["AF", "CU", "LB", "PS", "SN", "CK", "NU"]) {
      const { clocks, gdp } = JSON.parse(
        await get("/api/feeds?country=" + code),
      );
      assert.equal(gdp[2027].method, "held", code);
      assert.equal(clocks[code].prior, null, code);
      assert.match(
        await page("/sources?country=" + code),
        /reuse the 2026 estimate/,
      );
      assert.match(
        await page("/pt-br/sources?country=" + code),
        /Repetimos a de 2026/,
      );
    }
  } finally {
    mock.timers.setTime(Date.UTC(2026, 11, 31, 12));
  }
});
