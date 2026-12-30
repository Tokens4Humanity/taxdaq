"""Tries to prove the medicine price reference wrong. See research/medicine-reference.md.

    python3 scripts/medicine-reference-check.py          the tests on months the reference has not seen
    python3 scripts/medicine-reference-check.py --hand   draws the 200 rows to read by hand

Run scripts/medicine-reference.py first: it downloads the data. Needs numpy.
Writes data/medicine-reference.json. Group figures only.
"""

import gzip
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
        order = sorted(found, key=lambda k: found[k]["quartiles"][1])
        swap = dict(zip(order, order[len(order) // 2:] + order[: len(order) // 2])) if shift else None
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
        "typical error": round(float(np.exp(np.median(miss)) - 1), 4),
        "typical error range": redraw(buyers, lambda w: np.exp(weighted_median(miss, w)) - 1, draws),
        "within a quarter": round(float((miss < np.log(1.25)).mean()), 4),
        "loss": round(float(pinball(price, answers).mean()), 5),
    }
