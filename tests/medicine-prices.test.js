import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  digits,
  enoughBuyers,
  place,
  range,
  read,
  recordLink,
  regions,
  search,
  thin,
  unitName,
} from "../src/medicine-prices.js";

const raw = readFileSync("public/medicine-prices.json", "utf8");
const data = JSON.parse(raw);
const list = read(data);
const find = (id) => list.find((m) => m.id === id);

test("every medicine has enough buyers, ordered quartiles and dates inside the window", () => {
  assert.ok(list.length > 2000);
  assert.equal(new Set(list.map((m) => m.id)).size, list.length);
  for (const m of list) {
    assert.ok(m.buyers >= 5, m.id);
    assert.ok(m.purchases >= m.buyers, m.id);
    assert.ok(m.logs[0] <= m.logs[1] && m.logs[1] <= m.logs[2], m.id);
    assert.ok(m.seen[0] <= m.usual && m.usual <= m.seen[1], m.id);
    assert.ok(m.latest >= data.from && m.latest <= data.to, m.id);
    if (m.ceiling) {
      assert.ok(m.ceiling.low > 0 && m.ceiling.low <= m.ceiling.high, m.id);
      assert.ok(m.ceiling.products >= 1, m.id);
    }
  }
});

test("the file names no buyer and no supplier", () => {
  assert.deepEqual(data.fields.length, data.medicines[0].length);
  assert.doesNotMatch(raw, /prefeitura|municipio de|ltda|cnpj|\b\d{14}\b/i);
  for (const m of list)
    for (const r of m.records) {
      assert.match(r, /^\d{17}$/);
      assert.match(recordLink(r), /^https:\/\/cnetmobile\.estaleiro\.serpro/);
    }
});

test("search works with English and Portuguese names, accents and glued strengths", () => {
  const first = (text) => search(list, text)[0]?.name ?? "";
  assert.match(first("simvastatin 20mg"), /^Sinvastatina, 20 mg/);
  assert.match(first("amoxicillin 500"), /^Amoxicilina, 500 mg/);
  assert.match(first("omeprazole"), /^Omeprazol/);
  assert.match(first("Ácido acetilsalicílico 100"), /^Ácido acetilsalicílico/);
  assert.match(first("aspirin"), /^Ácido acetilsalicílico/);
  assert.match(first("warfarin"), /^Varfarina/);
  assert.match(first("hydrochlorothiazide"), /^Hidroclorotiazida/);
  assert.match(first("soro fisiologico"), /^Cloreto de sódio, 0,9/);
  assert.match(first("vitamin c"), /^Ácido ascórbico/);
  assert.deepEqual(search(list, "  "), []);
  assert.deepEqual(search(list, "xyzzy"), []);
});

test("a strength must match in full: 5 mg never finds 50 mg", () => {
  for (const m of search(list, "losartana 50", 50))
    assert.match(m.name, /\b50\b/);
  assert.deepEqual(search(list, "losartana 5"), []);
});

test("larger quantities do not raise the price of losartan, and regions move it", () => {
  const losartan = find("268856-comprimido");
  const small = range(losartan, 1000);
  const large = range(losartan, 1000000);
  assert.ok(large.middle < small.middle);
  const north = range(losartan, 1000, data.regions.N);
  assert.ok(north.middle > small.middle);
  assert.deepEqual(Object.keys(data.regions), Object.keys(regions));
});

test("outside the quantities seen the nearest one is used, and the page can say so", () => {
  const m = { logs: [0, 1, 2], slope: -0.1, seen: [10, 1000] };
  assert.equal(range(m, 10).clamped, false);
  assert.deepEqual(range(m, 5), { ...range(m, 10), clamped: true });
  assert.equal(range(m, 1e9).used, 1000);
});

test("a typed price is placed without a verdict on anybody", () => {
  const fair = { low: 1, middle: 1.5, high: 2 };
  assert.equal(place(1, fair), "inside");
  assert.equal(place(2, fair), "inside");
  assert.equal(place(0.9, fair), "below");
  assert.equal(place(2.1, fair), "above");
  assert.equal(place(15, fair), "unit");
  assert.equal(place(0.15, fair), "unit");
  assert.equal(place(5, fair, { low: 3, high: 4 }), "ceiling");
  assert.equal(place(3.5, fair, { low: 3, high: 4 }), "above");
  assert.equal(place("", fair), null);
  assert.equal(place(null, fair), null);
});

test("thin evidence, small prices and units read well", () => {
  assert.equal(thin({ buyers: enoughBuyers - 1 }), true);
  assert.equal(thin({ buyers: enoughBuyers }), false);
  assert.equal(digits(0.0498), 4);
  assert.equal(digits(12.3), 2);
  assert.equal(unitName("Frasco 100 ml", false), "bottle of 100 ml");
  assert.equal(unitName("Frasco 100 ml", true), "frasco de 100 ml");
  assert.equal(unitName("Capsula", true), "cápsula");
  for (const m of list)
    assert.notEqual(unitName(m.unit, false), m.unit.toLowerCase(), m.unit);
});

test("the figures quoted on the page hold together", () => {
  const study = JSON.parse(
    readFileSync("data/medicine-reference.json", "utf8"),
  );
  const tests = study["test on July to December 2026"];
  assert.ok(tests.reference.loss < tests["plain median"].loss);
  assert.ok(
    tests.reference["typical error"] * 10 <
      tests["another medicine (placebo)"]["typical error"],
  );
  const { money } = study;
  assert.ok(money["share range"][0] < money.share);
  assert.ok(money.share < money["share range"][1]);
  const rows = readFileSync("data/medicine-reference-check.csv", "utf8")
    .trim()
    .split("\n")
    .slice(1);
  assert.equal(rows.length, 200);
  assert.equal(
    rows.filter((r) => r.includes(",wrong,")).length,
    study["read by hand"].wrong,
  );
});
