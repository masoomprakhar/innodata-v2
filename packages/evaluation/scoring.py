import json
from math import isfinite


def ratio(numerator, denominator):
    return numerator / denominator if denominator else 0.0


def box_iou(a, b):
    if not isinstance(a, list) or len(a) != 4 or any(type(v) not in (int, float) or not isfinite(v) for v in a):
        raise ValueError('Expected four finite box coordinates')
    if a[2] <= a[0] or a[3] <= a[1]:
        raise ValueError('Box bounds must increase')
    overlap = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - overlap
    return ratio(overlap, union)


def set_metrics(actual, expected):
    actual, expected = set(actual), set(expected)
    correct = len(actual & expected)
    precision = ratio(correct, len(actual)) if actual or expected else 1.0
    recall = ratio(correct, len(expected)) if actual or expected else 1.0
    return dict(exact_match=actual == expected, precision=precision, recall=recall,
                f1=ratio(2 * precision * recall, precision + recall), iou=ratio(correct, len(actual | expected)) if actual or expected else 1.0)


def score(answer, truth, confidence=None):
    expected, kind = truth['answer'], truth['format']
    metrics = {}
    malformed = False
    if answer is None or (isinstance(answer, str) and not answer.strip()):
        return dict(correct=False, score=0.0, status='missing', metrics=metrics)
    try:
        if kind in ('number', 'percent'):
            if isinstance(answer, bool):
                raise ValueError('A number is required')
            value = float(str(answer).strip().removesuffix('%'))
            if not isfinite(value):
                raise ValueError('A finite number is required')
            error = abs(value - expected)
            correct = error <= truth.get('tolerance', 0)
            metrics = dict(absolute_error=error)
        elif kind == 'bbox':
            value = json.loads(answer) if isinstance(answer, str) else answer
            metrics = dict(iou=box_iou(value, expected))
            correct = metrics['iou'] >= truth.get('threshold', 0.5)
        elif kind in ('set', 'mask'):
            value = json.loads(answer) if isinstance(answer, str) else answer
            if not isinstance(value, list) or any(type(item) not in (int, str) for item in value):
                raise ValueError('Expected a JSON list')
            metrics = set_metrics(value, expected)
            correct = metrics['exact_match'] if kind == 'set' else metrics['iou'] >= truth.get('threshold', 0.5)
        else:
            correct = str(answer).strip().casefold() == str(expected).strip().casefold()
            metrics = dict(exact_match=correct)
    except (ValueError, TypeError, OverflowError):
        correct, malformed = False, True
    if confidence is not None:
        metrics['brier'] = (confidence - float(correct)) ** 2
    return dict(correct=correct, score=float(correct), status='malformed' if malformed else 'scored', metrics=metrics)


def summarize(results):
    results = list(results)
    errors = [item['metrics']['absolute_error'] for item in results if 'absolute_error' in item['metrics']]
    brier = [item['metrics']['brier'] for item in results if 'brier' in item['metrics']]
    return dict(predictions=len(results), accuracy=ratio(sum(item['score'] for item in results), len(results)),
                mean_absolute_error=ratio(sum(errors), len(errors)) if errors else None,
                mean_brier=ratio(sum(brier), len(brier)) if brier else None,
                missing=sum(item['status'] == 'missing' for item in results),
                malformed=sum(item['status'] == 'malformed' for item in results))
