import base64
import io
import json
import logging
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image
from pydantic import Field

from packages.simulation.schema import Schema

from .drone import Action

LOG = logging.getLogger(__name__)
EXTERNAL = {'openai': ('OPENAI_API_KEY', 'TERRAFORGE_OPENAI_MODEL'), 'gemini': ('GEMINI_API_KEY', 'TERRAFORGE_GEMINI_MODEL')}
LOCAL = {'huggingface': 'TERRAFORGE_HF_MODEL_PATH', 'qwen': 'TERRAFORGE_QWEN_MODEL_PATH'}


class Prediction(Schema):
    answer: str = Field(max_length=4000)
    confidence: float = Field(ge=0, le=1)


class Decision(Schema):
    action: str
    confidence: float = Field(ge=0, le=1)
    mission_complete: bool
    answer: str | None
    evidence_frames: list[int] = Field(max_length=6)

    def validated_action(self, evidence_count):
        if self.action not in Action.__members__:
            raise ValueError('Unknown simulation action')
        if any(not 0 <= index < evidence_count for index in self.evidence_frames):
            raise ValueError('Evidence index outside supplied frames')
        if self.mission_complete != (self.action == 'FINISH_MISSION'):
            raise ValueError('Finish flag and action disagree')
        return Action[self.action]


class InferenceError(RuntimeError):
    pass


@dataclass
class Budget:
    requests: int = 8
    tokens: int = 512
    spent: int = 0

    def consume(self):
        if self.spent >= self.requests:
            raise InferenceError('Model request budget exhausted')
        self.spent += 1


def availability():
    items = {'heuristic': dict(available=True, external=False, label='Local image / flight heuristics')}
    for name, (key, model) in EXTERNAL.items():
        enabled = os.getenv('TERRAFORGE_EXTERNAL_INFERENCE') == '1' and bool(os.getenv(key) and os.getenv(model))
        items[name] = dict(available=enabled, external=True, label=name.title(),
                           reason=None if enabled else f'Enable external inference and configure {key} and {model}.')
    for name, setting in LOCAL.items():
        path = os.getenv(setting)
        enabled = bool(path and Path(path).is_dir() and find_spec('transformers') and find_spec('torch'))
        items[name] = dict(available=enabled, external=False, label=name.title(),
                           reason=None if enabled else f'Install Transformers and set {setting} to local weights.')
    return items


def require_provider(name, opt_in):
    provider = availability()[name]
    if not provider['available']:
        raise ValueError(provider['reason'])
    if provider['external'] and not opt_in:
        raise ValueError('Explicit consent is required to send the selected simulated frames to this provider.')


def post(url, headers, body, budget):
    for attempt in range(3):
        budget.consume()
        try:
            with urlopen(Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json'} | headers), timeout=24) as response:
                return json.load(response)
        except HTTPError as error:
            if error.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                raise InferenceError(f'Provider HTTP {error.code}') from None
        except (TimeoutError, URLError):
            if attempt == 2:
                raise InferenceError('Provider connection or timeout') from None
        sleep(min(4, .6 * 2**attempt))
    raise InferenceError('Provider requests failed')


@lru_cache(maxsize=2)
def local_pipeline(path):
    from transformers import pipeline

    return pipeline('image-text-to-text', model=path, trust_remote_code=False,
                    model_kwargs={'local_files_only': True}, device=-1)


def invoke(provider, prompt, images, schema, budget, opt_in):
    require_provider(provider, opt_in)
    started = monotonic()
    usage = None
    estimated_cost = None
    status = 'invalid_response'
    shape = schema.model_json_schema()
    try:
        if provider == 'openai':
            key, model = (os.environ[name] for name in EXTERNAL[provider])
            parts = [{'type': 'input_text', 'text': prompt}]
            parts += [{'type': 'input_image', 'image_url': f'data:image/png;base64,{img}'} for img in images]
            result = post('https://api.openai.com/v1/responses', {'Authorization': f'Bearer {key}'},
                          dict(model=model, input=[dict(role='user', content=parts)], max_output_tokens=budget.tokens, store=False,
                               text=dict(format=dict(type='json_schema', name='terraforge', strict=True, schema=shape))), budget)
            text = ''.join(part.get('text', '') for item in result.get('output', []) for part in item.get('content', []) if part.get('type') == 'output_text')
            counts = result.get('usage', {})
            usage = counts.get('total_tokens')
            estimated_cost = token_cost(provider, counts.get('input_tokens'), counts.get('output_tokens'))
        elif provider == 'gemini':
            key, model = (os.environ[name] for name in EXTERNAL[provider])
            if not re.fullmatch(r'[a-zA-Z0-9._-]+', model):
                raise InferenceError('Configured Gemini model ID is invalid')
            parts = [{'text': prompt}] + [{'inlineData': {'mimeType': 'image/png', 'data': img}} for img in images]
            result = post(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', {'x-goog-api-key': key},
                          dict(contents=[dict(parts=parts)], generationConfig=dict(responseMimeType='application/json',
                               responseJsonSchema=shape, maxOutputTokens=budget.tokens)), budget)
            text = ''.join(part.get('text', '') for part in result.get('candidates', [{}])[0].get('content', {}).get('parts', []) if not part.get('thought'))
            counts = result.get('usageMetadata', {})
            usage = counts.get('totalTokenCount')
            estimated_cost = token_cost(provider, counts.get('promptTokenCount'),
                                        counts.get('candidatesTokenCount', 0) + counts.get('thoughtsTokenCount', 0))
        else:
            budget.consume()
            pipe = local_pipeline(os.environ[LOCAL[provider]])
            content = [dict(type='image', image=Image.open(io.BytesIO(base64.b64decode(img))).convert('RGB')) for img in images]
            content.append(dict(type='text', text=f'{prompt}\nReturn JSON matching {json.dumps(shape)}'))
            output = pipe(text=[dict(role='user', content=content)], max_new_tokens=budget.tokens, return_full_text=False,
                          max_time=24, do_sample=False)
            text = output[0]['generated_text'].strip()
            text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text)
        response = schema.model_validate_json(text)
        status = 'ok'
        return response, dict(latency_ms=round((monotonic() - started) * 1000, 1), tokens=usage, estimated_cost_usd=estimated_cost)
    except InferenceError:
        status = 'provider_error'
        raise
    except Exception:
        raise InferenceError('Model returned unsupported or invalid structured output') from None
    finally:
        LOG.info('model_request provider=%s status=%s duration_ms=%d requests=%s', provider, status, (monotonic() - started) * 1000, budget.spent)


def token_cost(provider, inputs, outputs):
    if inputs is None or outputs is None:
        return None
    try:
        input_rate = float(os.environ[f'TERRAFORGE_{provider.upper()}_INPUT_USD_PER_MILLION'])
        output_rate = float(os.environ[f'TERRAFORGE_{provider.upper()}_OUTPUT_USD_PER_MILLION'])
    except (KeyError, ValueError):
        return None
    if not all(np.isfinite(rate) and rate >= 0 for rate in (input_rate, output_rate)):
        return None
    return round((inputs * input_rate + outputs * output_rate) / 1_000_000, 8)


def heuristic_answer(question, images):
    template = question['template']
    pixels = [np.asarray(Image.open(io.BytesIO(base64.b64decode(image))).convert('RGB')).astype(np.int16) for image in images]

    def wet(frame):
        r, g, b = np.moveaxis(frame, -1, 0)
        return (b > r + 18) & (g > r + 24) & (g > 75)

    if template in ('water_present', 'water_share', 'water_share_change', 'water_coverage_order', 'water_tiles'):
        masks = [wet(frame) for frame in pixels]
        shares = [100 * mask.sum() / max(1, np.any(frame != frame[0, 0], axis=2).sum()) for frame, mask in zip(pixels, masks)]
        if template == 'water_present':
            value = 'yes' if masks[0].sum() > 4 else 'no'
        elif template == 'water_share':
            value = str(round(min(shares[0], 100), 2))
        elif template == 'water_share_change':
            value = str(round(shares[1] - shares[0], 2))
        elif template == 'water_coverage_order':
            value = 'B' if shares[1] > shares[0] else 'A' if shares[0] > shares[1] else 'equal'
        else:
            height, width = masks[0].shape
            value = json.dumps([i + 1 for i in range(16) if masks[0][int((i // 4 + .5) * height / 4), int((i % 4 + .5) * width / 4)]])
        return Prediction(answer=value, confidence=.6)
    if question['category'] == 'uncertainty':
        return Prediction(answer='insufficient evidence', confidence=.65)
    return Prediction(answer='', confidence=0)
