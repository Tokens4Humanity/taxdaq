import { normalize } from "./locale.js";

// Fewer different buyers than this and the page says the evidence is thin.
export const enoughBuyers = 10;
export const regions = {
  N: ["North", "Norte"],
  NE: ["Northeast", "Nordeste"],
  CO: ["Central-West", "Centro-Oeste"],
  SE: ["Southeast", "Sudeste"],
  S: ["South", "Sul"],
};
const forms = {
  comprimido: ["tablet", "comprimido"],
  capsula: ["capsule", "cápsula"],
  dragea: ["coated tablet", "drágea"],
  frasco: ["bottle", "frasco"],
  "frasco-ampola": ["vial", "frasco-ampola"],
  ampola: ["ampoule", "ampola"],
  bisnaga: ["tube", "bisnaga"],
  tubo: ["tube", "tubo"],
  bolsa: ["bag", "bolsa"],
  seringa: ["syringe", "seringa"],
  tubete: ["cartridge", "tubete"],
  sache: ["sachet", "sachê"],
  envelope: ["sachet", "envelope"],
  embalagem: ["package", "embalagem"],
  flaconete: ["small bottle", "flaconete"],
  pote: ["jar", "pote"],
  supositorio: ["suppository", "supositório"],
  pastilha: ["lozenge", "pastilha"],
};

export function unitName(unit, pt) {
  const [form, ...content] = unit.split(" ");
  const name = forms[form.toLowerCase()]?.[pt ? 1 : 0] ?? form.toLowerCase();
  const size = content.join(" ").replace(" mcl", " µl");
  return size ? name + (pt ? " de " : " of ") + size : name;
}

export function read(data) {
  return data.medicines.map((row) => {
    const [code, unit, name, logs, slope, seen, usual] = row;
    const [buyers, purchases, latest, ceiling, records] = row.slice(7);
    return {
      id: code + "-" + normalize(unit).replaceAll(" ", "-"),
      ...{ code, unit, name, logs, slope, seen, usual },
      ...{ buyers, purchases, latest, records },
      ceiling: ceiling && {
        low: ceiling[0],
        high: ceiling[1],
        products: ceiling[2],
      },
      key: key(name + " " + unit),
    };
  });
}

// Portuguese and English names of a medicine mostly differ in spelling:
// simvastatin and sinvastatina, amoxicillin and amoxicilina.
const other = {
  acetaminophen: "paracetamol",
  albuterol: "salbutamol",
  aspirin: "acetilsalicilico",
  aas: "acetilsalicilico",
  saline: "cloreto sodio",
  penicillin: "benzilpenicilina",
  adrenalina: "epinefrina",
  adrenaline: "epinefrina",
  noradrenalina: "norepinefrina",
};
const phrases = {
  "soro fisiologico": "cloreto sodio 0,9",
  "vitamina c": "acido ascorbico",
  "vitamin c": "acido ascorbico",
};
export function key(text) {
  return normalize(text)
    .replace(/(\d)[.,](\d{1,2})(?!\d)/g, "$1,$2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/[a-z]+/g, (word) =>
      word
        .replace(/ph/g, "f")
        .replace(/th/g, "t")
        .replace(/ch/g, "c")
        .replace(/y/g, "i")
        .replace(/w/g, "v")
        .replace(/k/g, "c")
        .replace(/m(?=[^aeioumpb])/g, "n")
        .replace(/(.)\1+/g, "$1"),
    );
}

export function search(list, text, limit = 8) {
  const plain = normalize(text).replace(/\s+/g, " ");
  const words = key(
    (phrases[plain] ?? plain).replace(/[a-z]+/g, (word) => other[word] ?? word),
  )
    .split(/[^a-z0-9,]+/)
    .filter(Boolean)
    // An ending can differ: omeprazole, omeprazol.
    .map((w) => (w.length > 5 ? w.replace(/[aeo]$/, "") : w));
  if (!words.length) return [];
  return list
    .filter((m) => {
      const own = m.key.split(/[^a-z0-9,]+/);
      return words.every((w) =>
        own.some((o) => (/^\d/.test(w) ? o === w : o.startsWith(w))),
      );
    })
    .sort(
      (a, b) =>
        b.key.startsWith(words[0]) - a.key.startsWith(words[0]) ||
        // The medicine alone before its combinations with others.
        a.key.includes("asociad") - b.key.includes("asociad") ||
        b.buyers - a.buyers,
    )
    .slice(0, limit);
}

// The middle half of prices for this quantity. Outside the quantities seen we
// use the nearest one seen, because nothing supports a wider guess.
export function range(medicine, quantity, step = 0) {
  const [least, most] = medicine.seen;
  const used = Math.min(most, Math.max(least, quantity));
  const [low, middle, high] = medicine.logs.map((v) =>
    Math.exp(v + medicine.slope * Math.log(used) + step),
  );
  return { low, middle, high, used, clamped: used !== quantity };
}

export const thin = (medicine) => medicine.buyers < enoughBuyers;

// Where a price falls. Ten times the middle is more often a box than a unit.
export function place(price, { low, middle, high }, ceiling) {
  if (!(price > 0)) return null;
  if (price >= 10 * middle || price <= middle / 10) return "unit";
  if (ceiling && price > ceiling.high) return "ceiling";
  return price < low ? "below" : price > high ? "above" : "inside";
}

// A tablet can cost four cents, so small prices need more digits.
export const digits = (value) => (value < 1 ? 4 : 2);

export const recordLink = (id) =>
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=" +
  id;
export const rowsLink = (code) =>
  "https://dadosabertos.compras.gov.br/modulo-pesquisa-preco/1.1_consultarMaterial_CSV?pagina=1&tamanhoPagina=500&tipo=codigoItemCatalogo&codigo=" +
  code;
