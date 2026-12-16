from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Preset = Literal['village', 'urban', 'floodplain']
Point = tuple[float, float]
Seed = Annotated[int, Field(ge=0, le=4294967295)]
WaterLevel = Annotated[float, Field(ge=0, le=12)]
Fraction = Annotated[float, Field(ge=0, le=1)]
Hour = Annotated[float, Field(ge=0, le=24)]
Elevation = Annotated[float, Field(ge=0.5, le=2)]
Speed = Annotated[float, Field(ge=0.25, le=8)]


class Schema(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class Parameters(Schema):
    water_level: WaterLevel = 3.8
    rain: Fraction = 0.25
    fog: Fraction = 0.12
    hour: Hour = 15
    density: Fraction = 0.62
    elevation: Elevation = 1
    speed: Speed = 1


class ParameterPatch(Schema):
    water_level: WaterLevel | None = None
    rain: Fraction | None = None
    fog: Fraction | None = None
    hour: Hour | None = None
    density: Fraction | None = None
    elevation: Elevation | None = None
    speed: Speed | None = None


class WorldConfig(Schema):
    preset: Preset = 'village'
    seed: Seed = 240517
    parameters: Parameters = Field(default_factory=Parameters)


class Terrain(Schema):
    columns: int
    rows: int
    cell: float
    origin: Point
    heights: list[float]
    source: list[int]


class Building(Schema):
    id: str
    kind: Literal['house', 'apartment', 'hospital', 'shelter', 'barn']
    x: float
    z: float
    width: float
    length: float
    height: float
    base: float
    yaw: float
    style: int
    node: int


class Road(Schema):
    id: str
    nodes: tuple[int, int]
    points: tuple[Point, Point]
    deck: tuple[float, float]
    bridge: bool = False


class Tree(Schema):
    x: float
    z: float
    base: float
    size: float
    style: int


class Plot(Schema):
    bounds: tuple[float, float, float, float]
    style: int


class Agent(Schema):
    id: str
    position: tuple[float, float, float]
    yaw: float
    sensors: list[str]


class Sensor(Schema):
    id: str
    kind: Literal['rgb', 'depth', 'imu']
    fov_degrees: float | None = None


class Layout(Schema):
    terrain: Terrain
    buildings: list[Building]
    roads: list[Road]
    trees: list[Tree]
    plots: list[Plot]
    agents: list[Agent] = Field(default_factory=list)
    sensors: list[Sensor] = Field(default_factory=list)


class Metrics(Schema):
    flooded_land_percent: float
    flooded_land_m2: float
    land_m2: float
    affected_buildings: int
    total_buildings: int
    inundated_roads: int
    total_roads: int
    road_components: int
    accessible_shelters: int
    total_shelters: int
    max_depth: float
    depth_distribution: list[int]


class Flood(Schema):
    surface: float
    depths: list[float]
    affected: dict[str, float]
    inundated: list[str]
    accessible: list[str]
    metrics: Metrics


class WorldState(Schema):
    schema_version: Literal['1.0'] = '1.0'
    id: str
    revision: int
    config: WorldConfig
    elapsed: float
    flood: Flood


class World(WorldState):
    layout: Layout
    baseline: Flood


class StepRequest(Schema):
    seconds: float = Field(default=1, gt=0, le=300)


class SaveRequest(Schema):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
