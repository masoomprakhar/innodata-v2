import numpy as np
import pytest

from packages.simulation.engine import Simulation
from packages.simulation.flood import evaluate, flood_depths
from packages.simulation.generation import generate
from packages.simulation.schema import (
    Building,
    Layout,
    ParameterPatch,
    Terrain,
    WorldConfig,
)


@pytest.mark.parametrize('preset', ['village', 'urban', 'floodplain'])
def test_seed_reproduces_complete_layout(preset):
    config = WorldConfig(preset=preset, seed=73)
    layout = generate(config)
    assert layout == generate(config)
    assert layout != generate(config.model_copy(update={'seed': 74}))
    assert any(road.bridge for road in layout.roads)
    assert {'shelter', 'hospital'} <= {item.kind for item in layout.buildings}


def test_only_four_connected_cells_can_flood():
    heights = np.array([[-1, 0.5, 3], [3, 3, 0.2], [0, 3, 0.1]])
    depths = flood_depths(heights, [0], 1)
    assert depths.tolist() == [[2, 0.5, 0], [0, 0, 0], [0, 0, 0]]
    assert not flood_depths(heights, [0], -1).any()


def test_flooded_area_excludes_river_and_counts_building_footprint():
    terrain = Terrain(columns=3, rows=2, cell=2, origin=(0, 0), heights=[-1, 0.5, 3, 3, 3, 0.2], source=[0])
    building = Building(id='B-1', kind='house', x=4.2, z=1, width=1, length=1, height=3, base=3, yaw=0, style=0, node=0)
    result = evaluate(Layout(terrain=terrain, buildings=[building], roads=[], trees=[], plots=[]), 1)
    assert result.metrics.land_m2 == 20
    assert result.metrics.flooded_land_m2 == 4
    assert result.metrics.flooded_land_percent == 20
    assert result.metrics.depth_distribution == [0, 0, 1, 0, 0]
    assert result.affected == {'B-1': 0.5}


def test_water_geometry_and_time_reset_to_initial_values():
    sim = Simulation(WorldConfig())
    initial = sim.snapshot()
    sim.patch(ParameterPatch(water_level=10, density=0.9, speed=2))
    sim.step(14)
    assert sim.elapsed == 28
    assert sim.flood.metrics.flooded_land_percent > initial.flood.metrics.flooded_land_percent
    assert sim.layout != initial.layout
    sim.reset()
    assert sim.elapsed == 0
    assert sim.snapshot().model_dump(exclude={'revision'}) == initial.model_dump(exclude={'revision'})
