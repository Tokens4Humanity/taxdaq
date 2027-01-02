"""Why do neighboring cities pay different prices for the same medicine?

    python3 scripts/neighbor-prices.py                  rebuild data/neighbor-prices.json
    python3 scripts/neighbor-prices.py --provisional    same, marked as made with partial data

Plan, written before any price gap was computed: docs/experiments/neighbor-prices/plan.md

Sources: Compras.gov.br open data and Banco de Precos em Saude (BPS), read with the code of
scripts/medicine-reference.py; IBGE municipal map and list of municipalities; IBGE 2022
Census population (table 4714, variable 93). Medicine downloads stay in work/medicines and
IBGE files in work/neighbors. Both are reused. Needs Python 3.11+ and numpy.

The result file names no city, company or purchase: every id in it comes from a shuffle.
"""

import argparse
import functools
import gzip
import importlib.util
import itertools
import json
import math
import re
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path
from statistics import NormalDist

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "work" / "neighbors"
RESULTS = ROOT / "data" / "neighbor-prices.json"
IBGE = "https://servicodados.ibge.gov.br/api/"
MESH = IBGE + "v3/malhas/paises/BR?formato=application/json&intrarregiao=municipio&qualidade=maxima"
CITIES = IBGE + "v1/localidades/municipios"
POPULATION = IBGE + "v3/agregados/4714/periodos/2022/variaveis/93?localidades=N6[all]"

spec = importlib.util.spec_from_file_location("reference", ROOT / "scripts" / "medicine-reference.py")
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)
# The same few texts are cleaned over a million times; remembering the answers halves the reading time.
reference.plain = functools.lru_cache(maxsize=None)(reference.plain)

FIRST, LAST = date(2025, 1, 1), date(2026, 12, 31)
CHECKED = "2027-01-01"
DAYS = 90         # the two purchases of one observation
FAR_KM = 150      # centers of a "distant" city
HABIT_FROM = 5    # medicines a pair needs for test 4
DRAWS = 1000
SEED = 2027
FACTS = ["log_quantity", "direct", "auction", "register", "days", "bps", "log_population"]
GROUPS = {"log_quantity": [0], "method": [1, 2, 3], "days": [4], "bps": [5], "log_population": [6]}
FIELDS = ["pair", "a", "b", "state", "medicine", "log_gap", *FACTS, "same_seller", "buy_a", "buy_b",
          "far_same_state", "far_other_state"]


# ---------- IBGE ----------

def cached(name, url):
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(url, headers={"User-Agent": reference.AGENT, "Accept-Encoding": "gzip"})
        with urllib.request.urlopen(request, timeout=300) as reply:
            body = reply.read()
        if body[:2] == b"\x1f\x8b":
            body = gzip.decompress(body)
        json.loads(body)  # never keep a broken answer
        path.write_bytes(body)
    return json.loads(path.read_bytes())


def read_mesh(topology):
    """Centers (lon, lat) by city code, and the pairs of cities that share a border line.

    In TopoJSON a line shared by two shapes is stored once and both point to it, so two cities
    are neighbors when they use the same arc. Touching at one point is not enough.
    """
    scale, shift = np.array(topology["transform"]["scale"]), np.array(topology["transform"]["translate"])
    arcs = [np.cumsum(np.array(arc, float), axis=0) * scale + shift for arc in topology["arcs"]]
    owners, centers = defaultdict(set), {}
    for shape in next(iter(topology["objects"].values()))["geometries"]:
        code = str(shape["properties"]["codarea"])
        polygons = shape["arcs"] if shape["type"] == "MultiPolygon" else [shape["arcs"]]
        total, moment = 0.0, np.zeros(2)
        for polygon in polygons:
            for number, ring in enumerate(polygon):
                points = []
                for i in ring:
                    owners[i if i >= 0 else ~i].add(code)
                    points.append(arcs[i] if i >= 0 else arcs[~i][::-1])
                xy = np.concatenate(points)
                origin = xy[0]
                x, y = (xy - origin).T
                cross = x * np.roll(y, -1) - np.roll(x, -1) * y
                area = cross.sum() / 2
                if not area:
                    continue
                center = origin + np.array([((x + np.roll(x, -1)) * cross).sum(), ((y + np.roll(y, -1)) * cross).sum()]) / (6 * area)
                size = abs(area) if number == 0 else -abs(area)  # the other rings are holes
                total += size
                moment += size * center
        centers[code] = tuple(moment / total)
    borders = {pair for who in owners.values() for pair in itertools.combinations(sorted(who), 2)}
    return centers, borders


def distance_km(lon1, lat1, lon2, lat2):
    """Haversine distance. Works on numbers and on arrays."""
    lon1, lat1, lon2, lat2 = map(np.radians, (lon1, lat1, lon2, lat2))
    h = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(h))


def places():
    """City code by (state, name), centers, neighbors by border and by immediate region, population."""
    centers, borders = read_mesh(cached("mesh.json", MESH))
    population = {s["localidade"]["id"]: int(s["serie"]["2022"])
                  for s in cached("population-2022.json", POPULATION)[0]["resultados"][0]["series"] if s["serie"]["2022"].isdigit()}
    codes, regions = {}, defaultdict(list)
    for city in cached("cities.json", CITIES):
        code, region = str(city["id"]), city.get("regiao-imediata")
        if code not in centers or code not in population:
            continue
        state = (region["regiao-intermediaria"] if region else city["microrregiao"]["mesorregiao"])["UF"]["sigla"]
        codes[state, reference.plain(city["nome"])] = code
        if region:
            regions[region["id"]].append(code)
    same_region = {pair for who in regions.values() for pair in itertools.combinations(sorted(who), 2)}
    return {"codes": codes, "centers": centers, "population": population, "border": borders, "region": same_region}


# ---------- purchases ----------

def purchases():
    """Usable city purchases of 2025 and 2026. The filter for unit errors looks at all buyers."""
    if not any((reference.WORK / "compras").glob("*.json.gz")):
        reference.download(LAST)
    # The same three steps as reference.purchases(), with the BPS years fixed so a rerun does not depend on today.
    first, _ = reference.compras()
    second, _ = reference.bps([FIRST.year, LAST.year])
    rows, _ = reference.together(first, second)
    rows = [r for r in rows if FIRST.toordinal() <= r["day"] <= LAST.toordinal()]
    good = reference.usable(reference.Table(rows), np.arange(len(rows)))
    return [r for r, ok in zip(rows, good) if ok and r["level"] == "M"]


def digits(cnpj):
    """A company number as 14 digits, or '' when there is none."""
    found = re.sub(r"\D", "", str(cnpj or ""))
    return found.zfill(14) if found.strip("0") else ""


def purchase_key(row, city):
    """Purchase numbers repeat between buyers and sources. All blank ones of a city count as one purchase."""
    number = str(row["purchase"] or "").strip()
    if number.lstrip("0") in ("", "None"):
        return ("", city, "")
    return (row["source"], row["buyer"], number)


def record(row):
    """An order of the rows that does not look at the price."""
    number = str(row["id"])
    return (row["source"], len(number), number, str(row["purchase"]), str(row["supplier"]), row["day"], row["amount"])


def closest(first, second, max_days=DAYS):
    """The two purchases closest in date, then closest in quantity, then by record number. None if too far apart."""
    def order(couple):
        x, y = couple
        ratio = abs(round(math.log(x["amount"]) - math.log(y["amount"]), 9))
        return (abs(x["day"] - y["day"]), ratio, *sorted([record(x), record(y)]))

    couples = [c for c in itertools.product(first, second) if abs(c[0]["day"] - c[1]["day"]) <= max_days]
    return min(couples, key=order) if couples else None


def observe(rows, place, neighbors, max_days=DAYS):
    """One observation for each pair of neighbors and medicine, with one distant purchase of each kind.

    rows carry 'code', the IBGE code of the city. City A is the one with the lower code.
    """
    by = defaultdict(lambda: defaultdict(list))
    for r in rows:
        by[r["thing"]][r["code"]].append(r)
    nearby = defaultdict(set)
    for a, b in neighbors:
        nearby[a].add(b)
        nearby[b].add(a)
    cities = sorted({r["code"] for r in rows})
    index = {c: i for i, c in enumerate(cities)}
    lon, lat = np.array([place["centers"][c] for c in cities]).reshape(-1, 2).T
    state = np.array([int(c[:2]) for c in cities])
    distant = {}

    def allowed(a):
        """Cities far enough from A and not its neighbors."""
        if a not in distant:
            i = index[a]
            far = distance_km(lon[i], lat[i], lon, lat) >= FAR_KM
            far[[index[b] for b in nearby[a] if b in index]] = False
            distant[a] = far
        return distant[a]

    found = []
    for thing in sorted(by):
        members = by[thing]
        couples = []
        for a in sorted(members):
            for b in sorted(nearby[a]):
                if a < b and b in members:
                    couple = closest(members[a], members[b], max_days)
                    if couple:
                        couples.append((a, b, *couple))
        if not couples:
            continue
        pool = sorted((r for who in members.values() for r in who), key=record)
        day = np.array([r["day"] for r in pool])
        logq = np.log([r["amount"] for r in pool])
        where = np.array([index[r["code"]] for r in pool])
        for a, b, x, y in couples:
            apart = np.abs(day - x["day"])
            eligible = (apart <= max_days) & allowed(a)[where]
            far = {}
            for name, there in (("far_same_state", state[where] == int(a[:2])), ("far_other_state", state[where] != int(a[:2]))):
                who = np.flatnonzero(eligible & there)
                if len(who):
                    # closest in quantity to B, then closest in date to A, then record number (the order of the pool)
                    gap = np.round(np.abs(logq[who] - math.log(y["amount"])), 9)
                    z = pool[who[np.lexsort((who, apart[who], gap))[0]]]
                    far[name] = math.log(x["price"]) - math.log(z["price"])
                else:
                    far[name] = math.nan
            sellers = digits(x["supplier"]), digits(y["supplier"])
            found.append({
                "pair": (a, b), "a": a, "b": b, "medicine": thing,
                "log_gap": math.log(x["price"]) - math.log(y["price"]),
                "log_quantity": math.log(x["amount"]) - math.log(y["amount"]),
                "direct": int(x["direct"]) - int(y["direct"]), "auction": int(x["auction"]) - int(y["auction"]),
                "register": int(x["register"]) - int(y["register"]), "days": x["day"] - y["day"],
                "bps": int(x["source"] == "B") - int(y["source"] == "B"),
                "log_population": math.log(place["population"][a]) - math.log(place["population"][b]),
                "same_seller": int(bool(sellers[0]) and sellers[0] == sellers[1]),
                "buy_a": purchase_key(x, a), "buy_b": purchase_key(y, b),
                "seller_a": sellers[0], "seller_b": sellers[1], **far,
            })
    return found


def shuffled(values, rng):
    """value -> a number that says nothing about it."""
    values = sorted(set(values))
    return dict(zip(values, (int(i) for i in rng.permutation(len(values)))))


def table(found):
    """The observations as arrays with anonymous ids, in an order that does not depend on names or prices."""
    rng = np.random.default_rng(SEED)
    pair = shuffled((o["pair"] for o in found), rng)
    city = shuffled((o[side] for o in found for side in "ab"), rng)
    state = shuffled((o[side][:2] for o in found for side in "ab"), rng)
    medicine = shuffled((o["medicine"] for o in found), rng)
    buy = shuffled((o[side] for o in found for side in ("buy_a", "buy_b")), rng)
    seller = shuffled((o[side] for o in found for side in ("seller_a", "seller_b")), rng)
    found = sorted(found, key=lambda o: (pair[o["pair"]], medicine[o["medicine"]]))

    def column(get, kind=int):
        return np.array([get(o) for o in found], kind)

    t = {"pair": column(lambda o: pair[o["pair"]]), "medicine": column(lambda o: medicine[o["medicine"]])}
    for side in "ab":
        t[side] = column(lambda o: city[o[side]])
        t["state_" + side] = column(lambda o: state[o[side][:2]])
        t["buy_" + side] = column(lambda o: buy[o["buy_" + side]])
        t["seller_" + side] = column(lambda o: seller[o["seller_" + side]] if o["seller_" + side] else -1)
    t["state"] = t["state_a"]  # the state of the pair is the state of city A
    for name in ("log_gap", "log_quantity", "log_population", "far_same_state", "far_other_state"):
        t[name] = np.round(column(lambda o: o[name], float), 5)
    for name in ("direct", "auction", "register", "days", "bps", "same_seller"):
        t[name] = column(lambda o: o[name])
    return t


# ---------- statistics ----------
# Every statistic takes a matrix of weights W: one row for each redraw of the cities, one column
# for each observation. Row 0 is the data as they are, so it gives the value and the rest the range.

def draws(t):
    """1 and then 1,000 redraws of cities; a pair counts the product of the draws of its two cities."""
    cities = int(max(t["a"].max(), t["b"].max())) + 1 if len(t["a"]) else 1
    present = np.unique(np.concatenate([t["a"], t["b"]]))
    count = np.zeros((DRAWS + 1, cities))
    count[0, present] = 1
    if len(present):
        rng = np.random.default_rng(SEED)
        count[1:, present] = rng.multinomial(len(present), np.full(len(present), 1 / len(present)), DRAWS)
    return count


def weights(t, count, rows, one_vote):
    """Weights of the chosen observations. With one_vote each pair of cities adds up to one."""
    base = np.ones(len(rows))
    if one_vote and len(rows):
        base = 1 / np.bincount(t["pair"][rows])[t["pair"][rows]]
    return count[:, t["a"][rows]] * count[:, t["b"][rows]] * base


def number(value):
    return None if not np.isfinite(value) else float(value)


def summary(values):
    """Value and 95% range from the point estimate followed by the redraws."""
    rest = values[1:][np.isfinite(values[1:])]
    return {"value": number(values[0]), "range": [number(q) for q in np.percentile(rest, [2.5, 97.5])] if len(rest) else [None, None]}


def divide(top, bottom):
    return np.divide(top, bottom, out=np.full(np.shape(top), np.nan), where=bottom != 0)


def medians(values, W):
    """The weighted median of each row of W."""
    if not len(values):
        return np.full(len(W), np.nan)
    order = np.argsort(values, kind="stable")
    v, total = values[order], np.cumsum(W[:, order], axis=1)
    half, slack = total[:, -1:] / 2, 1e-9 * total[:, -1:]
    low = np.minimum((total < half - slack).sum(1), len(v) - 1)
    high = np.minimum((total <= half + slack).sum(1), len(v) - 1)
    return np.where(total[:, -1] > 0, (v[low] + v[high]) / 2, np.nan)


def typical(gaps, W):
    """Typical gap: how much more the dearer one pays at the median."""
    return np.expm1(medians(np.abs(gaps), W))


def distance_test(t, count, one_vote, far):
    rows = np.flatnonzero(np.isfinite(t[far]))
    W = weights(t, count, rows, one_vote)
    near, away = typical(t["log_gap"][rows], W), typical(t[far][rows], W)
    return {"observations": len(rows), "near": summary(near), "far": summary(away), "ratio": summary(divide(near, away))}


def within_medicine(t, W):
    """exp of the mean over medicines of [mean |gap| with different sellers - mean |gap| with the same seller].

    A gap is a log price ratio, so this is a ratio of price ratios. Only medicines with both kinds count.
    """
    if not len(t["pair"]):
        return np.full(len(W), np.nan), 0
    order = np.argsort(t["medicine"], kind="stable")
    starts = np.flatnonzero(np.diff(t["medicine"][order], prepend=-1))
    size, same = np.abs(t["log_gap"][order]), t["same_seller"][order].astype(bool)
    V = W[:, order]
    means = []
    for mask in (~same, same):
        means.append(divide(np.add.reduceat(V * (mask * size), starts, axis=1), np.add.reduceat(V * mask, starts, axis=1)))
    difference = means[0] - means[1]
    both = np.isfinite(difference)
    mean = divide(np.where(both, difference, 0).sum(1), both.sum(1).astype(float))
    return np.exp(mean), int(both[0].sum())


def seller_test(t, W):
    same = t["same_seller"].astype(bool)
    gaps = {name: typical(t["log_gap"][mask], W[:, mask]) for name, mask in (("same", same), ("different", ~same))}
    inside, medicines = within_medicine(t, W)
    equal = t["log_gap"][same] == 0
    return {
        "same": {"observations": int(same.sum()), **summary(gaps["same"])},
        "different": {"observations": int((~same).sum()), **summary(gaps["different"])},
        "ratio": summary(divide(gaps["different"], gaps["same"])),
        "within_medicine": {"medicines": medicines, **summary(inside)},
        "same_price_share": summary(divide(W[:, same] @ equal, W[:, same].sum(1))),
    }


def held_out(t, W, columns):
    """Linear model without intercept, each state predicted from the pairs that do not touch it.

    Returns 1 - sum of squared errors / sum of squared gaps for each row of W, and the predictions of row 0.
    """
    y = t["log_gap"]
    X = np.column_stack([t[FACTS[i]] for i in columns]).astype(float)
    scale = np.sqrt((X**2).mean(0))
    X = X / np.where(scale > 0, scale, 1)
    k = X.shape[1]
    XX, Xy = (X[:, :, None] * X[:, None, :]).reshape(len(y), k * k), X * y[:, None]
    # Sums are taken once for each combination of the states of A and B, then added up for each fold.
    ends, group = np.unique(np.column_stack([t["state_a"], t["state_b"]]), axis=0, return_inverse=True)
    table = np.column_stack([XX, Xy, y**2])
    sums = np.stack([W[:, group.ravel() == g] @ table[group.ravel() == g] for g in range(len(ends))])
    error, predicted = np.zeros(len(W)), np.zeros(len(y))
    for state in np.unique(t["state"]):
        train = sums[(ends != state).all(1)].sum(0)
        held = sums[ends[:, 0] == state].sum(0)  # the state of a pair is the state of city A
        fit = np.linalg.pinv(train[:, : k * k].reshape(-1, k, k), rcond=1e-10)
        beta = np.einsum("dij,dj->di", fit, train[:, k * k : -1])
        error += (held[:, -1] - 2 * np.einsum("di,di->d", beta, held[:, k * k : -1])
                  + np.einsum("di,dij,dj->d", beta, held[:, : k * k].reshape(-1, k, k), beta))
        test = t["state"] == state
        predicted[test] = X[test] @ beta[0]
    return 1 - divide(error, W @ (y**2)), predicted


def facts_test(t, W):
    if not len(t["pair"]):
        empty = summary(np.full(len(W), np.nan))
        return {"explained": empty, "each": {name: empty for name in GROUPS}, "coefficients": dict.fromkeys(FACTS)}, np.zeros(0)
    score, predicted = held_out(t, W, range(len(FACTS)))
    each = {name: summary(held_out(t, W, columns)[0]) for name, columns in GROUPS.items()}
    X = np.column_stack([t[name] for name in FACTS]).astype(float)
    root = np.sqrt(W[0])
    beta = np.linalg.lstsq(X * root[:, None], t["log_gap"] * root, rcond=None)[0]
    return {"explained": summary(score), "each": each, "coefficients": dict(zip(FACTS, map(float, beta)))}, predicted


def repeats(t, gaps, other_sellers=False):
    """For each pair of test 4: the mean product, the mean squared gap and the two cities."""
    products, squares, first, second = [], [], [], []
    order = np.argsort(t["pair"], kind="stable")
    for rows in np.split(order, np.flatnonzero(np.diff(t["pair"][order])) + 1):
        if len(rows) < HABIT_FROM:
            continue
        i, j = (rows[k] for k in np.triu_indices(len(rows), 1))
        apart = (t["buy_a"][i] != t["buy_a"][j]) & (t["buy_b"][i] != t["buy_b"][j])
        if other_sellers:
            for side in ("seller_a", "seller_b"):
                apart &= (t[side][i] != t[side][j]) & (t[side][i] >= 0) & (t[side][j] >= 0)
        if not apart.any():
            continue
        products.append(np.mean(gaps[i[apart]] * gaps[j[apart]]))
        squares.append(np.mean(gaps[rows] ** 2))
        first.append(t["a"][rows[0]])
        second.append(t["b"][rows[0]])
    return np.array(products), np.array(squares), first, second


def habit(t, count, gaps, other_sellers=False):
    """Share of the gap that repeats in another medicine bought in another purchase.

    For each pair with five or more medicines: the mean product of the gaps of two medicines whose purchases
    differ on side A and on side B, and the mean squared gap. Each pair counts the same, so the share is the
    mean over pairs of the first divided by the mean over pairs of the second. With other_sellers the two
    medicines must also have different sellers on side A and on side B.
    """
    products, squares, first, second = repeats(t, gaps, other_sellers)
    if not len(products):
        return {"pairs": 0, **summary(np.full(len(count), np.nan))}
    W = count[:, first] * count[:, second]
    return {"pairs": len(products), **summary(divide(W @ products, W @ squares))}


def analyse(t, one_vote=False):
    """The four tests on one table of observations."""
    count = draws(t)
    everything = np.arange(len(t["pair"]))
    W = weights(t, count, everything, one_vote)
    facts, predicted = facts_test(t, W)
    flips = np.random.default_rng(SEED).choice([-1.0, 1.0], len(everything))
    share = habit(t, count, t["log_gap"])
    other = habit(t, count, t["log_gap"], other_sellers=True)

    def plain_share(found):
        return {"value": found["value"], "range": found["range"]}

    return {
        "typical_gap": summary(typical(t["log_gap"], W)),
        "distance": {**distance_test(t, count, one_vote, "far_same_state"),
                     "other_state": distance_test(t, count, one_vote, "far_other_state")},
        "seller": seller_test(t, W),
        "facts": facts,
        "habit": {"pairs": share["pairs"], "share": plain_share(share),
                  "placebo": plain_share(habit(t, count, t["log_gap"] * flips)),
                  "after_facts": plain_share(habit(t, count, t["log_gap"] - predicted)),
                  "other_sellers": other},
    }


def counts(t, rows, unmatched):
    gaps = np.abs(t["log_gap"])
    return {
        "city_purchases": rows, "unmatched_purchases": unmatched, "observations": len(gaps),
        "pairs": len(np.unique(t["pair"])), "cities": len(np.unique(np.concatenate([t["a"], t["b"]]))),
        "medicines": len(np.unique(t["medicine"])), "states": len(np.unique(t["state"])),
        "same_seller": int(t["same_seller"].sum()), "over_three_times": int((gaps >= math.log(3)).sum()),
    }


def rounded(value, places=4):
    if isinstance(value, dict):
        # The coefficient of one day is tiny, so coefficients keep two more places.
        return {k: rounded(v, 6 if k == "coefficients" else places) for k, v in value.items()}
    if isinstance(value, list):
        return [rounded(v, places) for v in value]
    return round(value, places) if isinstance(value, float) else value


# ---------- added after seeing the results ----------
# Asked for in a review of the finished figures. None of this was in the plan and none of it decides anything.
# All of it describes the main sample, with the same 1,000 redraws of cities.

def reweighted(t, W, key):
    """Ratio of typical gaps (different / same seller) with both groups holding the same mix of `key`.

    In each redraw the rows with different sellers are weighted so that each medicine (or pair of cities)
    weighs as much as among the rows with the same seller. Same-seller rows of a medicine with no
    different-seller row are left out.
    """
    order = np.argsort(t[key], kind="stable")
    labels, gaps, same = t[key][order], t["log_gap"][order], t["same_seller"][order].astype(bool)
    V = W[:, order]
    starts = np.flatnonzero(np.diff(labels, prepend=-1))
    size = np.diff(np.append(starts, len(labels)))
    of_same = np.repeat(np.add.reduceat(V * same, starts, axis=1), size, axis=1)
    of_other = np.repeat(np.add.reduceat(V * ~same, starts, axis=1), size, axis=1)
    factor = np.divide(of_same, of_other, out=np.zeros_like(of_same), where=of_other > 0)
    matched = np.where(same, V * (of_other > 0), V * factor)
    first, second = typical(gaps[same], matched[:, same]), typical(gaps[~same], matched[:, ~same])
    return {**summary(divide(second, first)), "same": float(first[0]), "different": float(second[0]),
            "same_rows_used": int((matched[0, same] > 0).sum())}


def without_one_state(t, count):
    """The other-state comparison of test 1 without one state: the one whose removal moves the ratio most.

    A state is removed with every pair that has a city in it. The state is chosen by the value alone.
    """
    def without(state, redraws):
        keep = (t["state_a"] != state) & (t["state_b"] != state) & np.isfinite(t["far_other_state"])
        rows = np.flatnonzero(keep)
        W = weights(t, redraws, rows, False)
        ratio = divide(typical(t["log_gap"][rows], W), typical(t["far_other_state"][rows], W))
        return ratio, len(rows)

    everything = without(-1, count[:1])[0][0]
    state = max(np.unique(t["state"]), key=lambda s: np.nan_to_num(abs(without(s, count[:1])[0][0] - everything)))
    ratio, rows = without(state, count)
    return {"state": int(state), "observations": rows, **summary(ratio)}


def power(t, count):
    """Chance that test 1 would have met its rule if the true ratio of typical gaps were 0.9 or 0.8.

    A normal approximation: the log of the estimated ratio varies around the true log with the standard
    deviation it has over the redraws (s). The rule needs an estimate of at most ln 0.9 and a range
    wholly below zero, taken as estimate + 1.96 s < 0.
    """
    rows = np.flatnonzero(np.isfinite(t["far_same_state"]))
    W = weights(t, count, rows, False)
    ratio = divide(typical(t["log_gap"][rows], W), typical(t["far_same_state"][rows], W))[1:]
    s = float(np.std(np.log(ratio[np.isfinite(ratio) & (ratio > 0)])))
    bar = min(math.log(0.9), -1.96 * s)
    return {"if_true_ratio_0.9": NormalDist(math.log(0.9), s).cdf(bar),
            "if_true_ratio_0.8": NormalDist(math.log(0.8), s).cdf(bar)}


def after_results(t):
    """Figures added after seeing the results. They decide nothing."""
    count = draws(t)
    W = weights(t, count, np.arange(len(t["pair"])), False)
    products, squares, first, second = repeats(t, t["log_gap"])
    pairs = count[:, first] * count[:, second]
    own = squares > 0  # a pair whose gaps are all zero has no share of its own
    each = divide(pairs[:, own] @ (products[own] / squares[own]), pairs[:, own].sum(1))
    largest = np.argsort(-products, kind="stable")  # the pairs that add most to the share
    other = ~t["same_seller"].astype(bool)
    squared = t["log_gap"] ** 2
    over = np.abs(t["log_gap"]) >= math.log(3)
    return {
        "about": "Added after seeing the results. Nothing here decides a test.",
        "habit_each_pair": {"pairs": int(own.sum()), **summary(each)},
        "habit_without_top": {str(n): float(products[largest[n:]].sum() / squares[largest[n:]].sum()) for n in (1, 3, 5)},
        "seller_same_medicine_mix": reweighted(t, W, "medicine"),
        "seller_same_pair_mix": reweighted(t, W, "pair"),
        "different_seller_same_price": summary(divide(W[:, other] @ (t["log_gap"][other] == 0), W[:, other].sum(1))),
        "squared_gap_from_over_three_times": summary(divide(W @ (squared * over), W @ squared)),
        "other_state_without_largest": without_one_state(t, count),
        "distance_power": power(t, count),
    }


# ---------- the study ----------

def study(rows, place):
    """The main sample and every check of the plan."""
    matched = []
    for r in rows:
        r["code"] = place["codes"].get((r["state"], r["city"]))
        if r["code"]:
            matched.append(r)

    def sample(keep=lambda r: True, neighbors="border", max_days=DAYS):
        chosen = [r for r in rows if keep(r)]
        found = observe([r for r in chosen if r["code"]], place, place[neighbors], max_days)
        return found, len(chosen), sum(not r["code"] for r in chosen)

    def check(found, total, unmatched, one_vote=False):
        t = table(found)
        return t, {"counts": counts(t, total, unmatched), "results": analyse(t, one_vote)}

    found, total, unmatched = sample()
    main_table, main = check(found, total, unmatched)
    limit = math.log(3)
    # "Gaps under three times only" holds for the distant gaps too, which test 1 compares with the near ones.
    small = [{**o, **{f: o[f] if abs(o[f]) < limit else math.nan for f in ("far_same_state", "far_other_state")}}
             for o in found if abs(o["log_gap"]) < limit]
    # Keep the full-precision exclusion count alongside the count from the
    # published, five-decimal log gaps. Rounding can move a row across log(3).
    main["counts"]["excluded_at_full_precision"] = len(found) - len(small)
    samples = {
        "under_three_times": lambda: (small, total, unmatched),
        "bps_only": lambda: sample(lambda r: r["source"] == "B"),
        "tablets_and_capsules": lambda: sample(lambda r: r["thing"][1] in ("COMPRIMIDO", "CAPSULA")),
        "within_30_days": lambda: sample(max_days=30),
        "no_court_orders": lambda: sample(lambda r: not r["court"]),
        "one_vote_per_pair": lambda: (found, total, unmatched),
        "immediate_region": lambda: sample(neighbors="region"),
    }
    checks = {name: check(*make(), one_vote=name == "one_vote_per_pair")[1] for name, make in samples.items()}
    return main_table, main, checks, found


def write(path, t, main, checks, later, provisional):
    head = {
        "about": "Price gaps between neighboring cities that bought the same medicine. One row is one pair of cities and one "
                 "medicine. Ids are shuffled numbers; differences are city A minus city B and gaps are natural logs.",
        "checked": CHECKED, **({"provisional": True} if provisional else {}),
        "counts": main["counts"], "fields": FIELDS,
    }
    tail = {"results": rounded(main["results"]), "checks": rounded(checks), "after_results": rounded(later)}
    columns = [t[name].tolist() for name in FIELDS]
    lines = ",\n".join(json.dumps([None if v != v else v for v in row], separators=(",", ":")) for row in zip(*columns))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('%s,\n "observations": [\n%s\n ],\n%s\n' % (
        json.dumps(head, indent=1)[:-2], lines, json.dumps(tail, indent=1)[2:]))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--provisional", action="store_true", help="mark the results as made with partial data")
    args = parser.parse_args()
    t, result, checks, _ = study(purchases(), places())
    write(RESULTS, t, result, checks, after_results(t), args.provisional)
    for name, found in [("main", result), *checks.items()]:
        r = found["results"]
        print("%-21s obs %6d  gap %.3f  near/far %s  sellers %s  facts %s  habit %s" % (
            name, found["counts"]["observations"], r["typical_gap"]["value"] or math.nan, rounded(r["distance"]["ratio"]["value"], 3),
            rounded(r["seller"]["ratio"]["value"], 3), rounded(r["facts"]["explained"]["value"], 3), rounded(r["habit"]["share"]["value"], 3)))


if __name__ == "__main__":
    main()
