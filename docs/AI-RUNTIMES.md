# Inference runtimes and capacity

An administrator can schedule multiple model services from a single Continuum server. The browser remains a client. No GPU, model download or extra service is required. Existing connections have no runtime declaration and bypass this queue. The normal [routing policy](AI-ROUTING.md), spending, privacy and validation rules remain in force.

## Configure an existing endpoint

1. In **Administration → AI**, add or edit a local connection. Enter the service URL as seen by the server and the actual model ID. Set the per-request context and output limits to match the service. Verify streaming, JSON response support and cancellation on that service before assigning a role.
2. Enable **Schedule inference on shared hardware**. Replace the example values with measurements at full context. Use the same host label for every service sharing CPU and RAM and the same device label for services sharing a GPU. The labels are administrator-defined identifiers. Configuring them never probes hardware or moves a model.
3. Save the connection. In **AI routing**, approve the local destination where required and assign roles. Keep a model override only when its resource needs are covered. For different-sized models use separate connections.
4. Use **Inference queues → Refresh queues** during a synthetic run. The running count, pending count, oldest wait, previous wait, completed and failed counts are process-local. Health reflects the latest transport outcome. A fresh runtime is unknown until a call finishes. A successful transport says nothing about the correctness of its response. Check the service's own readiness endpoint separately.

### Values to enter

| Setting | Meaning |
| --- | --- |
| Host | Machine label such as `compute-a`. Shared CPU threads and RAM apply across all of its devices. |
| Device | `cpu` with zero VRAM, or a GPU label such as `gpu-0`. Use at most 40 lowercase letters, digits and hyphens. |
| Slots | Maximum concurrent requests to this connection, including all roles and model overrides. |
| RAM, threads, VRAM | Capacity available to Continuum after leaving headroom for the OS, app, runtime overhead and other workloads. VRAM applies per GPU. The smallest declared capacity wins when several declarations share a resource. |
| Resident weights | RAM and VRAM to reserve for **each** distinct model copy on this connection. Count the default and any separate role overrides. All enabled copies count even while idle. |
| Per-request RAM, VRAM, threads | Peak incremental workspace and key/value memory for one request at its configured maximum context plus CPU threads. Include memory for partial GPU offload. |

For example, with a GPU budget of 12,288 MiB and two resident copies of 4,096 MiB each, 4,096 MiB remains for active requests. A request using 3,072 MiB and another using 2,048 MiB must run in sequence. A second GPU can work independently within the shared host RAM and thread budget. A remote host has separate limits. The scheduler refuses settings that would prevent even one request from running alone. It uses the declared costs, so underestimation or external jobs can still exhaust a device.

The queue gives interactive work priority. After ten seconds an older background request competes in arrival order. When an aged request is waiting for capacity, younger jobs let that host drain. At 128 pending requests the gateway returns a retryable busy result. Waiting consumes the normal call timeout. No spending reservation or network request occurs until admission. The gateway checks for cancellation, revoked assignments and pauses again before sending. It holds the slot through transport backoff and releases it when the call exits. A process restart starts with no in-memory reservations. The existing durable call and turn recovery rules handle interrupted work.

Receipts for scheduled calls include `queueMs` within `totalMs`. A refusal before dispatch returns to the caller without adding a billed call. Runtime host labels, budgets and queue metrics never enter a prompt. For maintenance pause dispatch, drain running work, adjust the service and its declared budget, then resume. Disable scheduling on the connection to return to the earlier behavior. If the service fails, inspect its logs and recover the affected role explicitly. There is no automatic switch to a weaker model.

This scheduler coordinates one Continuum server. Other clients of the same runtime and independent Continuum deployments need separate capacity allocations. A backend that preallocates all context slots should include that allocation in the resident budget. For a service spanning multiple GPUs, dedicate a disjoint pool and budget its binding resource conservatively. The app cannot enforce device placement, force an upstream server to stop after cancellation, evict a loaded model or reserve hardware against unrelated processes.

## Optional offline llama.cpp sidecar

The [operator tool](../tools/ai-runtime.ts) verifies a local model and generates a separate Docker Compose JSON file. It never starts the service, installs software, contacts a registry or changes the standard stack. Use a dedicated Linux host or a suitable Linux container host. All inputs and output must be outside the checkout.

### Prepare and verify

Supply a trusted licensed single-file GGUF v2 or v3, its independently verified SHA-256 and a locally present Linux image pinned by repository digest. Review the image before use. The generated profile requires an image with `/app/llama-server`, curl, the listed switches and support for an unprivileged read-only filesystem. Confirm that the build supports the chosen CPU or GPU and drivers. Use a current Compose implementation with internal isolated bridges and GPU reservations where applicable. If any prerequisite is missing, keep the profile stopped.

Create an operator-owned `runtime.private.json` with the following shape. The example names and repeated digits are placeholders.

```json
{
    "name": "story-local",
    "image": "example.invalid/llama-server@sha256:1111111111111111111111111111111111111111111111111111111111111111",
    "weights": "/srv/models/example.gguf",
    "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
    "address": "172.30.41.2",
    "threads": 4,
    "slots": 1,
    "contextTokens": 8192,
    "ramMiB": 8192
}
```

* Choose an unused private /24 subnet per profile. The final octet must be 2 through 254. Each profile needs a distinct name.
* Omitting `gpu` requests CPU only. Add `"gpu": {"deviceId": "0", "layers": 16}` for a measured NVIDIA offload configuration and a matching image. The container receives one device. VRAM usage depends on the runtime and model. This declaration does not partition VRAM.
* The context is per slot. The generated server command requests the product of context and slots. The thread and memory limits apply to the entire container. Verify the effective per-slot context in the runtime's initialization output before use.
* Protect the input directory and weights against replacement. Grant UID 65534 read access to the model file only. Avoid giving it access to any application storage. The file is read-only in the container.

From the repository root with Node 24, run the first command for verification only. Supply a second path to emit a new file. The output contains host paths. Keep it private.

```sh
node tools/ai-runtime.ts /srv/private/runtime.private.json
node tools/ai-runtime.ts /srv/private/runtime.private.json /srv/private/compose.private.json
```

The tool checks the file header and hashes its bytes. It does not load tensors or certify a model, image or host. Verify the digest against the locally installed image and recheck model integrity before starting. The profile sets `pull_policy` to `never`. It disables the web interface, automatic context shifting and shared prompt caching. Keep private logs under controlled access.

### Operator deployment

After reviewing and authorizing the deployment, validate the generated configuration and explicitly opt into the inference profile.

```sh
docker compose -f /srv/private/compose.private.json --profile inference config --quiet
docker compose -f /srv/private/compose.private.json --profile inference up -d --pull never
docker compose -f /srv/private/compose.private.json --profile inference ps
```

The service has no published port. Its health check requests only the loopback `/health` endpoint. Wait for healthy status. Attach **only** the authorized Continuum server to the generated private network through its own deployment configuration. For this example add the following fragment to the server's existing network declarations. Preserve the required client ingress network and restrict its outbound traffic separately.

```yaml
services:
  server:
    networks: [default, inference]
networks:
  inference:
    external: true
    name: cn2-model-story-local
```

Use the OpenAI-compatible adapter with base URL `http://172.30.41.2:8080/v1` and model alias `story-local`. There is no auth token on this isolated link. Do not publish it, attach untrusted services or expose it to the LAN. Use an authenticated, protected endpoint for networked deployments. Disable the development mock only on the separately authorized server.

Verify network isolation on the target host before permitting private content. Confirm only the approved containers are members, no host port is mapped, DNS forwarding and outbound internet access are blocked, and direct access to other host services is denied. Enforce independent outbound filtering on both the inference runtime and the app for a fully isolated deployment. A private IP alone cannot guarantee the upstream never forwards requests. If these checks fail keep real inference disabled.

To roll back, pause and drain the relevant work, restore the prior routing and remove the server's attachment to this network. Use `docker compose -f /srv/private/compose.private.json --profile inference down` for the dedicated profile. The app's database, account settings and saves live outside this profile.

### Verification scope

Run `node --test apps/server/test/model-runtime.test.ts tools/test/ai-runtime.test.ts`. The tests use synthetic headers, a fake transport and isolated SQLite databases. They exercise validation, shared device budgets, independent hosts, priority, cancellation, transport loss, routing revocation, timeouts and generated deployment isolation. They do not verify a physical GPU, actual model quality, Docker compatibility or production egress.
