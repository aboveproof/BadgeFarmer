# BadgeFarmer Headless / VPS Runner

Zero-dependency Node.js 22+ runner for 24/7 farming on **Linux**, **Windows**, **Docker**, and **systemd**.

## Features

- **Live Game Time (`MODE=live`)**: Connects to the Discord Gateway with Windows desktop properties, broadcasts live Playing presence for 1–5 detectable games, sends 5-minute `/science` heartbeats with deterministic PE `executable_fingerprint` values, rotates games on a schedule (or pins your chosen titles), and saves progress to disk.
- **Game Variety (`MODE=variety`)**: Claims unused Windows games via `/science` up to `VARIETY_TARGET` (default `100`).
- **Streaming + Alt Watcher (`MODE=stream`)**: Joins the configured `GUILD_ID` + `CHANNEL_ID` voice channel, creates a Go Live stream, connects a second `WATCHER_TOKEN` account when provided, sends `STREAM_PING` keepalives and checkpoints, and can co-idle a game (`CO_IDLE_GAME=true`).
  > **Streaming credit note**: Headless mode sends Gateway VC join, `STREAM_CREATE`, and `STREAM_WATCH` events. Discord media servers verify WebRTC video frames for Streaming badge hours. Game Time and Variety run headless on a VPS, while Streaming hours may need a desktop client if Discord ignores Gateway-only streams on your account.
- **All-in-one (`MODE=all`)**: Finishes missing Game Variety first, then runs Streaming + Live Game Time (when `GUILD_ID` and `CHANNEL_ID` are set) or Live Game Time.
- **Safe shutdown**: Flushes final `running_game_heartbeat` events, leaves VC, ends the stream, and writes the JSON ledger via temp file + rename on `SIGINT`/`SIGTERM`.

---

## 1. Docker (Linux & Windows)

```bash
cd vps
cp .env.example .env
# Edit .env and set DISCORD_TOKEN (plus GUILD_ID, CHANNEL_ID, WATCHER_TOKEN if using stream mode)
docker compose up -d --build
docker compose logs -f
```

Stop the container:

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

Run in PowerShell:

```powershell
cd vps
Copy-Item .env.example .env
notepad .env
.\windows\run.ps1
```

Install as a 24/7 background Windows Scheduled Task (starts at logon and restarts on failure):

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

See [`.env.example`](.env.example) for the full list:

| Variable | Default | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | *(required)* | Main Discord user token |
| `MODE` | `live` | `live`, `variety`, `stream`, or `all` |
| `STATUS` | `online` | `online`, `idle`, or `dnd` |
| `GAMES` | *(auto)* | Comma-separated game names or IDs to pin (up to 5) |
| `CONCURRENT_GAMES` | `1` | Concurrent auto-picked games (`1`–`5`) |
| `TARGET_HOURS` | `5000` | Game Time target in hours (`0` = run 24/7) |
| `GUILD_ID` / `CHANNEL_ID` | *(empty)* | Target server and voice channel for `stream` / `all` |
| `WATCHER_TOKEN` | *(empty)* | Alt token to join the VC and watch the stream |
| `DISCORD_COOKIE` / `CF_CLEARANCE` | *(empty)* | Cookie header if your VPS IP requires one |
| `DATA_DIR` | `./data` | Persistent ledger folder (`/data` in Docker) |
