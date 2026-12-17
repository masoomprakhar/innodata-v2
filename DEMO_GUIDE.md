# Five-minute guided demo

Open [Guided Demo](http://127.0.0.1:3000/lab?panel=demo) after starting the local services. The six cards hold your progress while switching between lab sections.

1. **Flood the village.** Generate the seeded riverside world and raise the water level. Choose a live capture or use the bundled recorded dataset if Chromium capture would take too long.
2. **Answer a visual question.** Use the synchronized frames, enter a human answer, and view its verified result beside the offline RGB baseline. The optional VLM path is in Research Lab.
3. **Compare two flights.** Run random and fixed sweep on one shared scenario. Scrub through both views, then compare coverage, battery, and rewards.
4. **Branch a decision.** Replay the recorded decision and run an alternate action sequence from the same restored state.
5. **Generate a harder scenario.** Use an eligible measured failure to create a fresh validation dataset. If the learning extra is installed, create a separate targeted training scenario and run a short PPO experiment.
6. **Export the results.** Download the benchmark report and the source and targeted datasets. Open Dataset Explorer to validate the files or Failure Analysis to revisit the evidence.

The recorded mode uses real previously captured sensor data. Fresh simulation, baseline inference, and evaluation run locally without cloud credentials. Training time varies by machine.
