# Plan: why do neighboring cities pay different prices for the same medicine?

Written on 1 January 2027, before any price gap between neighbors was computed. We first counted how many pairs exist, using places, dates and sellers only. With part of the download done, 210 pairs of neighboring cities had bought at least one medicine in common within 90 days.

## Question

Two cities share a border and buy the same medicine in the same months. Why does one pay more? The [medicine price study](../../../research/medicine-reference.md) explained about a fifth of the differences across Brazil with quantity, method, region and month. It did not test the seller, the distance between buyers or whether the same city keeps paying more.

## Data

- **Purchases.** City governments in the Compras.gov.br and Banco de Preços em Saúde (BPS) records of the medicine study, January 2025 to December 2026. Same cleaning code, same catalog code and same unit. Prices more than ten times away from the national median of the medicine are left out as likely unit errors.
- **Neighbors.** Two cities are neighbors when they share a border line in IBGE's municipal map. Names are matched to IBGE codes by state and exact name without accents. Unmatched names are counted and left out.
- **Population.** IBGE 2022 Census.

## One observation

One pair of neighbors and one medicine. We take the two purchases closest in date, at most 90 days apart. Ties go to the closest quantity, then to the record number. The price plays no part in the choice. City A is the one with the lower IBGE code.

The gap is the log of price A over price B. Its size is shown as how much more the dearer city pays.

## Tests and what would decide them

1. **Does being close matter?** For each observation we keep the purchase of city A and replace city B with a distant city: same state, not a neighbor, centers at least 150 km apart, same medicine, within 90 days of A, closest in quantity to B. A second version takes a city in another state. Being close matters if the typical gap between neighbors is at most 0.9 of the gap to distant cities in the same state and the 95% range stays below 1.
2. **Does the seller matter?** Typical gap when both cities bought from the same company against different companies, over all and inside the same medicine. It matters if the gap with different sellers is at least 1.25 times as large and the 95% range stays above 1. We also report how often the same seller charged both cities the same price.
3. **Do the facts of the purchase explain the gap?** A linear model of the signed gap on the differences in log quantity, purchase method (direct, auction, price registration), date, source and log population. No intercept, because the order of the cities is arbitrary. We score it on states it has not seen. The facts matter if they explain at least 10% of the squared gaps.
4. **Habit or one purchase at a time?** If a city pays more because of how it is run, it should pay more on other medicines bought in other purchases too. For each pair with five or more medicines, we average the product of the gaps of two different medicines that come from different purchases on both sides, and divide by the average squared gap. Each pair of cities counts the same. This is the share of the gap that repeats. At 25% or more, habit is large. Under 10%, the gaps are mostly decided purchase by purchase. In between, some of each. The same figure after removing the effects of test 3 is reported next to it.

**Placebo for test 4.** Flip the sign of each medicine at random inside each pair. The share should be close to zero.

**Uncertainty.** 95% ranges from 1,000 redraws of cities. A pair gets the product of the number of times each of its cities is drawn.

## Checks that could change the answer

Repeat the four tests with: gaps under three times only, BPS only, tablets and capsules only, purchases at most 30 days apart, no court orders, one vote per pair of cities in tests 1 to 3, and neighbors defined as cities in the same IBGE immediate region. We report every one, including those that disagree.

## What this cannot show

- These are associations. Cities are not assigned a seller or a method at random.
- Only cities that use Compras.gov.br or report to BPS are here. They are not a sample of Brazil.
- A wrong unit or catalog code looks like a large gap that does not repeat, so it lowers the share in test 4.
- A higher price is a question. It is not proof of waste or wrongdoing. The files name no city and no company.
