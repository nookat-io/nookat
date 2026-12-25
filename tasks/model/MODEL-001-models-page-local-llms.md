# [MODEL-001] Add a Models page to run local LLMs

- **Status:** Not started
- **Related:** #214, ENGINE-009, PERF-004

## Problem

Running an LLM locally is now a normal part of a developer's day: on a plane, on a client network that blocks external APIs, or with data that must not leave the laptop.
The app that calls the model usually runs in a container, and the model runs on the same computer.
Docker Desktop covers this with Docker Model Runner and its Models tab.
Nookat users need a second tool for it, and have to find out themselves how a container reaches a model on the host.

## Current state

- `src/App.tsx` has routes for containers, images, networks, volumes and settings only, and nothing in the backend knows about models.
- `src-tauri/src/services/binary_install/` downloads pinned programs, checks their SHA-256 digests and installs them atomically.
  Only macOS builds use it, and it unpacks `tar.gz` but not ZIP archives.
- Version 3 of the config shipped in v0.1.13, so new settings need version 4.

### Where the model runs

The measurement from #214 ran on 25 December 2026 on an M3 Pro with 36 GB, with the same GGUF file and a context of 8192 tokens.
The pass threshold was 10% against native Ollama.

| Qwen3 8B Q4_K_M, prompt of 3030 tokens | Prompt, tok/s | Generation, tok/s | Whole answer |
| --- | --- | --- | --- |
| Ollama on the host | 332 | 23.3 | 20.1 s |
| Docker's `dmr` 0.1.0 on the host | 328 | 23.3 | 20.3 s |
| `docker/model-runner` in a Colima VM on `krunkit` | 244 | 21.5 | 24.2 s |

The VM misses the threshold, and after its first restart it came up without its data disk (abiosoft/colima#1614).
So the model runs on the host and not in the engine's VM.

`llama-server` from llama.cpp does it, in its router mode, which loads, unloads, downloads and deletes several models over HTTP.
`dmr` runs the same program inside, but it has no build for Intel Macs, works on a Mac only with llama.cpp up to 9 September 2026, listens on every network interface without a password, and leaves model processes behind when it is killed.
Build b12853 is pinned for all systems, because it is the last one with a build for Intel Macs.

## Scope

The page is the same on macOS, Linux and Windows.

### Engine

- Install the pinned `llama-server` from the Models page, with Metal on Apple silicon and Vulkan on Linux and Windows.
  Without a supported GPU, and on an Intel Mac, the model runs on the CPU and the page says so.
- Start it when a model is first needed and stop it when Nookat quits.
  It listens on `127.0.0.1` with a key that only Nookat knows.
- The page works without a container engine.

### Endpoint

- Nookat listens on one stable port and passes `/v1/models`, `/v1/chat/completions`, `/v1/completions` and `/v1/embeddings` on.
- A request needs the key that the page shows, and a request from a foreign website is refused.
- Show one address for this computer and one for containers, each with a copy button.
  On macOS and with Docker Desktop a container uses `host.docker.internal`.
  With Docker Engine on Linux it uses the gateway address of the `bridge` network, and Nookat listens there as well, but never on all interfaces.

### Models

- List models with name, quantization, size and state.
- Download with progress, pause and resume, and delete with a confirmation.
- Offer a short list that works out of the box, and accept any GGUF repository on Hugging Face that needs no sign-in:

| Model | Download | For |
| --- | --- | --- |
| `ggml-org/Qwen3-1.7B-GGUF:Q4_K_M` | 1.28 GB | Slow computers and work without a GPU |
| `ggml-org/Qwen3-4B-GGUF:Q4_K_M` | 2.5 GB | The default choice |
| `ggml-org/gemma-4-E2B-it-GGUF:Q4_0` | 3.4 GB | Images as input |
| `ggml-org/embeddinggemma-300M-GGUF:Q8_0` | 0.33 GB | Embeddings for search |

- Use a context of 8192 tokens by default and let users change it per model.
- Keep one model in memory by default, unload it after five minutes without a request, and warn before a load that does not fit.

### Try it

- Send one request from the page and show the answer as it arrives.
- Show the time to the first token, the prompt speed and the generation speed as three numbers, never one blended "tokens per second".
  The prompt speed is bound by compute, while generation is bound by memory bandwidth.

### Done when

- On clean macOS, Linux and Windows systems with a container engine, a user goes from the first launch to a model answering a request from a container without a terminal.
- A downloaded model answers without a network.
- Without the key, and from another device on the network, the port gives nothing away.
- After Nookat quits no model stays in memory, and after a crash the next start cleans up.

## Notes

- Checked with b12853 on Apple silicon, with the Intel build under Rosetta, and on Linux ARM in a VM without a GPU: the key, download, pause, resume, answer, delete, and no model processes left after the router was killed.
  Not checked yet: a real Intel Mac, a GPU on Linux, and anything on Windows.
- The Linux ARM build needs glibc 2.38, so Ubuntu 24.04 or Debian 13, while Nookat itself runs on older systems.
- An open llama.cpp issue reports crashes of the router's models on Windows during long answers (ggml-org/llama.cpp#32580), with ROCm and other settings than ours.
- A newer llama.cpp has no Intel Mac build, so the next update has to build one or keep b12853 there.
- Out of scope: a chat with history, the history of model calls, CUDA and ROCm builds, models from Docker Hub, Compose's `models:` element, MLX, and a connection to Ollama.
- Alternatives considered:
  - `colima model` on `krunkit`: too slow and loses its data, as measured above, and it exists only on macOS.
  - Docker's `dmr` on the host: as fast as Ollama, but with the limits listed above.
  - Talk to Ollama: it is a separate install that Nookat does not manage.
