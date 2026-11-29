<div align="center">

# BadgeFarmer

**Earn Discord's activity badges without installing games or babysitting streams.**

[![Equicord userplugin](https://img.shields.io/badge/Equicord-userplugin-5865F2?logo=discord&logoColor=white)](https://github.com/Equicord/Equicord)
[![Vencord compatible](https://img.shields.io/badge/Vencord-userplugin-ED4245?logo=vencord&logoColor=white)](https://github.com/Vendicated/Vencord)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)

[Install](#install) · [Progress detection](#progress-detection) · [Requirements](#requirements) · [Modes](#modes) · [Badge tiers](#badge-tiers) · [Architecture](#architecture) · [Console script](#console-script) · [FAQ](#faq)

</div>

---

Discord tracks three evolving activity badges: **Game Time**, **Game Variety**, and **Streaming**. Top tiers require 5,000 hours played, 100 unique games, and 5,000 hours streamed.

BadgeFarmer reads your exact hours and games from Discord's badge directory and profile, subtracts progress you already hold so nothing gets double-farmed, claims missing **Game Variety** titles in seconds, earns verified **Game Time** through live `RunningGameStore` presence (plus non-overlapping `/science` sessions with PE fingerprints), and runs a resumable low-power Go Live broadcast with an alt viewer helper for **Streaming**. It builds without changes on **Equicord** and **Vencord** across Windows, macOS, Linux, Vesktop, and Equibop.

## Install

Clone the repository into your Equicord or Vencord `src/userplugins` directory and rebuild:

```bash
cd src/userplugins
git clone https://github.com/aboveproof/BadgeFarmer.git
cd ../..
pnpm build
```

Inject if needed (`pnpm inject` on Vencord or Equicord), restart Discord, and turn on **BadgeFarmer** under **User Settings › Plugins**.

### Opening the dashboard

- **Equicord**: click the badge icon in Discord's top-right header bar, open the Equicord Toolbox menu, or visit **Settings › Plugins › BadgeFarmer**.
- **Vencord**: open **Settings › Vencord › Plugins › BadgeFarmer** (or pick **Open Badge Farmer** inside `VencordToolbox`).

## Progress detection

Opening the dashboard syncs three sources so runs resume from your real progress instead of zero:

1. **Discord badge directory & profile**: reads exact `info_label` totals from `BadgeDirectoryStore` (such as `"10,065 hours of games played"` or `"640 games played"`) and matches all 30 official tier icons from `GET /users/{id}/profile`.
2. **Local client history**: reads `RunningGameStore.getGamesSeen(true)` to count verified Windows games Discord saw you play on this PC and skips them during Variety and auto-rotating Game Time runs.
3. **Per-account `DataStore` ledger**: saves verified Live Game Time and Streaming milliseconds every 24 seconds so multi-day runs resume where you stopped, while tracking `/science` burst hours in a separate `+queued` badge until Discord's 24 to 48 hour sync confirms them.

Click **Set baseline** on the progress card to set manual floor overrides, or switch **Goal mode** between **Reach target** and **Add full amount on top**.

## Requirements

Check these settings before starting a run:

1. **Data personalization**: turn on **Use data to personalize my Discord experience** under **User Settings › Data & Privacy**. BadgeFarmer checks `ConsentStore` and warns if personalization is off.
2. **Activity sharing & visible status (for Game Time)**: turn on **Share your detected activity with others** under **User Settings › Activity Privacy**, and set your Discord status to **Online**, **Idle**, or **Do Not Disturb** (not **Invisible**). Discord skips Game Time while your game activity is hidden. BadgeFarmer detects both settings and provides one-click **Enable sharing** and **Go Online** buttons.
3. **NoTrack (`Allow badge tracking`)**: Discord's native Game Time and Streaming trackers emit `launch_game`, `running_game_heartbeat`, `media_session_joined`, `video_stream_started`, and `video_stream_ended` through client telemetry. If `NoTrack` has **Allow badge tracking** off, BadgeFarmer shows one-click **Enable in NoTrack** and **Reload** buttons.
4. **Voice channel + viewer (for Streaming)**: join a regular voice channel on Discord desktop (Stage channels do not support Go Live) where you hold Stream permission, and keep at least one other account watching your stream.

## Modes

| Mode | Action | Pace |
| --- | --- | --- |
| **Game Time · Live idle** | Shows a Windows game as running in Discord so real playtime counts while the app stays open (no `.exe` files needed). | Real time |
| **Game Time · Fast spread** | Sends 2-hour `/science` sessions across unused Windows games. | Seconds |
| **Variety** | Claims missing unique Windows games from Discord's catalog while skipping PC-detected and prior games. Universalist needs 100. | About 4 seconds |
| **Streaming** | Resumes from your saved hours with SFU unpause keepalive, 30s voice reconnect recovery, and alt auto-watch. Phenomenon needs 5,000h. | Verified live time |
| **All three** | Claims missing Variety games and queues Game Time sessions first, then transitions into Go Live Streaming (when in a voice channel) or Live Game Time. | Automated |

### Game Time modes

Discord cross-checks Game Time against active `Playing` presence, Activity Privacy settings, and per-day game caps (~24 hours per title per day). BadgeFarmer provides three options in the **Game Time** tab:

- **Live idle (Verified, default)**: injects virtual Windows game entries into `RunningGameStore` via `RUNNING_GAMES_CHANGE` (preserving any real game you open), guards against OS process-scanner overwrites, rotates fresh catalog titles every 12 hours (or pins one game you choose), supports 1 to 5 concurrent games, and emits real-time fallback heartbeats on web, Linux, Vesktop, and Equibop where Discord's C++ process observer does not run.
- **Fast burst (Spread)**: distributes non-overlapping 2-hour `/science` sessions across unused `win32` games with deterministic 146-byte PE `executable_fingerprint` digests and matched timestamps, tracking unconfirmed hours in the `+queued` badge until Discord syncs.
- **Single game**: queues non-overlapping `/science` sessions on one chosen game and tracks hours queued on that title today (UTC).

### Streaming

Discord validates Streaming hours against active WebRTC media sessions on its Selective Forwarding Unit (SFU) servers alongside client telemetry events and an active viewer.

BadgeFarmer prevents the failure modes that stall live Go Live sessions:

- **Active SFU unpause keepalive**: dispatches `STREAM_SET_PAUSED` (`paused: false`) on each tick so minimizing Discord, sharing a background window, or locking your screen does not pause RTP transmission (`op: 22`).
- **Overnight voice reconnect grace**: waits up to 30 seconds for Discord to finish reconnecting during brief network drops before stopping a live stream run, saving accumulated viewer time every 24 seconds.
- **Low-power 480p / 15 FPS mode** (on by default): switches `ApplicationStreamingSettingsStore` to `480p @ 15 FPS` with audio off and local preview disabled (~90% less GPU and upload load), then restores your prior stream quality on Stop or client close.
- **Optional 2-hour checkpoints**: restarts Go Live every 2 hours to flush `video_stream_ended` and avoid Discord's ~10-hour continuous stream cap when paired with alt auto-watch.
- **Also idle a game while live**: optional toggle on the Streaming tab (and enabled in All three) that holds a game in `RunningGameStore` while you stream so overnight sessions count toward both Game Time and Streaming.
- **Alt viewer auto-watch**: click **Watch this call** on a second Equicord or Vencord client, or click **Copy alt script** and paste it into an unmodded browser tab's DevTools console.
- **Themed capture source picker**: select a single blank window instead of your main monitor so you do not broadcast your desktop.

> [!WARNING]
> Leaving **Capture source** on `Main screen` shares your full monitor with participants in the voice channel. Pick a single window or close private tabs before clicking **Go live**.

## Badge tiers

Each badge progresses through 10 tiers. Earned tiers light up green on the tier bar, planned tiers light up blurple, and clicking any segment sets your target input to that tier.

| Tier | Game Time (hours) | Game Variety (games) | Streaming (hours) |
| --- | --- | --- | --- |
| 1 | Casual (1) | Sampler (2) | Newcomer (1) |
| 2 | Recreational (5) | Dabbler (5) | Fledgling (5) |
| 3 | Dedicated (20) | Enthusiast (10) | Breakout (20) |
| 4 | Committed (75) | Ranger (15) | Standout (75) |
| 5 | Serious (150) | Explorer (20) | Trendsetter (150) |
| 6 | Devoted (300) | Adventurer (30) | Headliner (300) |
| 7 | Seasoned (500) | Voyager (40) | Star (500) |
| 8 | Ironclad (1,000) | Maverick (60) | Sensation (1,000) |
| 9 | Unshakeable (2,000) | Polymath (80) | Visionary (2,000) |
| 10 | Eternal (5,000) | Universalist (100) | Phenomenon (5,000) |

## Architecture

1. **Native `RUNNING_GAMES_CHANGE` presence**: constructs complete `RunningGame` entries (`distributor: "steam"`, `win32` install paths, PE fingerprints) and dispatches `RUNNING_GAMES_CHANGE` while preserving real running games and re-attaching virtual entries if Discord's native process observer refreshes.
2. **Desktop `X-Super-Properties` sync**: builds a Base64 Windows `Discord Client` `X-Super-Properties` header (`os: "Windows"`, `browser: "Discord Client"`, `has_client_mods: false`) paired with matching `launch_signature` and `client_heartbeat_session_id` values across `fetch` requests on the active Discord origin.
3. **Catalog & PE fingerprint synthesis**: reads `GameStore.games` in memory first, filters against `GameStore`'s executable blocklist, falls back to `/applications/detectable` and `cdn.discordapp.com/detectables/games.json`, and synthesizes a deterministic 146-byte XOR-masked PE `executable_fingerprint` per `(userId, game)` when `RunningGameStore` has no cached binary digest.

### Project layout

| File | Responsibility |
| --- | --- |
| [index.tsx](index.tsx) | Cross-client plugin entry (Equicord HeaderBar + Vencord Toolbox), `UserSettingsAPI` dependency, lifecycle cleanup |
| [badges.ts](badges.ts) | Official 30-tier catalog, Discord CDN icon hashes, and badge directory + profile parser |
| [farmer.ts](farmer.ts) | Live `RunningGameStore` idler, `DataStore` progress ledger, Activity Privacy checks, `/science` runners, Go Live controller |
| [science.ts](science.ts) | Desktop `X-Super-Properties` builder, PE `executable_fingerprint` generator, `/science` batch and live heartbeat posters |
| [ui.tsx](ui.tsx) | 3-track progress cards, Activity Privacy & NoTrack fix banners, Live Idle controls, tier meters, source picker |
| [styles.css](styles.css) | Theme-aware styles using Discord's CSS variables for dark and light themes |
| [console.js](console.js) | Standalone DevTools script with `.progress()`, `.liveTime()`, `.gameTime()`, `.variety()`, `.stream()`, and `.watch()` |

## Console script

If you do not run Equicord or Vencord, paste [console.js](console.js) into Discord's DevTools console (`Ctrl+Shift+I` › Console):

```js
BadgeFarmer.progress();                 // Inspect current badge tiers, hours, and remaining milestones
BadgeFarmer.liveTime(20);               // Verified real-time RunningGameStore presence idler
BadgeFarmer.liveTime(20, "Dota 2");     // Verified real-time idle pinned to one game
BadgeFarmer.gameTime(5000, 2);          // Fast /science spread across unused Windows games
BadgeFarmer.variety(5, 100);            // Claim remaining unique Windows games up to 100
BadgeFarmer.stream(20);                 // Resume low-power Go Live farm up to 20h
BadgeFarmer.watch();                    // Run on your alt to auto-watch and stay unpaused 24/7
BadgeFarmer.maxAll();                   // Claim Variety, queue Fast Burst, and start Live Game Time
BadgeFarmer.setBaseline({ time: 640 }); // Optional manual baseline override
BadgeFarmer.stop();                     // Stop active run, clear game presence, and restore stream settings
```

## FAQ

**Badge update schedule**
Discord updates activity badges every 24 to 48 hours. Click **Sync profile** on the progress overview to inspect your latest server totals.

**Game Time stuck at zero**
Check three things in the **Game Time** tab: turn on **Share your detected activity with others** under **Activity Privacy**, switch your Discord status away from **Invisible**, and run **Live idle (Verified)** with **Allow badge tracking** enabled in `NoTrack`.

**Detection and Terms of Service**
Client mods violate Discord's Terms of Service, and spoofing activity telemetry carries more risk than visual tweaks. Test on a secondary account if you want zero risk to your main profile.

## Credits

Built on research from the Discord modding community for Equicord and Vencord.

## License

GPL-3.0. See [LICENSE](LICENSE).
