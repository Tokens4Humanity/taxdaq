# Partial spending breakdown

Where the IMF has no table of spending by function or by type, or only one too old
to show (more than six years before the year on the clock), TAXDAQ now shows
health, education, military and net debt interest, and leaves the rest as "Not
broken down". Retrieved on 1 January 2027.

Before this, 99 countries and territories in the feed showed "Category breakdown
unavailable" in 2027, India, Pakistan, Nigeria and Bangladesh among them. Now 92
of them have a partial breakdown. Three of those, Russia, Honduras and the
Republic of the Congo, have an IMF table from 2020.

Of the 189 clocks in 2027, 92 use an IMF table, 4 a national report, 86 show a
partial breakdown and 4 none. Cuba, the Cook Islands and Niue have no 2027
spending estimate.

## How it is computed

- Health, education and military: the World Bank series below, in percent of GDP,
  divided by IMF WEO general government expenditure (`GGX_NGDP`, percent of GDP)
  for the same country and year. The latest year with both figures in the last
  seven calendar years (the current year and six before it) is used.
- The share is then held fixed and applied to each year's spending estimate.
- Net debt interest, percent of GDP: WEO primary balance (`GGXONLB_NGDP`) minus
  overall balance (`GGXCNL_NGDP`) for the year shown, only when positive.
- Not broken down: total spending minus the rows above.

Rules fixed before looking at the results: a share must be above 0% and below
50%; at least two of the three functions are needed; and if the shares plus
interest exceed 85% of spending, the country gets no partial breakdown.

A country with an IMF table recent enough to show never gets these rows. For a
partial country, the year before is also computed as partial, so the change never
compares these rows with an older table. Brazil, the United
States, Canada, Mexico, Cuba, the Cook Islands and Niue keep their own sources.
If a World Bank request fails, the share already published is kept.

## Coverage

Counts are countries and territories in the spending feed. Population is the
latest World Bank figure.

| Breakdown                 | Count | Population, millions |
| ------------------------- | ----: | -------------------: |
| IMF table by function     |    72 |                3,512 |
| IMF table by expense type |    24 |                  731 |
| Partial (new)             |    92 |                3,836 |
| None                      |     7 |                   46 |
| All                       |   195 |                8,124 |

Among the 92, health is available for all, education for 79, military for 69 and
net debt interest for 85. Tables too old to show in 2027 are not counted as
tables.

## Check against official tables

For countries that do have an IMF table by function, we computed the share the
same way (the table's year, or the year before) and subtracted the official one.
Values are percentage points of total spending.

| Function  | Countries | Median | Median absolute | 90th percentile absolute | Largest |
| --------- | --------: | -----: | --------------: | -----------------------: | ------: |
| Health    |        58 |  −0.26 |            1.77 |                     5.93 |   13.96 |
| Education |        60 |   0.05 |            1.40 |                     4.02 |   10.11 |
| Military  |        63 |   0.49 |            0.79 |                     2.60 |    8.92 |

The typical gap is small, but for some countries it is large. Most countries in
this comparison are richer than the ones filled in, so the gaps there could be
wider than these.

Net interest from WEO was also compared with gross interest expense (`G24`) in
the IMF statement of operations, for 64 countries with positive net interest. Net
minus gross, in points of GDP: median −0.22, median absolute 0.27, 90th
percentile absolute 1.02, largest 2.61. The two measure different things: net
interest subtracts interest the government receives.

Run `node scripts/spending-partial-check.js` to repeat this. It reads the bundled
snapshot, downloads the current series and writes
[data/spending-partial-check.json](../data/spending-partial-check.json).

## Countries still without a breakdown

Fewer than two of the three functions are available for the same years as a WEO
total:

- Aruba and Puerto Rico: education only.
- Djibouti, Liechtenstein, Micronesia and Yemen: health only.
- Taiwan: none of the three in the World Bank series.

Aruba, Djibouti, Liechtenstein and Micronesia have a clock.

## Limits

- Definitions differ from the IMF functions. SIPRI military spending includes
  military pensions. The WHO government health figure includes social health
  insurance. UNESCO government education spending may include donor funds that
  pass through the government.
- The rows can overlap, for example military health care.
- Years differ between rows, and the shares are held fixed afterwards.
- A few shares are high, such as education at 34% in Mauritania or military
  spending at 27% in Qatar (2022). They pass the rules and are shown as published.
- Where interest is large, as in Egypt (47% of spending), net interest is the
  largest row and depends on the IMF forecast for that year.

## Sources and licenses

| Row                | Series                                                                      | Producer                        |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------- |
| Health             | [SH.XPD.GHED.GD.ZS](https://data.worldbank.org/indicator/SH.XPD.GHED.GD.ZS) | World Health Organization       |
| Education          | [SE.XPD.TOTL.GD.ZS](https://data.worldbank.org/indicator/SE.XPD.TOTL.GD.ZS) | UNESCO Institute for Statistics |
| Military           | [MS.MIL.XPND.GD.ZS](https://data.worldbank.org/indicator/MS.MIL.XPND.GD.ZS) | SIPRI                           |
| Total and interest | [World Economic Outlook](https://data.imf.org/en/Datasets/WEO)              | IMF                             |

The three World Bank series come from its
[API v2](https://api.worldbank.org/v2/). The WHO and UNESCO data are available
through the World Bank under CC BY 4.0. SIPRI data are under
[SIPRI's own terms](https://www.sipri.org/about/terms-and-conditions); TAXDAQ
stores only the latest derived share per country.

Information from the Stockholm International Peace Research Institute (SIPRI)
[Military Expenditure Database](https://doi.org/10.55163/CQGC9685).
Commercial reuse requires SIPRI authorization.
