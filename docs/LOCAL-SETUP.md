# Run Continuum locally

[Documentation](README.md) · [First story](PLAY.md) · [Recovery](RECOVERY.md)

Choose **one** installation below. Both serve the web app on this computer at <http://127.0.0.1:5280/>. They use separate storage. Switching methods will show a different set of accounts and stories.

Install Git and use a terminal. Download the source once, or open a terminal at the root of an existing checkout.

```sh
git clone https://github.com/mesothelioma-commits/continuum-2.git
cd continuum-2
```

Use a fresh data directory for your first run. The first account administers the installation. Choose a unique password of at least 10 characters. The examples name this account `owner`. Keep the data outside the checkout.

## Node.js

Use [Node.js 24.24.0](../.node-version) and npm 11.21.3 to match the project. The [manifest](../package.json) accepts Node 24 from 24.11.0 onward. Check your versions, install locked dependencies and build the browser app.

```sh
node --version
npm --version
npm ci --ignore-scripts
npm run -w @cn2/web build
```

The build writes `apps/web/dist`. Run the block for your shell in the same terminal. The administrator command reads one line from standard input. The prompt hides your password.

### Bash

```bash
export CN2_DATA_DIR="$HOME/continuum-2-data"
read -rs -p 'New password: ' password
printf '\n'
printf '%s\n' "$password" | node apps/server/src/admin.ts create-account owner
unset password
```

### PowerShell 7.1 or later

```powershell
$env:CN2_DATA_DIR = Join-Path $HOME 'continuum-2-data'
Read-Host 'New password' -MaskInput | node apps/server/src/admin.ts create-account owner
```

### Start the server

After you see `created account owner` and an ID, run the following in the same shell.

```sh
node apps/server/src/main.ts
```

Leave the terminal open. Stop the server with Ctrl+C. For subsequent starts, set the same `CN2_DATA_DIR` again in each new terminal and run only the server command. Rebuild the web app after updating client code.

## Docker Compose

Use a running Docker engine with Compose and a Bash terminal. The [development stack](../compose.yaml) builds its own Node runtime, enables the mock provider and stores data in the `cn2-data` volume mounted at `/data`.

```bash
docker compose up --build -d
docker compose ps
```

Once the server is healthy, create the account once inside the container.

```bash
read -rs -p 'New password: ' password
printf '\n'
printf '%s\n' "$password" | docker compose exec -T server node apps/server/src/admin.ts create-account owner
unset password
```

Use `docker compose stop` to stop and `docker compose start` to resume. Removing the volume deletes the accounts, stories and backups stored there.

## Check the installation

1. Open [readiness](http://127.0.0.1:5280/health/ready). Look for `"status":"ok"` and a storage check.
2. Open [Home](http://127.0.0.1:5280/), sign in as `owner` and [try the practice story](PLAY.md#try-a-turn-without-ai).
3. For more players, create accounts under **Administration**. Keep this setup local. Read the [deployment plan](DEPLOYMENT.md) before planning remote access.

## Connect a narrator

Optional. A configured provider can receive story context and charge for calls. Spending limits are off by default. Keep practice play separate from paid testing.

1. As administrator, open **Administration → AI → Add a connection**. Choose an OpenAI-compatible endpoint, Anthropic or Ollama.
2. Enter the service address reachable from the server, the model, its limits and any required key. In a container, loopback refers to that container. Save the connection.
3. Under **Which does the work**, select the connection for **Everything** or set individual assignments. For explicit external, hybrid or fully local operation, open **Set up routing** and [review each destination](AI-ROUTING.md). Local servers can optionally [share capacity](AI-RUNTIMES.md). Review spending limits before sending a normal turn.
4. In an ordinary story, send a short action. Read the reply and inspect **To review** for proposed changes that need a decision.

Protect `model-keys.json` in the data directory separately from [database snapshots](RECOVERY.md). Configure [media and delivery services](OPTIONAL-INTEGRATIONS.md) separately.

## Server settings

Set environment variables before starting Node. Unknown `CN2_` settings cause startup to fail. See the [configuration schema](../apps/server/src/config.ts) for bounds and accepted values.

| Setting | Default and use |
| --- | --- |
| `CN2_DATA_DIR` | Required absolute path for SQLite, backups and provider keys |
| `CN2_LISTEN_HOST`, `CN2_PORT` | Direct Node starts on `127.0.0.1`, port `5280` |
| `CN2_WEB_ROOT` | Built web directory. Overrides must be absolute |
| `CN2_LOG_LEVEL`, `CN2_SESSION_DAYS` | `info` and 30 days |
| `CN2_MOCK_PROVIDER`, `CN2_MOCK_TOKEN_MS` | `false` and 30 ms. Practice works independently |
| `CN2_INTEGRATIONS_FILE` | Unset. Supply an absolute path for optional services |
| `CN2_TRUST_PROXY`, `CN2_PUBLIC_ORIGIN` | `false` and unset. Leave unchanged for local use |

## Troubleshooting

- **Wrong Node version or missing workspace packages** — Check `node --version` in the terminal running the server. Repeat the install and build at the repository root.
- **Port in use (`EADDRINUSE`)** — For Node, set `export CN2_PORT=35281` in Bash or `$env:CN2_PORT = '35281'` in PowerShell before starting. Use that port in both browser links. For Compose, check the host port mapping.
- **Ready but no interface** — Check that `apps/web/dist/index.html` exists and rebuild the client. Check any web root override.
- **Missing stories or failed sign-in** — Check the data path or volume first. An existing account needs no second creation. To reset a password, use the same hidden prompt above with `set-password` in place of `create-account` and the correct name. This ends that account’s sessions.
- **Backup warning** — Check free space, write access and hard link support. Verify a fresh manual backup before upgrading. See [recovery](RECOVERY.md).
- **Interrupted turn or missing controls** — [Recover the draft or reopen with standard settings](PLAY.md#recover-an-interrupted-turn).

Still stuck? [Prepare a problem report](../CONTRIBUTING.md#report-a-problem).
