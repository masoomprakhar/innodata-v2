# Dataset format

The Visual Task Factory writes versioned archives containing RGB and masks in PNG, linear depth in NumPy, question and answer records in separate JSONL files, Parquet tables, COCO annotations, camera transforms, splits, and provenance. Dataset Explorer validates dimensions, files, frame identifiers, annotation boxes, question references, and archive checksums. Versions are grouped by dataset name and individually identified by run ID and content digest. [Sensor and export contract](docs/visual-task-factory.md)

Flight demonstrations use paired observations in Parquet with JSON trajectory and episode metadata. The export includes action order, reward diagnostics, and camera transforms. [Episode schema](docs/agent-training.md#fly-and-record)

[Bundled reference archive](docs/sample/terraforge-reference.zip)
