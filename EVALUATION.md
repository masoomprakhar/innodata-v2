# Evaluation

Benchmark Arena runs each selected controller with an identical scenario configuration, action budget, seed, and first sensor observation. It checks equality before writing the comparison. A human comparison uses a complete recorded action sequence under the same configuration. Controllers can terminate at different times. Per-controller wall time includes setup and local replay persistence.

Scientific Evaluation reports observed visual accuracy, sample counts, Wilson intervals, stratified accuracy, train–test gap, calibration bins, and binary confusion statistics where the prediction format supports them. False-positive and false-negative rates use valid yes/no predictions. Coverage heatmaps use observed cells. Training charts show logged rewards, validation accuracy, and error as a function of training steps or forecast horizon. Missing measurements appear as unavailable.

Mission completion rates summarize the recorded flights under the active filters. Repeated runs on a seed may contribute multiple flights. Use independent scenarios when interpreting the intervals. The training panel pairs logged sample budgets with the checkpoint's measured held-out reward, coverage, and success rate. Use runs on the same held-out worlds to compare sample efficiency across budgets.

Use a new independent dataset as a final holdout. Adapt only with eligible training or validation evidence. Recorded runs remain available to reproduce the presentation offline. [Verified experiments](EXPERIMENT_RESULTS.md)
