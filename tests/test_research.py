from pathlib import Path
from types import SimpleNamespace
from zipfile import ZipFile

import pytest

from apps.api.research import Evaluation, Team
from packages.agents.drone import Action, MissionConfig, TerraForgeDroneEnv
from packages.agents.episodes import EpisodeStore
from packages.agents.providers import (
    Budget,
    Decision,
    InferenceError,
    Prediction,
    invoke,
    require_provider,
)
from packages.agents.research import (
    FROZEN,
    ResearchStudio,
    branch_episode,
    cooperation,
    evaluate_dataset,
    projected_cells,
)
from packages.agents.train import rollout


def test_external_opt_in_and_decision_validation(monkeypatch):
    monkeypatch.setenv('TERRAFORGE_EXTERNAL_INFERENCE', '1')
    monkeypatch.setenv('OPENAI_API_KEY', 'testing')
    monkeypatch.setenv('TERRAFORGE_OPENAI_MODEL', 'testing')
    with pytest.raises(ValueError, match='Explicit consent'):
        require_provider('openai', False)
    require_provider('openai', True)
    budget = Budget(1)
    budget.consume()
    with pytest.raises(InferenceError, match='budget'):
        budget.consume()
    decision = Decision(action='OBSERVE', confidence=.8, answer=None, mission_complete=False, evidence_frames=[0])
    assert decision.validated_action(1) == Action.OBSERVE
    with pytest.raises(ValueError, match='index'):
        decision.validated_action(0)
    with pytest.raises(ValueError, match='disagree'):
        decision.model_copy(update={'action': 'FINISH_MISSION'}).validated_action(1)


def test_openai_adapter_sends_images_and_enforces_structured_response(monkeypatch):
    monkeypatch.setenv('TERRAFORGE_EXTERNAL_INFERENCE', '1')
    monkeypatch.setenv('OPENAI_API_KEY', 'test-key')
    monkeypatch.setenv('TERRAFORGE_OPENAI_MODEL', 'test-model')
    monkeypatch.setenv('TERRAFORGE_OPENAI_INPUT_USD_PER_MILLION', '2')
    monkeypatch.setenv('TERRAFORGE_OPENAI_OUTPUT_USD_PER_MILLION', '4')

    def response(url, headers, body, budget):
        assert url == 'https://api.openai.com/v1/responses'
        assert body['model'] == 'test-model' and not body['store']
        assert body['text']['format']['strict'] is True
        assert body['input'][0]['content'][1]['image_url'] == 'data:image/png;base64,AA=='
        assert headers == {'Authorization': 'Bearer test-key'}
        budget.consume()
        return {'output': [{'content': [{'type': 'output_text', 'text': '{"answer":"yes","confidence":0.8}'}]}],
                'usage': {'total_tokens': 30, 'input_tokens': 20, 'output_tokens': 10}}

    monkeypatch.setattr('packages.agents.providers.post', response)
    result, metrics = invoke('openai', 'Is water visible?', ['AA=='], Prediction, Budget(3), True)
    assert result.answer == 'yes' and metrics['tokens'] == 30
    assert metrics['estimated_cost_usd'] == .00008


def test_evaluation_and_curriculum_holdout_isolation(tmp_path):
    archive = Path(__file__).resolve().parents[1] / 'docs/sample/terraforge-reference.zip'
    with ZipFile(archive) as zf:
        for item in zf.namelist():
            if item.startswith('images/') or item in ('questions.jsonl', 'ground_truth.jsonl'):
                destination = tmp_path / item
                destination.parent.mkdir(exist_ok=True)
                destination.write_bytes(zf.read(item))
    options = Evaluation(dataset='f4cf64c6-abe5-4f50-b65f-5ae7f7141c49')
    result = evaluate_dataset(tmp_path, options, lambda **_: None)
    assert result['summary']['predictions'] == 54
    assert result['summary']['accuracy'] > 0
    assert any(item['failure'] == 'missing' for item in result['items'])
    requests = []

    def create(config):
        requests.append(config)
        return {'id': str(len(requests))}

    studio = ResearchStudio(SimpleNamespace(store=SimpleNamespace(root=tmp_path)), SimpleNamespace(create=create))
    studio.start()
    try:
        items = [dict(split='test', failure='counting', category='counting', correct=False)] * 8
        eligible = dict(split='validation', failure='temporal', category='temporal', correct=False)
        evaluation = dict(id='training-evidence', kind='evaluation', status='completed', result={'items': items})
        with pytest.raises(ValueError, match='No measured'):
            studio.curriculum(evaluation, 10, 'train', 'village')
        evaluation['result']['items'] = [*items, eligible]
        a = studio.curriculum(evaluation, 3, 'train', 'village')
        b = studio.curriculum(evaluation, 8, 'adaptive_validation', 'village')
        assert a['failure'] == b['failure'] == 'temporal'
        assert 10**9 <= a['seed'] < 2 * 10**9 <= b['seed'] < min(FROZEN)
        assert requests[0].scenario_parameters.water_level < requests[1].scenario_parameters.water_level
        assert requests[0].splits.train == requests[1].splits.validation == 100
    finally:
        studio.close()


def test_snapshot_restores_sensor_noise_and_branch_reproduces_record(tmp_path):
    config = MissionConfig(seed=45, max_steps=8)
    env = TerraForgeDroneEnv(config)
    obs, _ = env.reset(seed=config.seed)
    assert projected_cells(obs, env.pose())
    state = env.snapshot()
    obs, reward, *_ = env.step(Action.MOVE_FORWARD)
    env.restore(state)
    retry, repeated, *_ = env.step(Action.MOVE_FORWARD)
    assert obs['depth'].tobytes() == retry['depth'].tobytes() and repeated == reward
    store = EpisodeStore(tmp_path)
    _, episode = rollout(config, config.seed, 'sweep', store, 'heuristic')
    rows = store.rows(episode['id'])
    index = 2
    actions = [rows[index]['action'], rows[index + 1]['action']]
    branch = branch_episode(store, episode['id'], index, actions, tmp_path / 'absent.pt')
    assert branch['actual'] == branch['alternative'] and branch['coverage_difference'] == 0
    different = branch_episode(store, episode['id'], index, [Action.ROTATE_RIGHT], tmp_path / 'absent.pt')
    assert different['alternative']['trajectory'][0]['action_name'] == 'ROTATE_RIGHT'


def test_cooperation_enforces_communication_budget_and_dropout():
    result = cooperation(Team(mission=MissionConfig(max_steps=8), drones=2, messages=3, dropout=True), lambda **_: None)
    assert result['history'][-1]['sent'] <= 3
    assert result['history'][-1]['observed'] >= result['history'][-1]['shared']
    assert result['drones'][-1]['status'] == 'dropped'
