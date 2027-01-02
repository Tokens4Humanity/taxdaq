"""Offline tests of the neighbor study: python3 -m unittest tests/neighbor_prices_test.py. Needs numpy."""

import importlib.util
import unittest
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location("neighbors", Path(__file__).parents[1] / "scripts" / "neighbor-prices.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def observations(habit=0.3, noise=0.3, pairs=400, medicines=10, per_purchase=1, seed=1):
    """Made-up pairs. Each has its own habit, and medicines bought in the same purchase share their noise."""
    rng = np.random.default_rng(seed)
    found = []
    for p in range(pairs):
        state = 11 + p % 4
        a, b = "%d%05d" % (state, 2 * p), "%d%05d" % (state, 2 * p + 1)
        own = habit * rng.standard_normal()
        shared = noise * rng.standard_normal(medicines)
        for k in range(medicines):
            purchase = k // per_purchase
            same = int(rng.random() < 0.4)
            found.append({
                "pair": (a, b), "a": a, "b": b, "medicine": k,
                "log_gap": own + shared[purchase],
                "log_quantity": rng.standard_normal(), "log_population": rng.standard_normal(),
                **{name: int(rng.integers(-1, 2)) for name in ("direct", "auction", "register", "bps")},
                "days": int(rng.integers(-90, 91)), "same_seller": same,
                "buy_a": ("A", p, purchase), "buy_b": ("B", p, purchase),
                "seller_a": "s%d" % rng.integers(9), "seller_b": "s%d" % rng.integers(9),
                "far_same_state": rng.standard_normal(), "far_other_state": rng.standard_normal(),
            })
    return found


def share(found):
    t = m.table(found)
    return m.habit(t, m.draws(t), t["log_gap"])


def swapped(o):
    """The same observation with city A and city B in each other's place. The distant prices stay."""
    turned = {name: -o[name] for name in ["log_gap", *m.FACTS]}
    return {**o, **turned, "a": o["b"], "b": o["a"], "buy_a": o["buy_b"], "buy_b": o["buy_a"],
            "seller_a": o["seller_b"], "seller_b": o["seller_a"]}


def purchase(number, day, amount, price, source="C"):
    return {"id": number, "day": day, "amount": amount, "price": price, "source": source, "purchase": number, "supplier": "1"}


class Habit(unittest.TestCase):
    def test_a_planted_habit_is_recovered(self):
        found = share(observations(habit=0.3, noise=0.3))
        self.assertEqual(found["pairs"], 400)
        self.assertAlmostEqual(found["value"], 0.5, delta=0.06)
        self.assertLess(found["range"][0], found["value"])
        self.assertGreater(found["range"][1], found["value"])

    def test_no_habit_gives_about_zero(self):
        self.assertAlmostEqual(share(observations(habit=0, noise=0.4))["value"], 0, delta=0.04)

    def test_a_shared_purchase_is_not_a_habit(self):
        found = observations(habit=0, noise=0.4, per_purchase=5)
        self.assertAlmostEqual(share(found)["value"], 0, delta=0.06)
        apart = [{**o, "buy_a": (i, "a"), "buy_b": (i, "b")} for i, o in enumerate(found)]
        self.assertGreater(share(apart)["value"], 0.3)  # what counting them would have shown

    def test_a_shared_purchase_on_one_side_is_enough_to_leave_a_couple_out(self):
        found = [{**o, "buy_b": ("one",)} for o in observations(pairs=20)]
        self.assertEqual(share(found)["pairs"], 0)


class Pairing(unittest.TestCase):
    def test_the_price_plays_no_part(self):
        first = [purchase("1", 10, 100, 1), purchase("2", 30, 500, 2), purchase("3", 30, 90, 3)]
        second = [purchase("4", 31, 100, 4), purchase("5", 29, 1000, 5)]
        chosen = m.closest(first, second)
        self.assertEqual([r["id"] for r in chosen], ["3", "4"])  # one day apart, closest in quantity
        for prices in ([9, 8, 7, 6, 5], [1, 1000, 0.01, 50, 2]):
            rows = [{**r, "price": p} for r, p in zip(first + second, prices)]
            self.assertEqual([r["id"] for r in m.closest(rows[:3], rows[3:])], ["3", "4"])
        self.assertEqual([r["id"] for r in m.closest(second, first)], ["4", "3"])

    def test_no_more_than_ninety_days(self):
        self.assertIsNotNone(m.closest([purchase("1", 0, 1, 1)], [purchase("2", 90, 1, 1)]))
        self.assertIsNone(m.closest([purchase("1", 0, 1, 1)], [purchase("2", 91, 1, 1)]))


class DistantCity(unittest.TestCase):
    """A and B are neighbors. Each other city but two breaks one rule and matches B's quantity exactly."""

    CITIES = {  # code: longitude on the equator (one degree is about 111 km), day, amount, price
        "1100001": (0.0, 1000, 100, 10),  # A
        "1100002": (0.5, 1010, 100, 11),  # B
        "1100003": (1.0, 1000, 100, 12),  # same state, 111 km from A
        "1100004": (3.0, 1000, 100, 13),  # same state, far, but a neighbor of A
        "1100005": (4.0, 1091, 100, 14),  # same state, far, 91 days after A and 81 after B
        "1100006": (2.0, 910, 300, 15),  # same state, 222 km, 90 days before A: the right one
        "1200007": (1.0, 1000, 100, 16),  # other state, 111 km
        "1200008": (5.0, 1000, 200, 17),  # other state, far: the right one
    }

    def observation(self):
        rows = [{**purchase(code, day, amount, price), "code": code, "thing": (1, "COMPRIMIDO"), "buyer": code,
                 "direct": False, "auction": True, "register": True}
                for code, (_, day, amount, price) in self.CITIES.items()]
        place = {"centers": {code: (v[0], 0.0) for code, v in self.CITIES.items()},
                 "population": dict.fromkeys(self.CITIES, 1000)}
        neighbors = {("1100001", "1100002"), ("1100001", "1100004")}
        return next(o for o in m.observe(rows, place, neighbors) if o["pair"] == ("1100001", "1100002"))

    def test_only_an_eligible_city_of_the_same_state_is_taken(self):
        self.assertAlmostEqual(self.observation()["far_same_state"], np.log(10 / 15))

    def test_only_an_eligible_city_of_another_state_is_taken(self):
        self.assertAlmostEqual(self.observation()["far_other_state"], np.log(10 / 17))


class Swapping(unittest.TestCase):
    def test_swapping_the_cities_changes_no_result(self):
        found = observations(pairs=60)
        first = m.rounded(m.analyse(m.table(found)))
        turned = m.rounded(m.analyse(m.table([swapped(o) if o["pair"][0][-1] in "048" else o for o in found])))
        self.assertEqual(first, turned)


class Borders(unittest.TestCase):
    def test_a_shared_line_makes_neighbors_and_a_shared_corner_does_not(self):
        def shape(code, *arcs):
            return {"type": "Polygon", "arcs": [list(arcs)], "properties": {"codarea": code}}

        topology = {
            "transform": {"scale": [1, 1], "translate": [0, 0]},
            "arcs": [  # the first point, then steps
                [[1, 0], [0, 1]],
                [[1, 1], [-1, 0], [0, -1], [1, 0]],
                [[1, 0], [1, 0], [0, 1], [-1, 0]],
                [[2, 1], [1, 0], [0, 1], [-1, 0], [0, -1]],
            ],
            "objects": {"map": {"geometries": [shape("1", 0, 1), shape("2", -1, 2), shape("3", 3)]}},
        }
        centers, borders = m.read_mesh(topology)
        self.assertEqual(borders, {("1", "2")})
        for code, center in (("1", (0.5, 0.5)), ("2", (1.5, 0.5)), ("3", (2.5, 1.5))):
            np.testing.assert_allclose(centers[code], center)


if __name__ == "__main__":
    unittest.main()
