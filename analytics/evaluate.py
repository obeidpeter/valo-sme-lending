"""Compares three ways to read bank memos on a second invented holdout. Offline, standard library only.

Protocol, written before holdout2.csv existed and before anything was scored:
1. The classifier is frozen. triage.py and train.csv stay as they were, including the ln(2) abstention margin.
2. The keyword rules below are frozen. Every keyword was picked by hand from train.csv, so both methods learn from the same 40 memos.
3. The holdout is written next: 60 invented memos, 15 for each class, with neutral references.
4. Each method is scored once. Nothing is tuned afterwards, whichever method looks better.

This program never alters a ledger or issues credit decisions.
"""
from hashlib import sha256
import json
import re
from triage import BASE, CLASSES, load, predict, train, words

# Checked from top to bottom. The first class with a matching word wins, so any sign of money that is not
# a sale outranks a sales word. A memo with no keyword is left for a person.
RULES = (
    ('reversal', ('reversal', 'reversed', 'refund', 'returned', 'chargeback')),
    ('financing', ('loan', 'facility', 'overdraft', 'advance', 'lender', 'drawdown', 'debt', 'finance', 'disbursement')),
    ('internal', ('own', 'director', 'proprietor', 'owner', 'internal', 'sweep', 'float')),
    ('sale', ('pos', 'customer', 'invoice', 'sales', 'sale', 'goods', 'order', 'merchant', 'wholesale')),
)

def by_rules(memo):
    seen = set(words(memo))
    return next((c for c, keys in RULES if seen.intersection(keys)), 'abstain')

def score(rows, suggest):
    """A false sale is money counted as a sale that is not one. A missed sale is a genuine sale the method did not suggest."""
    marked = [(r, suggest(r['memo'])) for r in rows]
    kobo = lambda picked: sum(int(r['kobo']) for r in picked)
    false = [r for r, s in marked if s == 'sale' and r['actual'] != 'sale']
    missed = [r for r, s in marked if s != 'sale' and r['actual'] == 'sale']
    buried = [r for r, s in marked if s not in ('sale', 'abstain') and r['actual'] == 'sale']
    by_class = {c: {
        'correct': sum(r['actual'] == c == s for r, s in marked),
        'incorrect': sum(r['actual'] == c and s not in (c, 'abstain') for r, s in marked),
        'abstained': sum(r['actual'] == c and s == 'abstain' for r, s in marked),
    } for c in CLASSES}
    total = {k: sum(v[k] for v in by_class.values()) for k in ('correct', 'incorrect', 'abstained')}
    return false, {
        **total,
        'suggested_sales': sum(s == 'sale' for _, s in marked),
        'false_sales': len(false), 'false_sale_kobo': kobo(false),
        'missed_sales': len(missed), 'missed_sale_kobo': kobo(missed),
        # Missed sales given another label. A reviewer who only checks suggested sales and abstentions never sees these.
        'mislabelled_sales': len(buried), 'mislabelled_sale_kobo': kobo(buried),
        # A person must decide every suggested sale and every abstention before the total can be used.
        'reviewer_decisions': sum(s in ('sale', 'abstain') for _, s in marked),
        'by_class': by_class,
    }

def evaluate():
    training, first, rows = load('train.csv'), load('heldout.csv'), load('holdout2.csv')
    known = {w for r in training for w in words(r['memo'])}
    assert all(k in known for _, keys in RULES for k in keys)
    assert len(rows) == 60 and all(sum(r['actual'] == c for r in rows) == 15 for c in CLASSES)
    assert len({r['ref'] for r in rows}) == 60 and all(re.fullmatch(r'N\d\d', r['ref']) for r in rows)
    memos = [tuple(words(r['memo'])) for r in rows]
    assert len(set(memos)) == 60 and set(memos).isdisjoint(tuple(words(r['memo'])) for r in training + first)
    model = train(training)
    methods = (
        ('classifier', 'Word classifier that may abstain', lambda memo: predict(model, memo)['suggestion']),
        ('rules', 'Simple keyword rules', by_rules),
        ('everything', 'Count every credit as sales', lambda memo: 'sale'),
    )
    results, wrong = [], {}
    for key, name, suggest in methods:
        false, summary = score(rows, suggest)
        if key == 'everything':
            summary['reviewer_decisions'] = 0  # Nobody is asked. That is the weakness being shown.
        else:
            for r in false:
                wrong.setdefault(r['ref'], {**r, 'kobo': int(r['kobo']), 'methods': []})['methods'].append(key)
        results.append({'id': key, 'name': name, **summary})
    total = lambda test: sum(int(r['kobo']) for r in rows if test(r['actual']))
    return {
        'warning': 'Invented memos only. No field performance, credit risk or time saving is measured.',
        'protocol': [
            'The classifier and its training memos were frozen first.',
            'Keyword rules were picked by hand from the same 40 training memos, then frozen.',
            'The 60 holdout memos were written after that, 15 for each class.',
            'Each method was scored once. Nothing was tuned afterwards.',
            'The files were added to the project together, so this order rests on the author’s word.',
        ],
        'limits': [
            'One author wrote the rules, the memos and the labels. No second person checked the labels.',
            'Fifteen memos in each class is too few to rank the methods with confidence.',
            'The memos imitate bank wording. They do not come from any bank or customer.',
        ],
        'holdout_count': len(rows), 'genuine_sales': 15,
        'genuine_sale_kobo': total(lambda c: c == 'sale'), 'other_kobo': total(lambda c: c != 'sale'),
        'keywords': [{'class': c, 'words': list(keys)} for c, keys in RULES],
        'methods': results,
        'false_sales': [wrong[k] for k in sorted(wrong)],
        'sha256': {f: sha256((BASE / f).read_text(encoding='utf-8').encode()).hexdigest() for f in ('train.csv', 'triage.py', 'holdout2.csv')},
    }

if __name__ == '__main__':
    print(json.dumps(evaluate(), indent=2))
