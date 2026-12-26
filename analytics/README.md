# Transaction memo triage experiment

This separate, optional example trains a tiny text classifier to help a human review incoming bank credits. It uses invented data only. It cannot approve, decline, price, score or change an application. It has no network requests, external Python dependencies or connection to the Valo app.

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
