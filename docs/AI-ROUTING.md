# AI routing

In **Administration → AI connections → Set up routing**, an administrator can preview where each task will go. A change applies to every account on the installation. Existing saves, story settings and module versions remain unchanged.

## Choose a mode

| Mode | Destinations | Default behavior |
| --- | --- | --- |
| Existing assignments (`legacy`) | Enabled connections of either kind | Existing installations retain their selections. An absent or disabled role can use the default. |
| External only (`external`) | Enabled API connections | Unassigned tasks may use an API default. An explicitly blocked role stays unavailable. |
| Hybrid (`hybrid`) | Enabled APIs and approved local connections | Assign every desired task individually. The default is ignored. |
| Fully local (`local`) | Enabled, approved local connections only | Unassigned tasks may use an approved local default. An explicitly blocked role stays unavailable. |

The comparison tracker always needs its own assignment. A draft generator uses `create-campaign`. Narrated setup inside a preset and optional party narration use `narrate`. A story's routine checks use `review` and its tracker uses `extract`. In the three new modes a turn stops before writing if narration or an enabled tracker or review lacks a permitted route. Check each optional role in the preview too. Unassigned optional tasks such as character notes or summaries remain unavailable without a permitted default.

For example, to keep narration on an API and track locally, choose Hybrid, approve the private service, assign narration to the API, assign tracking to the private service and choose a reviewer. Assign any other desired tasks. Check the preview for unavailable entries. Apply routing. The gateway never selects a cheaper or smaller model to get past a wait, error or limit.

Pause AI and let outstanding calls finish before moving an installation between trust boundaries. Changes interrupt the next dispatch of an active turn. A request already sent cannot be recalled. A resumed job consults the current policy. Switching back to Existing assignments re-enables legacy defaults, including any external routes still configured.

## Private services

1. Start an inference service you control, with a supported adapter and a known model. Use a reachable private address from the app server. Loopback inside a container refers to that container. Use TLS with an appropriate certificate on shared networks.
2. Save it as a local connection. For Hybrid and Fully local, review and approve its displayed address separately. A change of address, adapter or connection kind revokes that approval. Deleting and recreating the same ID also requires reapproval.
3. Use a literal loopback, RFC 1918 IPv4 or unique-local IPv6 address. The server pins `localhost` to `127.0.0.1`. It rejects other DNS names for these routes, public IPs, link-local addresses, IPv4-mapped IPv6 addresses, redirects and Node's automatic outbound environment proxy. Inbound reverse proxies are independent.
4. Check the service itself. A private host can forward prompts, download a model, use a hosted backend or collect telemetry. For strict isolation, block outbound internet access for the app and inference hosts, control access to the local services and verify network logs with synthetic input. The scheduler controls admissions to a configured runtime. It cannot enforce what that runtime does internally.

Fully local also checks the destination of every operator-configured image and voice request. External messaging bridges and relays are independent forms of sharing. Disable them separately for an offline installation. Existing memory embeddings run in process. Any future network embedder must use the gateway and respect the viewer's scope.

## Protocol and recovery

An administrator reads `routing` and `routingRevision` from `GET /api/v2/admin/models`. Include both alongside the full assignment list in `PUT /api/v2/admin/models/assignments`. An example request for an already configured local service follows.

```json
{
  "routingRevision": 4,
  "routing": { "mode": "local", "local": ["studio-box"] },
  "assignments": [
    { "purpose": "*", "connectionId": "studio-box", "model": null }
  ]
}
```

The server saves the policy, approvals, assignments and revision together in the existing settings store. A stale or missing revision on a policy edit returns 409. Reload and review the current destinations before trying again. Older clients that submit only assignments leave the policy and approval list intact. Administrators must review routes after restoring a database. A backup can predate a restriction. Keep egress blocked until verified, especially before rollback to an older server without this policy.

The gateway checks the route before secret lookup, after waiting for runtime capacity and on every transport retry. Switching a connection or assignment invalidates the captured revision. The workflow cannot silently continue that generation on the new destination. A manual retry starts a new attempt. The existing story revision and command checks still control which effects can commit.

## Offline checks

With Node 24 first on PATH, run `node --test apps/server/test/routing.test.ts apps/server/test/gateway.test.ts apps/server/test/models.test.ts apps/server/test/model-runtime.test.ts`. These use local HTTP and synthetic doubles. They exercise approvals, address normalization, administrative access, restart, invalidation, wildcard denial, retries, redirects, queueing and comparison settings. They do not establish real runtime performance or prove host firewall configuration.
