# Visual Task Factory

Each dataset is generated from saved job settings, deterministic environment seeds, and a fixed camera schedule. An even-indexed frame starts a viewpoint at simulation time 0 with river-level water. Its following frame shows the same viewpoint at time 60 seconds with the generated flood. Later pairs use the next camera viewpoint and azimuth. Weather weights control seeded selection among clear, haze, and rain settings. Scene geometry stays constant within an environment.

## Files

| Path | Contents |
| --- | --- |
| `manifest.json` | Schema version, resolution, class IDs, modality encoding, and file paths |
| `images/` | RGB PNG frames |
| `depth/` | Float32 NumPy arrays in meters along the camera’s forward axis, with 0 for background |
| `semantic_masks/` | Single-channel uint8 PNGs containing class IDs |
| `instance_masks/` | Single-channel uint16 PNGs containing persistent IDs within each environment |
| `camera_metadata/` | Pinhole intrinsics in pixel units, timestamps, sensor type, and extrinsic matrices |
| `annotations/` | Visible object IDs, frame boxes, simulation facts, provenance and COCO bbox annotations |
| `observations.json` | Frame IDs and camera information |
| `questions.jsonl` | Questions, accepted formats, view references, and question-specific evidence |
| `ground_truth.jsonl` | Verified answers, tolerances, and scoring methods keyed by question ID |
| `splits/` | Frame and question membership for train, validation, and test |
| `statistics.json` | Measured capture and question counts by split and category |
| `*.parquet` | Separate observations, questions, and answer tables with canonical JSON payloads |
| `previews/` | Display-colored depth and ID previews |

Bounding boxes use `[left, top, right, bottom]` with a top-left origin and exclusive right and bottom edges. COCO export uses `[x, y, width, height]` and includes boxes and pixel areas. Instance masks are separate files. Camera matrices are column-major, Three.js right-handed with Y up and camera −Z forward. Depth is measured along camera −Z. `fx` and `fy` are focal length in pixels. `cx` and `cy` are the pixel-plane center. Positive pixel Y is down.

Use the RGB frames referenced by `questions.jsonl` and the explicit question context as the standard participant input. Depth and segmentation files are available for tasks where those modalities are explicitly allowed. Ground truth, scene provenance, and full annotations are privileged. The full ZIP includes those files for research use. The standalone questions JSONL export and question API exclude answers.

## Evidence and verification

- A visible instance has at least one frontmost pixel in the synchronized instance mask. World totals and simulation flood-affected buildings come from the Python snapshot and are stored separately from visible objects. An object can be affected while occluded.
- Visible water and crop percentages are image-plane pixel quantities. The world-level inundated land metric uses the simulation’s terrain cells. A registered before/after crop task measures image positions whose class changes from crop to water.
- Tracking uses stable identifiers within the generated layout. Road-graph questions provide the segments needed to answer a question about that supplied subgraph. Questions about evidence outside the available frames use an explicit uncertainty or follow-up observation format.
- Numeric responses support tolerances and absolute error. Bounding box and grid mask tasks use intersection over union. Set scoring reports precision, recall, and F1. Optional confidence is scored with Brier error against the observed correctness. Unparseable and missing responses are tracked separately.

The split planner assigns each selected preset family to one split and avoids seed reuse across the dataset. The percentages target environment allocation. Small datasets and family isolation can change the achieved frame proportions, and eligible question counts vary by split. The statistics file records both. The same environment is never shared across splits within an export. Use different job seeds when generating independent held-out datasets across separate jobs.

The capture profile treats the water surface as opaque so RGB, depth, and mask passes agree on the frontmost surface. Visibility comes from geometry and can be difficult to recognize under haze. Synthetic rainfall changes the simulated water level over time. The capture does not render individual raindrops. Dataset generation is local and uses deterministic templates. Human challenge scoring is active. Model inference is a later phase.
