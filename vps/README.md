# BadgeFarmer Headless / VPS Runner

Zero-dependency Node.js 22+ runner for 24/7 farming on **Linux**, **Windows**, **Docker**, and **systemd**.

## Features

- **Live Game Time (`MODE=live`)**: Connects to the Discord Gateway with Windows desktop properties, broadcasts live Playing presence for 1–5 detectable games, sends 5-minute `/science` heartbeats with deterministic PE `executable_fingerprint`s, rotates games automatically (or pins your chosen titles), and persists progress to disk.
- **Game Variety (`MODE=variety`)**: Claims unused Windows games via `/science` up to `VARIETY_TARGET` (default `100`).
- **Streaming + Alt Watcher (`MODE=stream`)**: Joins the configured `GUILD_ID` + `CHANNEL_ID` voice channel, creates a Go Live stream, optionally connects a second `WATCHER_TOKEN` account to watch the stream, sends `STREAM_PING` keepalives and optional checkpoints, and can co-idle a game (`CO_IDLE_GAME=true`).
  > **Note on Streaming credit**: Headless mode handles Gateway VC join, `STREAM_CREATE`, and `STREAM_WATCH` signaling. Discord's media servers verify real WebRTC video frames for Streaming badge hours—Game Time and Variety work fully headlessly on a VPS, while Streaming hours may still require a desktop client if Discord does not credit Gateway-only streams on your account.
- **All-in-one (`MODE=all`)**: Finishes missing Game Variety first, then runs Streaming + Live Game Time (if `GUILD_ID` and `CHANNEL_ID` are set) or Live Game Time.
- **Graceful shutdown**: Flushes final `running_game_heartbeat` events, leaves VC / ends stream, and saves the JSON ledger atomically on `SIGINT`/`SIGTERM`.

---

## 1. Docker (Linux & Windows)

```bash
cd vps
cp .env.example .env
# Edit .env and set DISCORD_TOKEN (and optionally GUILD_ID, CHANNEL_ID, WATCHER_TOKEN)
docker compose up -d --build
docker compose logs -f
```

Stop cleanly:

```bash
docker compose down
```

## 2. Linux (`systemd`)

Requires Node.js 22+.

```bash
cd vps
sudo bash systemd/install.sh
sudo nano /opt/badgefarmer/.env
sudo systemctl start badgefarmer
sudo journalctl -u badgefarmer -f
```

Manage the service:

```bash
sudo systemctl status badgefarmer
sudo systemctl restart badgefarmer
sudo systemctl stop badgefarmer
```

## 3. Windows (PowerShell & Task Scheduler)

Requires Node.js 22+.

Run directly in PowerShell:

```powershell
cd vps
Copy-Item .env.example .env
notepad .env
.\windows\run.ps1
```

Install as a 24/7 background Windows Scheduled Task (auto-starts at logon and restarts on failure):

```powershell
cd vps
.\windows\install-task.ps1
Start-ScheduledTask -TaskName BadgeFarmerVPS
```

Remove the Scheduled Task:

```powershell
.\windows\install-task.ps1 -Uninstall
```

## CLI Options

```bash
node index.mjs --help
node index.mjs --status          # Verify token and print saved ledger totals
node index.mjs --mode variety    # Override MODE from .env
```

## Environment Variables

See [`.env.example`](.env.example) for the full list. Key variables:

| Variable | Default | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | *(required)* | Main Discord user token |
| `MODE` | `live` | `live`, `variety`, `stream`, or `all` |
| `STATUS` | `online` | `online`, `idle`, or `dnd` |
| `GAMES` | *(auto)* | Comma-separated game names or IDs to pin (up to 5) |
| `CONCURRENT_GAMES` | `1` | Number of concurrent auto-picked games (`1`–`5`) |
| `TARGET_HOURS` | `5000` | Game Time target in hours (`0` = run 24/7) |
| `GUILD_ID` / `CHANNEL_ID` | *(empty)* | Target server & voice channel for `stream` / `all` |
| `WATCHER_TOKEN` | *(empty)* | Optional alt token to auto-join and watch the stream |
| `DISCORD_COOKIE` / `CF_CLEARANCE` | *(empty)* | Optional cookie header if your VPS IP requires it |
| `DATA_DIR` | `./data` | Persistent ledger folder (`/data` in Docker) |
