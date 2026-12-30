"""Tries to prove the medicine price reference wrong. See research/medicine-reference.md.

    python3 scripts/medicine-reference-check.py          the tests on months the reference has not seen
    python3 scripts/medicine-reference-check.py --hand   draws the 200 rows to read by hand

Run scripts/medicine-reference.py first: it downloads the data. Needs numpy.
Writes data/medicine-reference.json. Group figures only.
"""

import csv
import gzip
import hashlib
import importlib.util
import json
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location("reference", Path(__file__).with_name("medicine-reference.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
OUT = m.ROOT / "data" / "medicine-reference.json"
CHOOSE = [date(2026, k, 1) for k in range(1, 7)]
TEST = [date(2026, k, 1) for k in range(7, 13)]


def following(month):
    return date(month.year + month.month // 12, month.month % 12 + 1, 1)


def replay(t, months, model, strength=50.0, only=None, shift=False):
    """Quartiles for each purchase of a month, read from the 12 months before it that were already public."""
    rows, answers, seen = [], [], []
    for month in months:
        start, end = month.toordinal(), following(month).toordinal()
        known = (t.day >= start - m.YEAR) & (t.day < start) & (t.seen <= start)
        if only:
            known &= t.source == only
        found, _, steps = m.reference(t, np.flatnonzero(known), model, strength)
        order = sorted(found, key=lambda k: found[k]["buyers"])  # the next medicine in number of buyers
        swap = dict(zip(order, order[1:] + order[:1])) if shift else None
        met = {(t.thing[i], t.buyer[i]) for i in np.flatnonzero(known)}
        for i in np.flatnonzero((t.day >= start) & (t.day < end)):
            entry = found.get(swap.get(t.thing[i], -1) if shift else t.thing[i])
            if entry:
                rows.append(i)
                answers.append(m.read(entry, steps, t.logq[i], t.region[i]))
                seen.append((t.thing[i], t.buyer[i]) in met)
    return np.array(rows), np.array(answers), np.array(seen)


def pinball(price, answers):
    """Average error of the three quartiles together. Lower is better."""
    gap = price[:, None] - answers
    share = np.array([0.25, 0.5, 0.75])
    return np.maximum(share * gap, (share - 1) * gap).mean(1)


def redraw(buyers, statistic, draws=1000, seed=1):
    """95% range from drawing whole buyers again."""
    codes = np.unique(buyers, return_inverse=True)[1]
    rng, n = np.random.default_rng(seed), codes.max() + 1
    values = [statistic(np.bincount(rng.integers(0, n, n), minlength=n)[codes].astype(float)) for _ in range(draws)]
    return [round(float(v), 4) for v in np.quantile(values, [0.025, 0.975])]


def weighted_median(values, weight):
    order = np.argsort(values)
    total = np.cumsum(weight[order])
    return values[order][np.searchsorted(total, total[-1] / 2)]


def score(t, rows, answers, draws=1000):
    price, buyers = t.logp[rows], t.buyer[rows]
    below, above = price < answers[:, 0], price > answers[:, 2]
    miss = np.abs(price - answers[:, 1])
    ones = np.ones(len(rows))
    each = 1 / np.bincount(buyers)[buyers]
    return {
        "purchases": len(rows), "buyers": len(set(buyers)), "medicines": len(set(t.thing[rows])),
        "below": round(float(below.mean()), 4), "inside": round(float(1 - below.mean() - above.mean()), 4), "above": round(float(above.mean()), 4),
        "inside range": redraw(buyers, lambda w: (w * ~(below | above)).sum() / w.sum(), draws),
        "inside, buyers equal": round(float((each * ~(below | above)).sum() / each.sum()), 4),
        "above, buyers equal": round(float((each * above).sum() / each.sum()), 4),
        "typical error": round(float(np.exp(np.median(miss)) - 1), 4),
        "typical error range": redraw(buyers, lambda w: np.exp(weighted_median(miss, w)) - 1, draws),
        "within a quarter": round(float((miss < np.log(1.25)).mean()), 4),
        "loss": round(float(pinball(price, answers).mean()), 5),
    }


def paired(t, rows, ours, simple, draws=1000):
    """How much worse the plain median is than our reference on the same purchases. Above zero, ours is better."""
    price, buyers = t.logp[rows], t.buyer[rows]
    miss, other = np.abs(price - ours[:, 1]), np.abs(price - simple[:, 1])
    each = 1 / np.bincount(buyers)[buyers]
    loss = pinball(price, simple) - pinball(price, ours)
    loss = loss.reshape(len(rows), -1).mean(1)
    typical = lambda w: np.exp(weighted_median(other, w)) - np.exp(weighted_median(miss, w))
    ones = np.ones(len(rows))
    return {
        "typical error": round(float(typical(ones)), 4), "typical error range": redraw(buyers, typical, draws),
        "loss": round(float(loss.mean()), 5), "loss range": redraw(buyers, lambda w: (w * loss).sum() / w.sum(), draws),
        "loss, buyers equal": round(float((each * loss).sum() / each.sum()), 5),
        "loss, buyers equal, range": redraw(buyers, lambda w: (w * each * loss).sum() / (w * each).sum(), draws),
    }


# ---------- what the buyer expected, and whether anybody sold ----------

def expected(rows, months, count=1200):
    """Every item of a random set of purchases, with the buyer's estimate and the outcome."""
    folder = m.WORK / "items"
    folder.mkdir(parents=True, exist_ok=True)
    start, end = months[0].toordinal(), following(months[-1]).toordinal()
    several = Counter(r["purchase"] for r in rows if r["source"] == "C" and start <= r["day"] < end)
    pool = sorted(k for k, n in several.items() if n >= 3)
    # An order by hash is random for our purpose, and stays the same when a rule adds or drops a purchase.
    chosen = sorted(pool, key=lambda k: hashlib.sha256(k.encode()).hexdigest())[:count]
    keep = ["idCompraItem", "codItemCatalogo", "unidadeMedida", "orcamentoSigiloso", "situacaoCompraItemNome", "quantidade", "valorUnitarioEstimado",
            "valorUnitarioResultado", "descricaoResumida", "dataInclusaoPncp", "tipoBeneficioNome", "numeroControlePNCPCompra"]

    def one(code):
        path = folder / (code + ".json.gz")
        if not path.exists():
            reply = m.ask("modulo-contratacoes/2.1_consultarItensContratacoes_PNCP_14133_Id?tipo=idCompra&codigo=" + code)
            with gzip.open(path, "wt") as out:
                json.dump([{k: r.get(k) for k in keep} for r in reply["resultado"]], out, ensure_ascii=False)
        return code, json.load(gzip.open(path))

    with ThreadPoolExecutor(4) as pool_:
        return dict(pool_.map(one, chosen)), len(pool)


# ---------- by hand ----------

def hand(t, count=200, seed=20261231):
    """Rows of the published reference to read by hand, with what the buyer typed."""
    rows = np.flatnonzero(t.day > t.day.max() - m.YEAR)
    found, _, steps = m.reference(t, rows, m.FULL)
    used = sorted(int(i) for entry in found.values() for i in entry["rows"])
    for n, i in enumerate(random.Random(seed).sample(used, count), 1):
        r = t.rows[i]
        q = np.exp(m.read(found[t.thing[i]], steps, t.logq[i], t.region[i]))
        yield {"n": n, "source": r["source"], "id": r["id"], "code": r["thing"][0], "unit": r["thing"][1], "name": r["name"], "text": " ".join((r["text"] or "").split()),
               "brand": " ".join((r["brand"] or "").split()), "registration": r.get("code", ""), "price": r["price"], "amount": r["amount"], "ratio": round(r["price"] / q[1], 2)}


def registrations(rows):
    """BPS buyers type the Anvisa registration. Does that product match the medicine and unit in the same row?"""
    listed = {m.re.sub(r"\D", "", r["REGISTRO"]): (m.plain(r["SUBSTÂNCIA"]), r["APRESENTAÇÃO"]) for r in m.products()}
    words = lambda text: {w[:6] for w in m.re.findall(r"[A-Z]{5,}", m.plain(text))}
    count = Counter()
    for r in rows:
        code = m.re.sub(r"\D", "", r.get("code") or "")
        product = listed.get(code)
        if r["source"] != "B" or len(code) != 13 or not product:
            continue
        kind = "tablets and capsules" if r["thing"][1] in ("COMPRIMIDO", "CAPSULA", "DRAGEA") else "other forms"
        ours, theirs = m.same_strength(r["name"], r["thing"][1]), m.strength(product[1])
        count[kind, "with a listed registration"] += 1
        count[kind, "substance differs"] += not words(r["name"]) & words(product[0])
        count[kind, "form or content differs"] += m.units_in_box(product[1], r["thing"][1]) is None
        if ours[0] and theirs:
            count[kind, "strength compared"] += 1
            count[kind, "strength differs"] += theirs not in ours
    return {k: {b: n for (a, b), n in count.items() if a == k} for k in ("tablets and capsules", "other forms")}


def wilson(k, n, z=1.96):
    middle, half = (k / n + z * z / 2 / n) / (1 + z * z / n), z * np.sqrt(k / n * (1 - k / n) / n + z * z / 4 / n / n) / (1 + z * z / n)
    return [round(float(middle - half), 4), round(float(middle + half), 4)]


# ---------- the tests ----------

def spread(t):
    """How much of the price differences goes with facts about the purchase. Last 12 months, inside each medicine."""
    rows = np.flatnonzero(t.day > t.day.max() - m.YEAR)
    rows = rows[m.usable(t, rows)]
    count = np.bincount(t.thing[rows], minlength=len(t.things))
    rows = rows[count[t.thing[rows]] >= 10]
    r = [t.rows[i] for i in rows]
    month = (t.day[rows] - t.day[rows].min()) // 30.5
    level = np.array(["MEF".index(x["level"]) if x["level"] in "MEF" else 1 for x in r])
    facts = {
        "quantity": t.logq[rows][:, None],
        "region": np.eye(5)[t.region[rows]][:, 1:],
        "month": np.eye(13)[month.astype(int)][:, 1:],
        "level of government": np.eye(3)[level][:, 1:],
        "purchase method": np.array([[x["register"], x["auction"]] for x in r], float),
    }
    groups = m.split(t.thing[rows])

    def centered(table):
        table = table.copy()
        for g in groups:
            table[g] -= table[g].mean(0)
        return table

    y = centered(t.logp[rows][:, None])[:, 0]
    parts = {k: centered(v) for k, v in facts.items()}
    codes = np.unique(t.buyer[rows], return_inverse=True)[1]
    fold = np.random.default_rng(1).permutation(codes.max() + 1)[codes] % 10

    def explained(names):
        """Share of the variance explained for buyers the model has not seen."""
        x = np.column_stack([parts[k] for k in names])
        guess = np.zeros(len(y))
        for f in range(10):
            out = fold == f
            guess[out] = x[out] @ np.linalg.lstsq(x[~out], y[~out], rcond=None)[0]
        return guess

    guesses = {k: explained([k]) for k in facts} | {"all together": explained(list(facts))}
    result = {}
    for k, g in guesses.items():
        result[k] = {
            "explained": round(float(1 - ((y - g) ** 2).sum() / (y**2).sum()), 4),
            "range": redraw(t.buyer[rows], lambda w, g=g: 1 - (w * (y - g) ** 2).sum() / (w * y**2).sum(), 300),
        }
    slope = np.linalg.lstsq(np.column_stack(list(parts.values())), y, rcond=None)[0][0]
    ratio = lambda v: float(np.median([np.exp(np.subtract(*np.quantile(v[g], [0.75, 0.25]))) for g in groups]))
    return {"purchases": len(rows), "medicines": len(groups), "explained": result, "price change for ten times the quantity": round(float(10**slope - 1), 4),
            "upper over lower quarter": round(ratio(y), 3), "upper over lower quarter, adjusted": round(ratio(y - guesses["all together"]), 3)}


def money(t, rows, answers, draws=1000):
    """What the purchases above their upper quarter would free at the middle price."""
    price, amount = np.exp(t.logp[rows]), np.exp(t.logq[rows])
    low, middle, high = np.exp(answers).T
    sane = np.abs(t.logp[rows] - answers[:, 1]) < np.log(10)
    value = price * amount * sane
    over = (price > high) & sane
    full, part = np.where(over, (price - middle) * amount, 0), np.where(over, (price - high) * amount, 0)
    buyers = t.buyer[rows]
    top = np.argsort(-full)[:10]
    trimmed, rest = full.copy(), value.copy()
    trimmed[top] = rest[top] = 0
    solid = np.array([t.things[k][1] in ("COMPRIMIDO", "CAPSULA", "DRAGEA") for k in t.thing[rows]])
    late = t.day[rows] >= date(2026, 10, 1).toordinal()
    miss = t.logp[rows] - answers[:, 1]
    mean = [np.bincount(buyers[h & sane], miss[h & sane], buyers.max() + 1) / np.maximum(np.bincount(buyers[h & sane], minlength=buyers.max() + 1), 1) for h in (~late, late)]
    enough = np.minimum(*[np.bincount(buyers[h & sane], minlength=buyers.max() + 1) for h in (~late, late)]) >= 10
    other = np.where(late, mean[0][buyers], mean[1][buyers])
    level = np.array([t.rows[i]["level"] for i in rows])
    share = lambda x, v=value: round(float(x.sum() / v.sum()), 4)
    drawn = np.random.default_rng(2)
    pair = np.column_stack([mean[0][enough], mean[1][enough]])
    again = [np.corrcoef(pair[drawn.integers(0, len(pair), len(pair))].T)[0, 1] for _ in range(1000)]
    return {
        "value awarded, R$": round(float(value.sum())), "left out as likely unit errors": int((~sane).sum()), "purchases above": int(over.sum()),
        "freed at the middle price, R$": round(float(full.sum())), "share": share(full), "share range": redraw(buyers, lambda w: (w * full).sum() / (w * value).sum(), draws),
        "share, only down to the upper quarter": share(part), "its range": redraw(buyers, lambda w: (w * part).sum() / (w * value).sum(), draws),
        "share without the ten largest": round(float(trimmed.sum() / rest.sum()), 4),
        "by level": {k: {"share": round(float(full[level == k].sum() / value[level == k].sum()), 4), "value": round(float(value[level == k].sum()))} for k in "MEF"},
        "extra tablets and capsules": round(float((full / middle)[solid].sum())), "their freed value, R$": round(float(full[solid].sum())),
        "tablets and capsules awarded": round(float((amount * sane)[solid].sum())),
        "extra as a share of them": redraw(buyers, lambda w: (w * full / middle)[solid].sum() / (w * amount * sane)[solid].sum(), draws),
        "buyers in both halves": int(enough.sum()), "repeats, correlation": round(float(np.corrcoef(pair.T)[0, 1]), 3), "repeats range": [round(float(v), 3) for v in np.quantile(again, [0.025, 0.975])],
        "share of the freed value from buyers above the middle in the other half": round(float(full[enough[buyers] & (other > 0)].sum() / full[enough[buyers]].sum()), 4),
    }


def outcomes(t, items):
    """Buyer's estimate against our reference, and what happened to the item."""
    place = {k: i for i, k in enumerate(t.things)}
    final = {}
    status = Counter()
    for code, rows in items.items():
        for r in rows:
            old = final.get(r["idCompraItem"])
            if not old or old[1]["situacaoCompraItemNome"] == "Em andamento":
                final[r["idCompraItem"]] = (code, r)
    cases = []
    for code, r in final.values():
        state = r["situacaoCompraItemNome"]
        if state not in ("Homologado", "Deserto", "Fracassado") or not r["codItemCatalogo"]:
            continue
        text = m.plain(r["unidadeMedida"])
        size = m.re.fullmatch(r"(.+?) ([\d.,]+) (\S+)", text)
        unit = m.unit_of(size.group(1), float(size.group(2).replace(",", ".")), size.group(3)) if size else m.unit_of(text, 0, None)
        thing = place.get((int(r["codItemCatalogo"]), unit))
        status["items with a code"] += 1
        if thing is None or r["orcamentoSigiloso"] or not (r["valorUnitarioEstimado"] or 0) > 0 or not (r["quantidade"] or 0) > 0:
            continue
        cases.append((thing, date.fromisoformat(r["dataInclusaoPncp"][:10]), np.log(r["valorUnitarioEstimado"]), np.log(r["quantidade"]), state,
                      np.log(r["valorUnitarioResultado"]) if (r["valorUnitarioResultado"] or 0) > 0 else np.nan, code))
    region = {r["purchase"]: t.region[i] for i, r in enumerate(t.rows) if r["source"] == "C"}
    lines = []
    for month in sorted({c[1].replace(day=1) for c in cases if c[1] >= date(2026, 1, 1)}):
        start = month.toordinal()
        known = np.flatnonzero((t.day >= start - m.YEAR) & (t.day < start) & (t.seen <= start))
        found, _, steps = m.reference(t, known, m.FULL)
        for thing, day, guess, logq, state, paid, code in cases:
            if day.replace(day=1) == month and thing in found:
                middle = m.read(found[thing], steps, logq, region[code])[1]
                lines.append((guess - middle, state != "Homologado", paid - middle, code))
    ratio = np.array([x[0] for x in lines])
    unsold = np.array([x[1] for x in lines])
    paid = np.array([x[2] for x in lines])
    code = np.unique([x[3] for x in lines], return_inverse=True)[1]
    sane = np.abs(ratio) < np.log(10)
    edges = [0, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 10]
    table = []
    for a, b in zip(edges, edges[1:]):
        pick = sane & (np.exp(ratio) >= a) & (np.exp(ratio) < b)
        sold = pick & ~unsold & np.isfinite(paid)
        table.append({"estimate over reference": [a, b], "items": int(pick.sum()), "unsold": round(float(unsold[pick].mean()), 4),
                      "unsold range": redraw(code[pick], lambda w, u=unsold[pick]: (w * u).sum() / w.sum(), 500), "paid over reference, median": round(float(np.exp(np.median(paid[sold]))), 3)})
    def inside(first, second):
        """Unsold share of the first group less the second, inside one purchase: the terms, the place and the buyer are equal."""
        gaps, weights = [], []
        for g in m.split(code):
            a, b = g[first[g]], g[second[g]]
            if len(a) and len(b):
                gaps.append(unsold[a].mean() - unsold[b].mean())
                weights.append(1 / (1 / len(a) + 1 / len(b)))
        gaps, weights = np.array(gaps), np.array(weights)
        return {"gap": round(float((gaps * weights).sum() / weights.sum()), 4), "range": redraw(np.arange(len(gaps)), lambda w: (w * gaps * weights).sum() / (w * weights).sum()), "purchases": len(gaps)}

    between = lambda a, b: sane & (np.exp(ratio) >= a) & (np.exp(ratio) < b)
    sold = sane & ~unsold & np.isfinite(paid) & (np.abs(paid) < np.log(10))
    own, ours = np.abs(paid - ratio)[sold], np.abs(paid)[sold]
    return {
        "purchases": len(items), "items compared": int(sane.sum()), "unsold": round(float(unsold[sane].mean()), 4), "by estimate": table,
        "same purchase, estimate under 0.75 against 0.75 to 1.5": inside(between(0, 0.75), between(0.75, 1.5)),
        "same purchase, estimate 0.75 to 1.25 against 1.25 to 2 (added after the first run)": inside(between(0.75, 1.25), between(1.25, 2)),
        "sold items": int(sold.sum()), "estimate over reference, median": round(float(np.exp(np.median(ratio[sane]))), 3),
        "typical error of the buyer's estimate": round(float(np.exp(np.median(own)) - 1), 4), "typical error of the reference": round(float(np.exp(np.median(ours)) - 1), 4),
        "reference closer than the estimate": round(float((ours < own).mean()), 4), "closer range": redraw(code[sold], lambda w: (w * (ours < own)).sum() / w.sum()),
    }


def main():
    rows, read = m.purchases()
    t = m.Table(rows)
    if "--hand" in sys.argv:
        for row in hand(t):
            print(json.dumps(row, ensure_ascii=False))
        return
    result = {"about": "Tests of the medicine price reference. See research/medicine-reference.md.", "checked": str(date.today())}

    def keep(name, value):
        result[name] = value
        print(name, json.dumps(value, ensure_ascii=False), flush=True)

    page = json.loads((m.ROOT / "public" / "medicine-prices.json").read_text())
    keep("published", {"medicines": len(page["medicines"])} | {k: page[k] for k in ("purchases", "buyers", "from", "to")})
    keep("rows", read)
    with open(m.ROOT / "data" / "medicine-reference-check.csv") as file:
        verdicts = Counter(r["verdict"] for r in csv.DictReader(file))
    total = sum(verdicts.values())
    keep("read by hand", dict(verdicts) | {"wrong, range": wilson(verdicts["wrong"], total), "wrong or cannot tell, range": wilson(verdicts["wrong"] + verdicts["cannot tell"], total)})
    keep("registrations", registrations(rows))
    keep("spread", spread(t))
    keep("choice on January to June 2026, loss", {
        name: score(t, *replay(t, CHOOSE, model)[:2], draws=20)["loss"] for name, model in (("plain", m.PLAIN), ("quantity", m.BY_QUANTITY), ("quantity and region", m.FULL))})
    chosen, answers, met = replay(t, TEST, m.FULL)
    tests = {"reference": score(t, chosen, answers), "buyers new to the medicine": score(t, chosen[~met], answers[~met])}
    many = np.array([n >= 10 for n in np.bincount(t.thing[chosen], minlength=len(t.things))])[t.thing[chosen]]
    tests["medicines bought ten times or more"] = score(t, chosen[many], answers[many])
    level = np.array([t.rows[i]["level"] for i in chosen])
    tests["cities only"] = score(t, chosen[level == "M"], answers[level == "M"])
    same, simple, _ = replay(t, TEST, m.PLAIN)
    assert (same == chosen).all()
    tests["plain median"] = score(t, same, simple)
    tests["plain median less reference (added after the first run)"] = paired(t, chosen, answers, simple)
    tests["another medicine (placebo)"] = score(t, *replay(t, TEST, m.FULL, shift=True)[:2])
    old, other, _ = replay(t, TEST, m.PLAIN, only="B")
    same = np.isin(chosen, old)
    tests["BPS alone"], tests["reference, same purchases as BPS"] = score(t, old, other), score(t, chosen[same], answers[same])
    keep("test on July to December 2026", tests)
    keep("money", money(t, chosen, answers))
    items, pool = expected(rows, TEST)
    keep("estimates", {"purchases to draw from": pool} | outcomes(t, items))
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
