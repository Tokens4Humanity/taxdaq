# Why do neighboring cities pay different prices for the same medicine?

Checked on 1 January 2027. [The plan, written before any gap was computed](../docs/experiments/neighbor-prices/plan.md) · [All figures](../data/neighbor-prices.json) · [The code](../scripts/neighbor-prices.py)

## The answer

We do not know most of the reason. When two bordering cities bought the same medicine within 90 days, the typical gap was **16.6%** (95% range 12.8% to 20.3%). The typical gap is the median: how much more the dearer city pays.

- **Closeness.** We saw no sign that neighbors pay more alike prices than distant cities in the same state. An effect of about 10% would probably have been missed.
- **Seller.** Gaps were smaller when both cities bought from the same company: 3.4 times by the plan's measure, 2.2 times when the same pairs of cities are compared.
- **Facts of the purchase.** Quantity, method, date, source and population explained little.
- **Habit.** We cannot tell whether some cities keep paying more, or whether each purchase decides it.

A higher price is a question, not proof of waste or wrongdoing.

## What we compared

We used city purchases from Compras.gov.br and the Banco de Preços em Saúde (BPS), January 2025 to December 2026. Neighbors share a border line on IBGE's municipal map. For each pair and medicine we took the two purchases closest in date.

| Count                                               |  Number |
| --------------------------------------------------- | ------: |
| City purchases read                                 | 148,270 |
| Left out, city name not matched                     |   1,408 |
| Comparisons (one pair and one medicine)             |  10,042 |
| Pairs of neighboring cities                         |     293 |
| Cities                                              |     288 |
| Medicines (catalog code and unit)                   |     970 |
| States                                              |      19 |
| Comparisons with the same seller                    |   1,316 |
| Price ratio ≥ 3 using full precision                |     451 |
| Price ratio ≥ 3 using published rounded log gaps    |     449 |

The sensitivity check used full precision and kept 9,591 of 10,042 comparisons. Rounding the log gaps to five decimals before counting puts two more comparisons below the cutoff. The descriptive counts below use the rounded data.

Only cities in these two systems are here. They are not a sample of Brazil.

## The four tests

Ranges are 95% ranges from 1,000 redraws of cities.

### 1. Does being close matter?

We replaced one neighbor with a distant city, at least 150 km away. The plan's rule: closeness matters if the neighbor gap is at most 0.9 of the distant gap, and the whole range is below 1.

| Distant city in | Comparisons |           Neighbor gap |            Distant gap |      Neighbor ÷ distant |
| --------------- | ----------: | ---------------------: | ---------------------: | ----------------------: |
| **Same state**  |       8,095 | 14.6% (11.6% to 18.5%) | 14.3% (11.8% to 17.5%) | **1.02** (0.88 to 1.21) |
| Another state   |      10,011 | 16.6% (12.8% to 20.3%) | 22.5% (20.0% to 25.0%) |     0.74 (0.59 to 0.90) |

**Verdict: the rule is not met.** The plan decides on the same state. This does not show that distance is irrelevant. By a rough calculation added after the results, the test had a 26% chance of meeting its rule if the true ratio were 0.9, and 80% if it were 0.8. An effect of about 10% would probably have been missed.

The other-state result is secondary and also mixes in other differences between states. It depends heavily on one state, the one with the most comparisons. Without it, the ratio is 0.90 (0.74 to 1.18). This was also added after the results.

### 2. Does the seller matter?

“Same seller” requires two matching, nonempty supplier IDs. The “different sellers” group also includes any comparisons with missing IDs. The published rows do not distinguish those cases.

The rule: the seller matters if the gap with different sellers is at least 1.25 times as large, and the range stays above 1.

| Measure                                  |     Result (95% range) |
| ---------------------------------------- | ---------------------: |
| Typical gap, same seller (1,316)         |    5.6% (3.9% to 9.0%) |
| Typical gap, different sellers (8,726)   | 18.7% (15.4% to 22.9%) |
| Overall: different gap ÷ same gap        |    3.36 (2.20 to 4.84) |
| Inside the same medicine (402 medicines) |    1.18 (1.11 to 1.26) |
| Same seller charged both the same price  |  12.3% (7.6% to 18.4%) |
| Different sellers charged the same price |    4.3% (2.9% to 6.1%) |

The last row was added after the results, as a baseline for the one above it.

**Verdict: met on the overall figure.** The two groups hold different medicines and different pairs of cities. After seeing the results, we gave the different-seller comparisons the same mix as the same-seller ones and repeated the plan's ratio:

| Added after the results     | Different gap ÷ same gap (95% range) |
| --------------------------- | -----------------------------------: |
| Same mix of medicines       |                  3.34 (2.14 to 4.85) |
| Same mix of pairs of cities |                  2.21 (1.64 to 3.10) |

The mix of medicines changes little. Comparing like pairs of cities makes the figure much smaller, though still above 1.25.

The plan also asked for a view inside the same medicine but did not say how to apply the 1.25 bar there. The **1.18** above is not on the same scale as 3.36: it divides price ratios, not percentage gaps, and averages log gaps, not medians. As an illustration, if the dearer price is 1.10 times the cheaper one with one seller, it would be about 1.30 times with two.

This is an association: it does not show that changing seller would change a price.

### 3. Do the facts of the purchase explain the gap?

A simple model predicted the gap in states it had not seen. The rule: the facts matter if they explain at least 10% of the squared gaps.

| Facts used                    | Share explained (95% range) |
| ----------------------------- | --------------------------: |
| **All together**              |   **5.3%** (−14.5% to 9.4%) |
| Quantity alone                |        6.2% (0.3% to 10.9%) |
| Purchase method alone         |        0.4% (−6.5% to 3.3%) |
| Days apart alone              |       −0.2% (−4.0% to 1.3%) |
| Source (BPS or Compras) alone |       −0.3% (−5.4% to 0.9%) |
| Population alone              |        0.7% (−6.8% to 3.3%) |

**Verdict: below the bar.** A value below zero means the model did worse than predicting no gap at all.

### 4. Habit, or one purchase at a time?

If a city pays more because of how it is run, the gap should repeat on other medicines bought in other purchases. We could test this on 136 pairs with at least five medicines. The rule: 25% or more is a large habit; under 10%, gaps are mostly decided purchase by purchase; in between, some of each.

| Measure                                   | Share that repeats (95% range) |
| ----------------------------------------- | -----------------------------: |
| **Main**                                  |     **11.1%** (−2.9% to 25.5%) |
| After removing the facts of test 3        |          8.4% (−4.5% to 22.8%) |
| Also different sellers (extra, 134 pairs) |          7.8% (−7.8% to 23.0%) |
| Placebo, signs flipped at random          |           2.1% (−3.6% to 9.5%) |

**Verdict: undecided.** The main value is barely over 10%. Its range crosses zero and reaches all three verdicts.

The plan's wording can also mean averaging each pair's own share. Computed after the results, that gives 8.4% (−1.1% to 16.2%), which falls under 10%. The main figure also leans on a few pairs: without the one, three or five pairs that add most to it, it is 9.0%, 5.5% and 2.6%.

## Checks

Each test was repeated seven ways. Ratios are as above.

| Check                         | Comparisons |          Typical gap | 1. Neighbor ÷ distant, same state |   2. Seller, overall |    2. Same medicine |                3. Facts |                 4. Habit |
| ----------------------------- | ----------: | -------------------: | --------------------------------: | -------------------: | ------------------: | ----------------------: | -----------------------: |
| Main                          |      10,042 | 16.6% (12.8 to 20.3) |               1.02 (0.88 to 1.21) |  3.36 (2.20 to 4.84) | 1.18 (1.11 to 1.26) |     5.3% (−14.5 to 9.4) |     11.1% (−2.9 to 25.5) |
| Gaps under three times only   |       9,591 | 15.4% (12.4 to 18.9) |               1.03 (0.89 to 1.22) |  3.22 (2.22 to 4.58) | 1.13 (1.09 to 1.17) |     6.8% (−7.5 to 10.9) |      15.8% (2.5 to 30.4) |
| BPS only                      |       2,435 | 23.6% (17.2 to 37.9) |               1.00 (0.67 to 1.45) | 3.09 (1.56 to 12.25) | 1.29 (1.06 to 1.54) | −10.8% (−126.6 to 12.6) |    18.1% (−22.9 to 46.8) |
| Tablets and capsules          |       4,843 | 18.2% (14.3 to 25.0) |               1.08 (0.87 to 1.30) |  3.88 (2.65 to 7.06) | 1.23 (1.15 to 1.35) |    5.3% (−17.5 to 12.3) |     14.9% (−2.0 to 42.9) |
| At most 30 days apart         |       3,971 | 17.0% (13.1 to 21.8) |               0.92 (0.73 to 1.29) |  3.81 (2.45 to 6.67) | 1.21 (1.11 to 1.32) |     4.3% (−19.5 to 9.3) | **6.2%** (−11.2 to 20.4) |
| No court orders               |       9,973 | 16.6% (13.0 to 20.0) |               1.02 (0.88 to 1.23) |  3.40 (2.29 to 4.93) | 1.18 (1.12 to 1.26) |     5.1% (−11.9 to 9.3) |      10.9% (0.2 to 23.5) |
| One vote per pair (tests 1–3) |      10,042 | 18.4% (15.2 to 23.1) |               1.04 (0.81 to 1.34) |  3.40 (1.66 to 6.35) | 1.19 (1.12 to 1.28) |    8.8% (−11.1 to 15.2) |     11.1% (−2.9 to 25.5) |
| Same IBGE immediate region    |      17,824 | 16.6% (13.3 to 21.5) |               1.05 (0.93 to 1.20) |  3.13 (1.87 to 4.37) | 1.19 (1.13 to 1.28) |     6.8% (−6.5 to 11.1) |      14.1% (2.0 to 27.8) |

Where they disagree:

- **Habit.** With purchases at most 30 days apart, the point value falls under 10%, a different verdict. Three checks have ranges fully above zero.
- **Facts.** All point values stay under 10%, but several ranges reach above it. BPS alone is very unstable. There, habit after removing the facts is 39.5% (8.8% to 67.6%), far above the main 8.4%.

Tests 1 and 2 reach the same verdict on their main figures in every check.

## What this means

- **For a buyer.** A neighbor's price is a lead, not a target. Check unit, pack size and quantity first. A neighbor may be no better a guide than another city in your state.
- **For a citizen.** Ask how the price was researched.
- **For an auditor.** Check for recording errors before anything else. One large gap says little about how a city buys.

## Choices made where the plan was open

- The distant city must be far from city A, not a neighbor of A, and have bought within 90 days of A. This holds for the other-state version too, including the 150 km.
- Habit is the average over pairs of the product of two gaps, divided by the average over pairs of the squared gap.
- We used IBGE's map at maximum quality.
- The three-times limit also applies to the distant gaps.

Smaller choices are in the comments of [the script](../scripts/neighbor-prices.py).

## Limits

- Gaps of three times or more are 4.5% of comparisons but 57% of all squared gaps. Tests 3 and 4 are built on squared gaps or their products, so they rest largely on these.
- Some of the largest gaps look like decimal or pack-size errors. Gaps of three times or more were more common with BPS alone (184 of 2,435) than overall (449 of 10,042). No rule was changed. Prices over ten times from the national median were already left out, as planned.
- A wrong unit tends not to repeat, so it can lower the habit share.
- The data file has no names of cities or companies. Still, its population differences let someone recognize most city pairs from public data.
- Test 3 and the different-sellers row of test 4 cannot be recomputed exactly from the file. It has one state per pair, although 2 pairs cross a state line, and no seller ids.

## Sources

- [Compras.gov.br open data](https://dadosabertos.compras.gov.br/swagger-ui/index.html) and [BPS, Ministry of Health](https://dadosabertos.saude.gov.br/dataset/bps). See [reuse terms](medicine-reference.md#sources-and-terms).
- IBGE [municipal map](https://servicodados.ibge.gov.br/api/docs/malhas?versao=3), [list of municipalities](https://servicodados.ibge.gov.br/api/docs/localidades) and [2022 Census population](https://sidra.ibge.gov.br/tabela/4714).

## Repeat it

The analysis was recomputed from the raw records by a second, separately written implementation. It had one difference: where one tie was broken by record number, it sorted the number as text instead of by length.

With Python 3.11 or later and numpy:

```sh
python3 scripts/neighbor-prices.py
```

This rebuilds [the data file](../data/neighbor-prices.json). Downloads stay in `work/`. The sources can change, so a fresh download may give different figures.
