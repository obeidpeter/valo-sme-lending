"""Offline synthetic memo lab. This program never alters a ledger or issues credit decisions."""
from collections import Counter
from pathlib import Path
from statistics import median
import csv
import json
import math
import re

BASE = Path(__file__).resolve().parent
CLASSES = ('sale', 'internal', 'financing', 'reversal')
MARGIN = math.log(2)
def load(file):
    with (BASE / file).open(encoding='utf-8') as f:
        return list(csv.DictReader(f))

def words(text):
    return re.findall(r'[a-z]{2,}', text.lower())

def train(rows):
    counts = {c: Counter() for c in CLASSES}
    for row in rows:
        counts[row['class']].update(words(row['memo']))
    vocabulary = set().union(*counts.values())
    return {
        c: {w: math.log((tally[w] + 1) / (sum(tally.values()) + len(vocabulary)))
            for w in vocabulary} for c, tally in counts.items()
    }

def predict(model, memo):
    known = [w for w in words(memo) if w in model['sale']]
    score = {c: sum(model[c][w] for w in known) for c in CLASSES}
    best, second = sorted(CLASSES, key=lambda c: -score[c])[:2]
    separation = score[best] - score[second]
    return {
        'suggestion': best if separation >= MARGIN else 'abstain',
        'known_tokens': known,
        'top_two': [best, second] if known else [],
        'log_score_gap': round(separation, 3),
        'human_review': True
    }

def flags(row, seen, historic_amounts):
    issues=[]
    if not row['ref'].strip():
        issues.append('missing_reference')
    elif row['ref'] in seen:
        issues.append('repeated_reference')
    if len(historic_amounts) >= 5 and int(row['kobo']) > 5 * median(historic_amounts):
        issues.append('amount_above_5x_recent_median')
    return issues

def experiment():
    training, heldout = load('train.csv'), load('heldout.csv')
    model=train(training)
    assert set(tuple(words(x['memo'])) for x in training).isdisjoint(
        tuple(words(x['memo'])) for x in heldout)
    assert len({x['ref'] for x in heldout})==len(heldout)
    matrix={c:{k:0 for k in (*CLASSES,'abstain')} for c in CLASSES}
    result=[]
    seen=set()
    amounts=[]
    for row in heldout:
        record={**row,'kobo':int(row['kobo']),**predict(model,row['memo']),
                'flags':flags(row, seen, amounts)}
        seen.add(row['ref'])
        amounts=(amounts+[int(row['kobo'])])[-10:]
        matrix[row['actual']][record['suggestion']]+=1
        result.append(record)
    assert sum(map(lambda r:sum(r.values()),matrix.values()))==len(heldout)
    assert predict(model,'9876 QXYZ')['suggestion']=='abstain'
    # Isolated rule probes do not contribute to text classification metrics.
    assert flags({'ref':'S01','kobo':100},seen,amounts)==['repeated_reference']
    assert flags({'ref':' ','kobo':100},seen,amounts)==['missing_reference']
    assert flags({'ref':'NEW','kobo':500},set(),[100]*5)==[]
    assert flags({'ref':'NEW','kobo':501},set(),[100]*5)==['amount_above_5x_recent_median']
    assert flags({'ref':'NEW','kobo':501},set(),[100]*4)==[]
    n=len(heldout)
    matched=sum(matrix[c][c] for c in CLASSES)
    abstained=sum(matrix[c]['abstain'] for c in CLASSES)
    return {
        'warning':'Synthetic memo illustration only. No model validation, credit decisions or automatic sales recognition.',
        'train_count':len(training),'holdout_count':n,'correct':matched,'incorrect':n-matched-abstained,
        'abstained':abstained,'matched_fraction':round(matched/n,4),
        'coverage':round((n-abstained)/n,4),
        'correct_given_suggestion':round(matched/(n-abstained),4) if n>abstained else None,
        'mislabelled_as_sales':[r['ref'] for r in result if r['suggestion']=='sale' and r['actual']!='sale'],
        'confusion_actual_rows':matrix,'flags':[r['ref'] for r in result if r['flags']],
        'examples':result
    }

if __name__=='__main__':
    print(json.dumps(experiment(),indent=2))
