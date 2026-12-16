import json
from pathlib import Path

from packages.simulation.schema import World, WorldState


def main():
    root = Path(__file__).resolve().parents[1] / 'configs'
    for name, model in [('world', World), ('world-state', WorldState)]:
        schema = model.model_json_schema()
        schema['$schema'] = 'https://json-schema.org/draft/2020-12/schema'
        (root / f'{name}.v1.schema.json').write_text(json.dumps(schema, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
