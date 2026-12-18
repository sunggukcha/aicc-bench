# AICC Bench

**Do Full-Duplex Assistants Search When Needed and Deliver Correct Answers in Time?**

[Sungguk Cha](https://sunggukcha.github.io/) · [Interactive demo](https://sunggukcha.github.io/aicc-bench/) · [Paper and citation](https://sunggukcha.github.io/aicc-bench/#paper) · [Dataset](https://huggingface.co/datasets/sungguk/aicc-bench) · [Evaluation code](https://huggingface.co/datasets/sungguk/aicc-bench/tree/main/scripts)

Two assistants can make opposite search decisions on the same follow-up and both be right. A fast first word can also leave the caller waiting for an answer. AICC Bench tracks the evidence available at each decision and the words spoken by each deadline.

## Explore the study

- [Listen to a single reply at two cutoffs](https://sunggukcha.github.io/aicc-bench/#overview). The first playback stops when the caller starts speaking again. The second continues through the overlap.
- [Follow three questions about a redwood](https://sunggukcha.github.io/aicc-bench/#case). Inspect the retrieved evidence and the reader’s summary. Change the decision rule and the time allowed for an answer.
- [Compare paired recordings](https://sunggukcha.github.io/aicc-bench/#listen). Switch between the two speakers or listen to them together. The examples come from earlier timing runs.
- [Inspect six technical questions](https://sunggukcha.github.io/aicc-bench/#docs). Compare a text reader’s answers before and after replacing the cited passage.
- [Read the held-out results](https://sunggukcha.github.io/aicc-bench/#results). The main comparison covers 932 calls after reserving 160 for timing calibration.

## Run locally

The project site is static. From this repository, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs` and visit [the local site](http://127.0.0.1:8000/). Use a browser with Web Audio and FLAC support. The recordings load when selected. Playback and scoring displays run in the browser without a model service.

## Material and attribution

This repository contains the interactive demo, selected study recordings, transcripts and aggregate results. The [Hugging Face dataset](https://huggingface.co/datasets/sungguk/aicc-bench) contains 10,332 calls and the [replay, scoring and analysis scripts](https://huggingface.co/datasets/sungguk/aicc-bench/tree/main/scripts). It covers training, timing calibration and held-out evaluation. Follow the [reconstruction guide](https://huggingface.co/datasets/sungguk/aicc-bench/blob/main/scripts/README.md) to restore source-dependent answer fields before grading.

The English caller voices were synthesized for the study. All assistant recordings come from model runs. Automated transcripts can contain errors. The displayed source facts are paraphrased. The study uses [MS MARCO](https://microsoft.github.io/msmarco/) for Web and product documentation for Docs. See the [MS MARCO research terms](https://microsoft.github.io/msmarco/Notice.html). The site does not distribute the upstream search collections.
