# Simulation

World Studio owns the interactive view of the deterministic Python world. The generator uses a seed, preset, and scenario settings to derive terrain, roads, buildings, and flood connectivity. The river establishes the wet-cell source and bridges use separate road inundation criteria. See [architecture and thresholds](ARCHITECTURE.md#flood-assumptions-and-thresholds).

The drone uses the same seeded environment. Its low-resolution pinhole renderer and rasterized collision surface enable CPU training. Camera-forward depth is measured in meters. Discrete actions advance time by one simulated second. Benchmark replay synchronizes by this step clock and holds the final frame for shorter episodes. [Drone contract](docs/agent-training.md#motion-camera-and-reward)

In World Studio, Space plays or pauses the simulation when focus is outside interactive controls. `[` and `]` toggle the environment and telemetry panels. The viewport supports fullscreen and satellite, orbit, and drone cameras.
