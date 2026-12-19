---
title: Models
description: Pick a decision model, hosted or local, and see which ones have been tested.
---

captain speaks [OpenRouter's Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1), the open standard for decision models. A decision model does not write text: it answers typed questions in one forward pass. captain only asks two kinds:

| Question | Example | Answer | Needed by |
|---|---|---|---|
| `noul` (yes or no) | "Does this tile contain a bus?" | a probability from 0 to 1 | reCAPTCHA v2 |
| `box` (where) | "Where is the hole in this image?" | a bounding box | optional for GeeTest |

Any model that answers `noul` with images can drive every live service. `box` is optional: the GeeTest slider finds the hole by scanning the piece's outline and uses the box only to break close calls.

## Choosing a backend

Two environment variables pick the model:

| Backend | `CAPTAIN_MODEL_URL` | `CAPTAIN_MODEL` | Key |
|---|---|---|---|
| OpenRouter | `https://openrouter.ai` | `typesafe/jev-1.14`, `liquid/d1.3-ultra`, ... | `OPENROUTER_API_KEY` |
| Liquid API | `https://api.liquid.ai` | `d1.3-ultra`, `d1.3`, `d1.2` | `LIQUID_API_KEY` |
| Local | `http://127.0.0.1:8765` | `d1-2B` | none |

Liquid's own API keeps its native format. Every other host, local included, gets the Decisions API.

Model ids must be pinned: aliases such as `~typesafe/jev-latest` are rejected, because a benchmark must not change model halfway through.

To list the decision models that accept images on OpenRouter:

```sh
curl -s 'https://openrouter.ai/api/v1/models?output_modalities=decisions&input_modalities=image'
```

## Tested models

Which models have been tested, their success rates and their cost per 1,000 solves are on the [model compatibility](/models/) page.

## Provider differences

Decisions API providers do not all behave alike. captain handles the differences it has met so far:

- **Image size.** Jev rejects images under about 290 px on the short side, and reCAPTCHA tiles are about 100 px. The client scales every image up to at least 300 px before sending it to a Decisions API host.
- **Boxes.** The Decisions API returns one box per question, and most providers do not serve `box` at all. When a provider rejects it, the GeeTest slider decides by its outline scan alone, and 4x4 reCAPTCHA grids use per-position yes/no questions instead of boxes.
- **Refusals.** A question a model refuses comes back as unanswered and is treated that way.

## Running the open weights locally

[`model/server.py`](https://github.com/ichioda/captain/blob/main/model/server.py) serves Liquid's open-weights `d1-2B` behind the Decisions API, on your own machine:

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

It takes about 1.3 s per image on an Apple M3 Pro and runs one request at a time, so local calls are free but serial. The weights (3.6 GB) download from Hugging Face on first use and are licensed under the LFM Open License v1.0. The server has no authentication: keep it on localhost.
