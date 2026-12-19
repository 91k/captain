---
title: Docker
description: Run the API and a pool of browsers in a container.
---

The container runs headful Chromium under the Sway compositor, with a noVNC view so you can watch the browsers work. It is the setup the benchmarks used.

```sh
git clone https://github.com/ichioda/captain
cd captain
docker compose build
```

Start it with a model key and a token for the API:

```sh
export OPENROUTER_API_KEY=sk-or-...
export CAPTAIN_MODEL_URL=https://openrouter.ai
export CAPTAIN_MODEL=typesafe/jev-1.14
export CAPTAIN_API_TOKEN=$(openssl rand -hex 24)
docker compose up -d
```

| Port | What |
|---|---|
| `127.0.0.1:8787` | The HTTP API |
| `127.0.0.1:6080` | noVNC: open http://127.0.0.1:6080/vnc.html to watch |

Both ports bind to localhost only. With `CAPTAIN_API_TOKEN` set, every API request needs the header `Authorization: Bearer $CAPTAIN_API_TOKEN`.

## Concurrency

`CAPTAIN_BROWSER_CONCURRENCY` sets how many browsers solve at once (the compose file defaults to 10). Each one is a full browser, so size it to the machine's memory and CPU. Extra tasks wait in the queue; a task that waits longer than `CAPTAIN_QUEUE_TIMEOUT_MS` (5 minutes) fails with `queue_timeout`.

## A local model from Docker

To use the open-weights model running on the host (see [Models](/guides/models/)), point the container at the host:

```sh
export CAPTAIN_MODEL_URL=http://host.docker.internal:8765
export CAPTAIN_MODEL=d1-2B
docker compose up -d
```
