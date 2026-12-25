/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
    buildConfig,
    buildStreamKey,
    generateExecutableFingerprint,
    loadLedger,
    normalizeDetectableGames,
    parseEnvFile,
    pickGames,
    recordHistory,
    saveLedger
} from "../vps/index.mjs";

test("parseEnvFile parses quotes, comments, and blank lines", () => {
    const parsed = parseEnvFile(`
        # comment
        DISCORD_TOKEN="abc.def.ghi"
        MODE='stream'
        GUILD_ID=123456
        EMPTY=
    `);
    assert.equal(parsed.DISCORD_TOKEN, "abc.def.ghi");
    assert.equal(parsed.MODE, "stream");
    assert.equal(parsed.GUILD_ID, "123456");
    assert.equal(parsed.EMPTY, "");
});

test("buildConfig clamps limits, merges cookies, and respects CLI overrides", () => {
    const cfg = buildConfig(
        {
            DISCORD_TOKEN: "tok",
            WATCHER_TOKEN: "alt",
            MODE: "live",
            STATUS: "invisible",
            CONCURRENT_GAMES: "99",
            GAMES: "Dota 2, Rust, Counter-Strike 2, Apex Legends, Valorant, ExtraGame",
            GUILD_ID: "111",
            CHANNEL_ID: "222",
            CF_CLEARANCE: "xyz123"
        },
        ["--mode", "stream"]
    );
    assert.equal(cfg.mode, "stream");
    assert.equal(cfg.status, "online");
    assert.equal(cfg.concurrentGames, 5);
    assert.equal(cfg.games.length, 5);
    assert.equal(cfg.cookie, "cf_clearance=xyz123");
    assert.equal(buildStreamKey(cfg.guildId, cfg.channelId, "333"), "guild:111:222:333");
});

test("generateExecutableFingerprint is deterministic and 146 bytes decoded", () => {
    const game = { id: "356875221078704128", name: "Dota 2", exeName: "game/bin/win64/dota2.exe" };
    const fp1 = generateExecutableFingerprint("1234567890", game);
    const fp2 = generateExecutableFingerprint("1234567890", game);
    assert.equal(fp1, fp2);
    assert.equal(Buffer.from(fp1, "base64").length, 146);
});

test("normalizeDetectableGames filters non-win32 and picks non-launcher executables", () => {
    const games = normalizeDetectableGames([
        { id: "100", name: "MacOnly", executables: [{ os: "darwin", name: "mac.app" }] },
        {
            id: "200",
            name: "WinGame",
            executables: [
                { os: "win32", name: "launcher.exe", is_launcher: true },
                { os: "win32", name: ">bin/game.exe", is_launcher: false }
            ]
        }
    ]);
    assert.equal(games.length, 1);
    assert.equal(games[0].id, "200");
    assert.equal(games[0].exeName, "bin/game.exe");
    assert.equal(games[0].isLauncher, false);
});

test("pickGames matches pinned names/IDs and skips excluded IDs when auto-picking", () => {
    const catalogue = [
        { id: "1", name: "Dota 2", exeName: "dota2.exe", isLauncher: false },
        { id: "2", name: "Rust", exeName: "rust.exe", isLauncher: false },
        { id: "3", name: "Terraria", exeName: "terraria.exe", isLauncher: false }
    ];
    const pinned = pickGames(catalogue, { pinned: ["rust", "1"] });
    assert.deepEqual(pinned.map(g => g.id), ["2", "1"]);

    const auto = pickGames(catalogue, { count: 1, excludeIds: new Set(["1", "2"]) });
    assert.deepEqual(auto.map(g => g.id), ["3"]);
});

test("ledger save/load persists history and claimed game IDs atomically", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-vps-"));
    try {
        const ledger = loadLedger(dir, "42");
        assert.equal(ledger.liveGameMs, 0);
        ledger.liveGameMs = 7_200_000;
        ledger.claimedGameIds.push("100", "200");
        ledger.varietyGames = 2;
        recordHistory(ledger.history, "time", 3_600_000, Date.parse("2026-12-25T12:00:00Z"));
        saveLedger(dir, "42", ledger);

        const reloaded = loadLedger(dir, "42");
        assert.equal(reloaded.liveGameMs, 7_200_000);
        assert.deepEqual(reloaded.claimedGameIds, ["100", "200"]);
        assert.equal(reloaded.history["2026-12-25"].time, 3_600_000);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
