# Transaction memo triage experiment

This separate, optional example trains a tiny text classifier to help a human review incoming bank credits. It uses invented data only. It cannot approve, decline, price, score or change an application. It has no network requests or external Python dependencies. The Valo app shows the saved results on its memo triage page. It never runs the classifier, and nothing on that page reaches a case.

Run from this directory with Python 3.10 or later.

    python3 triage.py > repeat.json

Compare the resulting data with results.json. Inputs train.csv and heldout.csv are included for inspection. Every row and target label was written for this demonstration. The holdout is separate from training and contains no identical tokenised training memo. Both datasets share a synthetic design. Neither provides independent lending validation.

## How to interpret the output

The classifier reads lowercase word tokens from the memo. It discards digits and ignores unseen terms. A multinomial naïve Bayes model uses equal class priors and add-one smoothing. It learns from 40 invented memos, ten per class. If the best log score exceeds the next by less than ln(2), the routine abstains. This is a demonstration threshold, not a calibrated confidence measure. The output includes known words and the top two labels. Every suggestion requires inspection against primary records.

An independent set of rules flags a missing or repeated reference, or a credit strictly above five times the median of the preceding five to ten amounts. These flags request review. A large receipt can be a genuine sale. A duplicate reference alone does not establish a duplicate payment. Five separate probes test the rule boundaries and missing or repeated references. The text model never receives the actual label, reference, amount or previous credit history.

| Actual class | Suggested sale | Internal | Financing | Reversal | Abstained |
|---|---:|---:|---:|---:|---:|
| Sale | 3 | 0 | 0 | 0 | 3 |
| Internal | 0 | 5 | 0 | 0 | 1 |
| Financing | 0 | 0 | 5 | 0 | 1 |
| Reversal | 1 | 0 | 0 | 3 | 2 |

Of the 24 held-out memos, 16 suggestions matched, one was wrong and seven prompted abstention. The method made a suggestion on 17 of 24 examples. Three of four suggested sales were genuine in this small example. Only three of six genuine sales were suggested as sales.

R05, a ₦56,000 settlement correction, was misclassified as a sale. The familiar words “merchant settlement” outweighed a correction term missing from the training vocabulary. Automatically counting it as sales would inflate revenue. In contrast, S06 was a genuine ₦510,000 sale flagged for size. Review against the settlement batch, invoice, payer and original reversal reference is necessary. A person should record the reason for corrections and preserve source records under the applicable data policy.

Before operational use, obtain authorised purpose-specific data, define a reviewed labelling process, separate evaluation by merchant and time, test across sectors and providers, and measure incorrect sales inclusion by value as well as count. Compare with simpler reconciliation rules. Check language bias, drift, correction workflows, access controls and impact on different customer groups. Do not infer probability of default, fraud or affordability from these results.

## Second test: classifier against simple rules

The first holdout has 24 memos and uses words close to the training set. A second invented holdout, holdout2.csv, asks a harder question. Does the classifier do better than a short list of keywords?

Run it from this directory. It uses the standard library and always gives the same output.

    python3 evaluate.py > repeat.json

Compare repeat.json with evaluation.json. The app shows evaluation.json. It never runs the classifier.

### Protocol

These steps were written into evaluate.py before holdout2.csv existed.

1. The classifier was frozen. triage.py and train.csv did not change, including the ln(2) abstention margin.
2. The keyword rules were frozen. Every keyword was picked by hand from train.csv, so both methods learn from the same 40 memos. The rules check reversal, then financing, then internal, then sale. The first class with a matching word wins. A memo with no keyword is left for a person.
3. The holdout was written next. It has 60 memos, 15 for each class, in the columns heldout.csv uses. References are neutral, so they do not hint at the answer. The memos copy the style of Nigerian bank narrations, with abbreviations, misspellings, some Pidgin and deliberate traps. They contain no real names, banks or accounts. One memo was reworded before scoring because it resembled a real brand.
4. Each method was scored once. Neither the classifier, the rules nor the memos changed afterwards. evaluation.json stores a SHA-256 digest of each input, and triage.test.mjs fails if one changes.

The files were added together, so this order rests on the author's word.

### Results

| Measure | Classifier that may abstain | Keyword rules | Count every credit as sales |
|---|---:|---:|---:|
| Correct | 11 | 14 | 15 |
| Incorrect | 12 | 11 | 45 |
| Abstained | 37 | 35 | 0 |
| Suggested or counted as sales | 12 | 11 | 60 |
| False sales | 9 | 8 | 45 |
| False sales, value | ₦1,262,100 | ₦1,088,100 | ₦8,586,900 |
| Genuine sales missed, value | ₦2,242,650 | ₦2,268,650 | ₦0 |
| Decisions left for a person | 49 | 46 | 0 |

A false sale is other money suggested or counted as a sale. A missed sale is a genuine sale the method did not suggest, whether it abstained or chose another class. Decisions left for a person are the suggested sales plus the abstentions. Counting every credit asks for no decisions, which is its weakness.

The simple rules did slightly better. They had more correct labels, one fewer false sale and ₦174,000 less money wrongly suggested as sales. The classifier missed ₦26,000 less in genuine sales. With 15 memos in each class, these gaps are too small to rank the two methods. The clearer result is that both failed. Most of the sales they suggested were wrong, and seven memos fooled both of them. The classifier was wrong once in the first test and 12 times here, so the first test was too kind.

The same rules were later run on the first 24 memos. They got 16 right, 4 wrong and left 4, with two false sales worth ₦100,000. The classifier had one, worth ₦56,000. Across both tests each method made 10 false sales: ₦1,318,100 for the classifier and ₦1,188,100 for the rules.

On this evidence there is no reason to add the classifier. Keep plain rules and human review. A reviewer who checks only suggested sales and abstentions would also miss sales given another label: one for the classifier, two for the rules.

### Limits

One author wrote the rules, the memos and the labels, and no second person checked the labels. The author knew the training words when writing the memos. The traps were chosen on purpose, so the error rates say nothing about how often such memos occur. The amounts are invented, and one large row can move the naira totals.

No person took part, so no reviewer time saving has been measured. A field study needs separate permission, consented data, two independent labellers and a comparison of reviewers with and without suggestions.
