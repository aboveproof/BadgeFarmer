<div align="center">

# BadgeFarmer

**Equicord and Vencord userplugin for Discord's Game Time, Game Variety, and Streaming badges.**

[![Equicord userplugin](https://img.shields.io/badge/Equicord-userplugin-5865F2?logo=discord&logoColor=white)](https://github.com/Equicord/Equicord)
[![Vencord compatible](https://img.shields.io/badge/Vencord-userplugin-ED4245?logo=vencord&logoColor=white)](https://github.com/Vendicated/Vencord)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)

[What works right now](#what-works-right-now) · [Install](#install) · [Update or reinstall](#update-or-reinstall) · [Required settings](#required-settings) · [How to use each mode](#how-to-use-each-mode) · [Troubleshooting](#troubleshooting) · [Console script](#console-script) · [Badge tiers](#badge-tiers)

</div>

---

Read this page before opening an issue or DMing for help. You will find answers to common questions below.

## What works right now

Discord updates its badge backend often. Current status as of December 2026:

| Badge | Works? | Speed | Method |
| --- | --- | --- | --- |
| **Game Variety** (100 games) | Yes | ~4 seconds | Claims unused Windows games via `/science` (chronological `launch_game` + heartbeats). Live Idle rotation counts unique games too. |
| **Game Time** (5,000 hrs) | Yes | 1x real time | **Live idle** broadcasts live `Playing` presence (`LOCAL_ACTIVITY_UPDATE` + `RUNNING_GAMES_CHANGE`) and 5-minute real-time heartbeats (0% CPU). Supports pinning up to **5 custom games** or auto-rotating. |
| **Streaming** (5,000 hrs) | Yes | 1x real time | **Go live** in a voice channel with an alt watching (480p / 15 FPS low-power + 2-hour checkpoints). Discord verifies against live media servers. |
| **Dual-Track (Streaming + Game Time)** | Yes | 1x real time (2 badges at once) | Enable **Also idle a game while live** in the Streaming tab (or run **All three** in a voice channel) to earn **Streaming** and **Game Time** on the same clock. |
| **Instant `/science` Game Time** | Patched | N/A | Discord patched backdated `/science` Game Time bursts in Nov 2026. **Fast spread** / **Single game** remain for testing and Variety only. |
| **5x Concurrent Game Multiplication** | Patched / Deduped | 1x real time | Discord deduplicates overlapping game sessions to **1x wall-clock time** (5 games for 16h = ~16h Game Time, not 80h). Running 2–5 games still displays multiple titles and counts toward Variety. |
| **Account Age / Nitro** | No | N/A | Stored server-side from account creation / billing. Any tool claiming to spoof Account Age is fake. |

> [!IMPORTANT]
> Discord does **not** update profile badges right away. Expect a **24 to 48 hour** delay after farming before your profile badge tier changes.

## Platform support

- **Windows, Linux (including Fedora/Aurora/Arch/Ubuntu), macOS, Vesktop, and Equibop**: supported via Equicord or Vencord.
- **Desktop web browser (Chrome, Firefox, Edge)**: you cannot install userplugins in a normal browser without the extension, so use the standalone [console.js](#console-script) script in DevTools (`Ctrl+Shift+I` › Console).
- **Chromebook / iOS / Android**: not supported. Discord does not count mobile or console play toward these badges, and Equicord/Vencord userplugins do not run on mobile apps.

## Install

You need a local **Equicord** or **Vencord** dev build (`git`, `node`, and `pnpm` installed). Follow the Equicord or Vencord build guide first if you have never built from source.

```bash
cd src/userplugins
git clone https://github.com/aboveproof/BadgeFarmer.git
cd ../..
pnpm build
```

Then inject into Discord if this is your first build (`pnpm inject`), quit Discord from the system tray (closing the window leaves it running), reopen it, and enable **BadgeFarmer** under **User Settings › Plugins**.

### Opening the dashboard

- **Equicord**: click the shield/badge icon in Discord's top-right header bar, open the Equicord Toolbox menu, or go to **User Settings › Plugins › BadgeFarmer**.
- **Vencord**: go to **User Settings › Vencord › Plugins › BadgeFarmer**, or open **Open Badge Farmer** in `VencordToolbox`.

## Update or reinstall

### Quick update

Run this inside your Equicord or Vencord folder:

```bash
cd src/userplugins/BadgeFarmer
git pull
cd ../../..
pnpm build
```

Quit Discord from the system tray and reopen it.

### Clean delete and reinstall

If `git pull` errors out or you installed an old copy by hand:

```bash
# Windows (PowerShell)
Remove-Item -Recurse -Force src/userplugins/BadgeFarmer
git clone https://github.com/aboveproof/BadgeFarmer.git src/userplugins/BadgeFarmer
pnpm build
```

```bash
# Linux / macOS
rm -rf src/userplugins/BadgeFarmer
git clone https://github.com/aboveproof/BadgeFarmer.git src/userplugins/BadgeFarmer
pnpm build
```

Restart Discord after `pnpm build` finishes.

## Required settings

Check all four before starting a run. If any of these are wrong, Discord drops your hours:

1. **Data personalization**: **User Settings › Data & Privacy › Use data to personalize my Discord experience** must be **ON**. BadgeFarmer shows a red banner if this is off.
2. **Activity sharing (for Game Time)**: **User Settings › Activity Privacy › Share your detected activity with others** must be **ON**. BadgeFarmer shows a banner with a one-click **Enable sharing** button if this is off.
3. **Visible status (for Game Time)**: set your Discord status to **Online**, **Idle**, or **Do Not Disturb** (not **Invisible**). BadgeFarmer shows a **Go Online** button if you are Invisible.
4. **NoTrack (`Allow Badge Tracking`)**: open **Plugins › NoTrack** and make sure **Allow Badge Tracking** is **ON**, then reload Discord (`Ctrl+R`). Do **not** delete `noTrack.ts` (deleting core files breaks the build). BadgeFarmer has one-click **Enable in NoTrack** and **Reload** buttons if this is off.

## How to use each mode

### Your badge progress bar (top of dashboard)

Opening BadgeFarmer reads three sources so runs start from your real progress instead of zero:

1. **Discord badge directory & profile**: pulls exact hours and game counts from `BadgeDirectoryStore` (the same data shown in Discord's "Your badges" popup) and profile badge icons.
2. **PC game history**: reads `RunningGameStore.getGamesSeen(true)` to skip games Discord already saw on your PC.
3. **Local `DataStore` ledger**: saves live Game Time and Streaming progress every 24 seconds so multi-day runs resume right where you left off.

- **Sync profile** requests fresh profile badges. The timestamp only advances on a valid network response. Cached profiles and failed checks are labeled separately. This does not guarantee Discord has credited an activity.
- **Progress breakdown** separates profile data, manual values and local estimates. The bar and percentage use the final target. The text shows the gap to the next tier.
- **Activity history & backups** shows local checkpoints for today or the last 7, 30 or 90 UTC days, along with your active UTC streak, daily averages, and a compact activity chart. History starts after updating. It excludes manual edits and historical profile totals. Next-tier dates use up to 30 completed UTC days, starting with the first active day for that badge and counting inactive days. A dash means fewer than three active days or no usable estimate.
- **Copy summary** copies a plain-text summary of your current badge progress, percentages, streak, and next-tier estimates to the clipboard.
- **Back up** saves one snapshot per account on this device, including the local game IDs and history. Stop any running session first. Restoring replaces local progress and history. Resetting the cache leaves the snapshot intact. Choose **Delete backup** to remove it.
- **Export JSON** downloads a report with up to 90 days of activity, totals and baselines without account or game IDs. Reports cannot be imported as backups.
- **Türkçe panel** seçeneğini eklenti ayarlarından veya panel üstündeki **TR / EN** düğmesinden açabilirsin. Rozet adları, bazı dinamik mesajlar ve konsol çıktıları İngilizce kalır.
- **Set baseline**: lets you type manual starting hours/games if you played on another PC before Discord synced, or click **Reset local cache** to clear saved numbers.
- **Goal mode**: **Reach target** subtracts what you already have; **Add full amount on top** ignores your existing total and farms the full number you typed.
- **`+queued` pill**: shows hours/games sent by BadgeFarmer that have not appeared on your Discord profile yet (wait 24 to 48 hours for Discord's sync).

### 1. Game Time

- **Live idle (use this one)**: shows up to 5 verified Windows games as running on your Discord profile without installing or running any `.exe` files (0% CPU). Works on Windows, Linux, macOS, Vesktop, and Equibop by broadcasting Gateway `Playing` presence (`LOCAL_ACTIVITY_UPDATE` + `RUNNING_GAMES_CHANGE`) and 5-minute real-time heartbeats per game.
  - Leave the search box blank to auto-pick unused Windows games and rotate every 12 hours, or **search and pin up to 5 custom games** yourself (displayed as removable chips).
  - **Concurrent games (1–5)**: `1` is normal; you can show up to `5` games at once (either auto-picked or custom-pinned). Discord deduplicates overlapping playtime to **1x wall-clock time**. Running 5 games at once does not multiply Game Time hours, though each active slot sends heartbeats and counts toward Game Variety.
  - While running, the live card shows how many heartbeats have gone through and the accurate 1x ETA.
- **Fast spread / Single game**: kept for testing, but Discord patched instant `/science` Game Time in Nov 2026 so these move Game Variety at most. Use **Live idle** for Game Time.

### 2. Game Variety

- Pick your target (click the last green/blurple bar segment for **Universalist = 100 games**) and click **Start Variety**.
- Takes about 4 seconds. Skips games already seen on your PC and games claimed in prior runs.
- Wait 24 to 48 hours for Discord to update your profile badge.

### 3. Streaming

Discord verifies Streaming hours against live voice/media servers and requires at least one viewer watching your stream.

1. Join a normal voice channel in a private server (Stage channels do not work).
2. Under **Capture source**, pick a **single blank window** (like Notepad) instead of `Main screen` so you do not share your desktop.
3. Keep **Low-power 480p / 15 FPS** on (cuts GPU and upload load, then restores your normal quality on Stop or close).
4. Optional: turn on **2-hour checkpoints** to restart Go Live every 2 hours (avoids Discord's continuous stream cutoff; only checkpoints while a viewer is watching) and **Also idle a game while live** (with an optional custom game picker) so the same overnight hours count toward both **Game Time** and **Streaming** at once.
5. Click **Go live**.
6. Join the same voice channel on an **alt account** and watch your stream.
   - If your alt runs Equicord/Vencord with BadgeFarmer, click **Watch this call** on the alt (works even if the alt lacks Go Live permission in that channel).
   - If your alt is in a normal browser tab, click **Copy alt script** on your main, open DevTools (`Ctrl+Shift+I` › Console) on the alt tab, and paste it. It auto-joins your stream and keeps it unpaused 24/7 even in background tabs and across 2-hour checkpoints.

> [!WARNING]
> Leaving **Capture source** on `Main screen` broadcasts your entire monitor to anyone in the voice channel. Pick a single window or close private tabs before clicking **Go live**.

### 4. All three

Runs **Game Variety** first (~4 seconds to finish Universalist), then starts **Go Live + Live Game Time** together if you are in a voice channel (and continues into **Live Game Time** if Streaming finishes first), or starts **Live Game Time** if you are not in a voice channel.

## Troubleshooting

**I ran 5 concurrent games for 16 hours, BadgeFarmer showed 80 hours, and Discord only counted ~16 hours.**
Discord deduplicates overlapping game sessions to **1x wall-clock time** (you can only earn 1 hour of Game Time per real hour, regardless of how many games are open). Older versions of BadgeFarmer multiplied the local counter by the number of concurrent games. Update to the latest version: BadgeFarmer now tracks accurate **1x wall-clock time**, sends per-game heartbeats for all active slots, and lets you **pick up to 5 custom games** yourself. If your local counter was inflated by an older version, click **Set baseline › Reset local cache** and then **Sync profile**.

**My Game Variety went up (e.g. 100+ or 400+ games) but Game Time is still 0 hours.**
You ran **Fast spread** or an older version of the plugin. Discord patched instant `/science` Game Time in November 2026. Update to the latest version and use **Live idle** under the **Game Time** tab with Activity Sharing on and your status not set to Invisible.

**I ran it and my badge did not change yet.**
Discord syncs activity badges every **24 to 48 hours**. Waiting a day or two is normal. Click **Sync profile** inside BadgeFarmer after 24–48h to check your updated count.

**"Start Live Idle" or "Go live" is grayed out.**
Look at the text right next to the grayed-out button, it tells you the exact reason:
- `Enable badge tracking in NoTrack above`: click **Enable in NoTrack** and **Reload**.
- `Join a voice channel before starting`: join a regular voice channel first (not a Stage channel).
- `You lack permission to stream in this voice channel`: use your own private server where you have Stream permission.
- `Target reached`: your current hours already meet the target box. Click a higher tier bar segment or switch Goal mode to **Add full amount on top**.
- `Pick a game` (Single game tab): type a game name into the search box and click a result.

**NoTrack warning still shows even though "Allow Badge Tracking" is on.**
Update BadgeFarmer (`git pull` + `pnpm build` + full restart). Older builds had a bug that flagged `NoTrack` even when `Allow Badge Tracking` was enabled.

**Build failed on Vencord (`No matching export` / `@api/HeaderBar`).**
You are on an outdated commit. Update BadgeFarmer (`git pull` + `pnpm build`). Current `main` builds clean on both Vencord and Equicord.

**My stream pauses or stops counting while minimized / overnight.**
Make sure your alt watches the stream rather than sitting idle in the voice channel, and runs **Watch this call** or the **Copy alt script** snippet. Keep your PC from going to sleep (Windows **Power & sleep -> Never**).

**Will this get my account banned?**
Client mods and activity spoofing break Discord's Terms of Service. Use at your own risk, and test on an alt account if you do not want any risk on your main.

## Badge tiers

Click any segment on the tier bar in the dashboard to set your target to that tier. Green segments are unlocked; blurple segments are planned.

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

## Console script

If you do not use Equicord or Vencord, open Discord in a desktop browser or client, press `Ctrl+Shift+I` › **Console**, and paste [console.js](console.js):

```js
BadgeFarmer.progress();                            // Show current tiers, hours, and remaining milestones
BadgeFarmer.liveTime(20);                          // Live real-time Game Time idler (auto-rotates games, 1x wall-clock)
BadgeFarmer.liveTime(20, "Dota 2");                // Live real-time Game Time pinned to one game
BadgeFarmer.liveTime(20, ["Dota 2", "Rust"]);      // Live real-time Game Time pinned to up to 5 custom games
BadgeFarmer.variety(5, 100);                       // Claim remaining unique Windows games up to 100 (~4s)
BadgeFarmer.stream(20);                            // Resume low-power Go Live farm up to 20h
BadgeFarmer.watch();                               // Run on your alt to auto-watch and stay unpaused 24/7
BadgeFarmer.maxAll();                              // Finish Variety, then start Live Game Time
BadgeFarmer.setBaseline({ time: 640 });            // Optional manual baseline override
BadgeFarmer.resetProgress();                       // Clear local progress cache
BadgeFarmer.stop();                                // Stop active run, clear presence, restore stream settings
```

## Project layout

| File | Purpose |
| --- | --- |
| [index.tsx](index.tsx) | Cross-client plugin entry (Equicord HeaderBar + Vencord Toolbox), `UserSettingsAPI` dependency, unload cleanup |
| [badges.ts](badges.ts) | 30-tier badge catalog, Discord CDN icon hashes, badge directory & profile parser |
| [farmer.ts](farmer.ts) | Live Game Time idler (`LOCAL_ACTIVITY_UPDATE` + `RUNNING_GAMES_CHANGE`), `DataStore` ledger, `/science` runners, Go Live controller |
| [science.ts](science.ts) | Windows desktop `X-Super-Properties` builder, PE `executable_fingerprint` generator, `/science` batch and live heartbeat posters |
| [history.ts](history.ts) | UTC activity buckets and next-tier estimates. Run tests with `node --test tests/history.test.mjs` on Node 24 |
| [statistics.tsx](statistics.tsx) | Activity table, local backup controls and JSON report |
| [language.ts](language.ts) | English and Turkish dashboard selection |
| [vps/](vps/README.md) | Zero-dependency Node.js 22+ headless runner for Linux (`systemd`), Windows (PowerShell / Task Scheduler), and Docker |
| [ui.tsx](ui.tsx) | Progress cards, privacy & NoTrack fix banners, Live idle controls, tier bars, capture source picker |
| [styles.css](styles.css) | Theme-aware styles using Discord's CSS variables |
| [console.js](console.js) | Standalone DevTools console edition |

## Need help?

Check [Troubleshooting](#troubleshooting) before reaching out. If you run into a bug, open an issue on [GitHub](https://github.com/aboveproof/BadgeFarmer/issues) with your OS, client (Equicord or Vencord), and a screenshot.

If you add `@wkcp` on Discord, state your question or what you need in your first message. Include your OS, client, and a screenshot so I can answer in one reply.

## License

GPL-3.0. See [LICENSE](LICENSE).
