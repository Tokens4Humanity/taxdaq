# What should this medicine cost?

Checked on 30 December 2026. [The page](https://taxdaq.org/medicine-prices) · [The plan, written first](../docs/experiments/medicine-reference/plan.md) · [All test figures](../data/medicine-reference.json)

## The answer

Public records can give a fair price range for 2,681 medicines in Brazil. On 54,835 purchases the range had not seen, its middle price was typically 16% away from the price paid. The buyers' own estimates were typically 43% away, against 15% for ours on the same items.

**Who can use it.** A buyer in a small town with one afternoon. A citizen reading a contract. An auditor choosing where to look.

**What they would do differently.** The buyer pastes a range with its evidence into the purchase file, and does not put the estimate right at the middle price, because items priced that low often find no seller. The citizen asks for the price research instead of guessing. The auditor starts with the prices furthest above the range and checks the unit first.

This is not legal or procurement advice. A high price is a question, not proof. We name no buyer and no company.

## How the range is made

- **Records.** 274,063 medicine awards on Compras.gov.br and 61,441 reports in the Banco de Preços em Saúde (BPS), from January 2025 to December 2026. We dropped 25,138 rows with a missing or contradictory unit, 966 with no unit price and 1 bought abroad. We joined 5,018 lots of the same win and removed 7,017 repeats across the two sources. 297,364 purchases remain.
- **Same thing.** Same catalog code (CATMAT), unit and content. A tablet is never compared with a box.
- **Range.** Lower quarter, middle and upper quarter of the last 12 months. Each buyer weighs the same. A medicine needs 5 buyers. Under 10, the page says the evidence is thin.
- **Fair comparison.** Each medicine has its own slope for quantity, pulled toward the slope of all medicines. Each region has one step. We chose this on January to June 2026.
- **Ceiling.** The CMED list of December 2026. We match on substance, strength, release, form and content, and found a ceiling for 1,365 medicines. The page shows the lowest and highest ceiling among the products that fit. Each product has its own.

## Why do prices differ?

For a typical medicine, the upper quarter of prices starts 34% above the lower quarter. After adjusting, 31%.

| Fact about the purchase                 | Share of the differences it explains (95% range) |
| --------------------------------------- | -----------------------------------------------: |
| Quantity                                |                                 17% (14% to 19%) |
| Purchase method (registration, auction) |                                    6% (4% to 7%) |
| Level of government                     |                                    3% (1% to 4%) |
| Region                                  |                                    2% (1% to 4%) |
| Month                                   |                                         about 0% |
| All together                            |                                 21% (19% to 24%) |

Shares are measured on buyers the model had not seen. Ten times the quantity goes with a price 14% lower. Four fifths of the differences stay unexplained. The records do not say the delivery distance, the urgency or how fast the buyer pays.

## Tests

For each month from July to December 2026 we built the range only from the 12 months before it, using only records that were already public. Ranges draw whole buyers again.

| Guess                                   | Purchases |          Typical error |
| --------------------------------------- | --------: | ---------------------: |
| **This range**                          |    54,835 | **15.6%** (14.9–16.4%) |
| Plain median of the same records        |    54,835 |     16.6% (15.6–17.5%) |
| BPS alone                               |    38,436 |     18.0% (16.9–19.1%) |
| This range, same purchases as BPS       |    38,436 |     15.3% (14.6–16.1%) |
| This range, buyers new to that medicine |    36,838 |     16.4% (15.6–17.3%) |
| This range, cities only                 |    23,390 |     15.7% (14.7–17.0%) |
| The price of another medicine (placebo) |    54,835 |                   573% |

- **The gain over a plain median is small but real.** On the same purchases our typical error is 1.0 point lower (0.3 to 1.5), and the average error of the three quarters together is 10% lower. The plain range is a little wider and holds 49% of new prices, against our 46%. Most of the value is in matching the records well and putting two sources together.
- **Is the range honest?** Half of new prices should fall inside. 46.2% did (44.8% to 47.6%), with 26.5% below and 27.2% above. The plan allowed 40% to 60%. But if each buyer counts the same, only 39.0% fall inside, just under that limit. The range is too narrow for those who buy little. The page says so.
- **Against the buyer's own estimate.** On 3,443 sold items, our middle price was closer 68% of the time (58% to 74%).

### A low estimate and no seller

We drew 1,200 purchases at random and followed 4,295 items with an open estimate.

| Estimate ÷ our middle price | Items | No seller (95% range) | Paid ÷ our middle price |
| --------------------------- | ----: | --------------------: | ----------------------: |
| under 0.5                   |    25 |          48% (25–71%) |                    0.34 |
| 0.5 to 0.75                 |   123 |          59% (43–72%) |                    0.63 |
| 0.75 to 1                   |   588 |          40% (34–47%) |                    0.87 |
| 1 to 1.25                   | 1,060 |          28% (23–32%) |                    0.98 |
| 1.25 to 1.5                 |   708 |           12% (8–19%) |                    1.01 |
| 1.5 to 2                    |   720 |           10% (6–15%) |                    1.01 |
| 2 to 3                      |   565 |            9% (5–18%) |                    1.04 |
| 3 to 10                     |   506 |            5% (2–12%) |                    1.07 |

The same holds inside one purchase, where buyer, place and terms are equal. Items under 0.75 went without a seller 27 points more often than items from 0.75 to 1.5 (18 to 35 points, 45 purchases). Items from 0.75 to 1.25 did so 19 points more often than items from 1.25 to 2 (13 to 24 points, 102 purchases). We added this second comparison after seeing the table.

This is not proof of cause. A low estimate also caps the price that can be paid. We drew purchases with at least three medicines sold, so the true share without a seller is higher. Some items fail for other reasons.

## Are the matches right?

- **By hand.** We drew 200 rows and read what the buyer typed. 180 were right, 3 wrong and 17 unclear. The error rate is between 1.5% (0.5% to 4.3%) and 10% (6.6% to 14.9%), if every unclear row is wrong. The plan asked for less than 5%. The low end passes and the high end does not. [The list](../data/medicine-reference-check.csv) has the verdicts. One reader did this, not a pharmacist. Most buyers only repeat the catalog text, so a wrong choice in the catalog can stay hidden.
- **By registration.** In BPS, buyers also type the Anvisa registration. For 19,180 purchases of tablets and capsules, the registered product disagreed on the substance in 0.6%, on the strength in 1.6% and on the form in 1.2%. For other forms the strength differed in 12% and the form or content in 11%. Many of these are two ways to write one thing, such as bottle and ampoule, and we did not sort them all.

## What is it worth?

The tested purchases add up to R$ 8.8 billion awarded. If each price above its range had been the middle price, 5.3% of that value would be freed (2.8% to 8.9%), about R$ 468 million. If those prices came down only to the upper quarter, 2.8% (1.4% to 4.9%). Without the ten largest differences, 4.5%. In cities 8.6%, in states 7.3% and in federal bodies 3.1%.

For tablets and capsules, the freed value would cover 832 million more units of the same medicines, or 7% to 15% more than was awarded.

Part of this is luck, but not all. Among 163 buyers with enough purchases in both quarters, those above the middle in one tended to be above in the other (correlation 0.45, 0.27 to 0.59).

**What this figure cannot say.** Most awards are price registrations. The quantity is a maximum, so this is not cash saved. It leaves out shortages and lots nobody sold. A lower price could also mean more items without a seller. Some higher prices had good reasons. We left out 1,130 purchases more than ten times away from the middle as likely unit errors.

## Changes from the plan

- After the tests, we corrected how the script counts units in CMED boxes. It changed ceilings and the registration check, not the ranges or the tests on later purchases.
- The first hand sample showed units that contradict the name, such as a tablet of an injection, and vials of unknown size. We added a rule and read a new sample. The counts above are for the new one.
- The placebo swaps each medicine with the next one in number of buyers. The plan said "similar rank" without saying of what.
- The purchase sample is drawn by hash, 1,200 of 2,323, because an early draw lost purchase codes that start with zero. We fixed that before looking at any result.
- The plan joined ceilings through the Anvisa registrations in BPS. Those cover few medicines, so we also match by name, strength and form. The registrations teach us which name on the list is which.
- "Buyers equal", "cities only" and the paired comparison with the plain median are extra checks. We added the last one after the first run.

## Prior work

- [Medicamentos Transparentes](https://medicamentos.transparencia.org.br/), by Transparência Brasil, is a free price basket built from the national portal. It lets buyers find, filter and save single purchases. Ours gives one range adjusted for quantity and region, joins BPS and the ceiling, and publishes tests on unseen purchases. The two work well together.
- [Oliveira da Silva and others (2025)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12696822/) compared prices paid by up to 3,815 cities. Cities in the North and Northeast paid more, and those that bought together paid less.
- [The first benchmark here](procurement-prices.md) followed simvastatin 20 mg in seven cities and froze the comparison before each bid closed. We keep that rule and extend it to the whole country. It also suggested BPS as the next source.
- Compras.gov.br has its own price research tool for registered buyers, and the Ministry of Health publishes a BPS price panel.

A brief search found no public tool that tests its medicine price range on later purchases. We may have missed one.

## Limits

- Cities that use other purchasing systems and do not report to BPS are missing.
- Two catalog codes can describe the same medicine. We keep them apart, so some ranges have fewer buyers than they could.
- The ceiling match can miss products or mix versions that share a name, such as coated and plain tablets or liposomal and plain amphotericin B. For 46 medicines the middle price paid is above the highest ceiling we found. That can be a missed product, a unit error or a real problem, and we did not sort them. Check the exact product on the CMED list.
- The links to single purchases open a government site that asks for a human check. We confirmed that the addresses load, not the content behind the check.

## Sources and terms

- [Compras.gov.br open data](https://dadosabertos.compras.gov.br/swagger-ui/index.html): prices paid, catalog and purchase items. No specific license found for the data. We publish only figures derived from it and record numbers.
- [BPS, Ministry of Health](https://dadosabertos.saude.gov.br/dataset/bps): yearly files. The dataset page did not open for us, so we could not check its license.
- [CMED price lists, Anvisa](https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/cmed/precos), published on 24 December 2026.
- [IN SEGES/ME 65/2021](https://www.gov.br/compras/pt-br/acesso-a-informacao/legislacao/instrucoes-normativas/instrucao-normativa-seges-me-no-65-de-7-de-julho-de-2021): price research rules for federal buyers.

## Repeat it

```sh
python3 scripts/medicine-reference.py          # downloads and rebuilds public/medicine-prices.json, about an hour
python3 scripts/medicine-reference-check.py    # every figure on this page, about five minutes plus 1,200 downloads
python3 -m unittest tests/medicine_reference_test.py
npm test
```

Both scripts need Python 3.11 or newer and numpy. To refresh, delete `work/medicines` and run the first one. Government records change, so a new run can differ a little.
