/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import assert from "node:assert/strict";
import test from "node:test";

import { parseAllUserBadges, reachedTierIndex, STREAM_TIERS, TIME_TIERS, VARIETY_TIERS } from "../badges.ts";
import { activityStreak, dailyAverage, DAY, estimatedDate, readHistory, record, summarize } from "../history.ts";
import { isTurkish, setLanguagePersistHandler, setTurkish, t, toggleTurkish, watchLanguage } from "../language.ts";

const now = Date.parse("2026-12-24T15:00:00Z");
const hour = 3_600_000;

test("user flow: toggling Turkish notifies subscribers, persists, and cleans up on unsubscribe", () => {
    setTurkish(false);
    let notifications = 0;
    const persisted = [];
    setLanguagePersistHandler(value => persisted.push(value));
    const unsub = watchLanguage(() => { notifications++; });

    assert.equal(isTurkish(), false);
    assert.equal(t("Sync profile", "Profili eşitle"), "Sync profile");

    assert.equal(toggleTurkish(), true);
    assert.equal(isTurkish(), true);
    assert.equal(t("Sync profile", "Profili eşitle"), "Profili eşitle");
    assert.equal(notifications, 1);
    assert.deepEqual(persisted, [true]);

    // Setting the same value is a no-op.
    setTurkish(true);
    assert.equal(notifications, 1);

    // Unsubscribing stops future updates.
    unsub();
    assert.equal(toggleTurkish(), false);
    assert.equal(notifications, 1);
    assert.deepEqual(persisted, [true, false]);

    setLanguagePersistHandler(null);
});

test("user flow: multi-day farming session updates history, streak, daily pace, and next-tier ETA", () => {
    const history = {};
    // Simulate a user farming 2h Game Time + 1h Streaming over 4 completed days with 1 day off, plus 5 new games.
    for (const daysAgo of [1, 2, 3, 5]) {
        record(history, "time", 2 * hour, now - daysAgo * DAY);
        record(history, "stream", 1 * hour, now - daysAgo * DAY);
    }
    record(history, "variety", 5, now - DAY);
    record(history, "variety", 3, now - 2 * DAY);
    record(history, "variety", 2, now - 3 * DAY);

    // Reloading from DataStore via readHistory preserves all valid entries.
    const reloaded = readHistory(JSON.parse(JSON.stringify(history)), now);
    const week = summarize(reloaded, 7, now);
    assert.equal(week.total.time, 8);
    assert.equal(week.total.stream, 4);
    assert.equal(week.total.variety, 10);
    assert.equal(week.rows.length, 4);

    // Streak: active on days -1, -2, -3 (gap at -4), so streak is 3 even though today has no activity yet.
    assert.equal(activityStreak(reloaded, now), 3);

    // Daily average over 7 days.
    const avg = dailyAverage(reloaded, 7, now);
    assert.ok(Math.abs(avg.time - 8 / 7) < 1e-9);
    assert.ok(Math.abs(avg.stream - 4 / 7) < 1e-9);
    assert.ok(Math.abs(avg.variety - 10 / 7) < 1e-9);

    // At 19.9h out of 5,000h max, user is at tier 2 (5h -> Recreational), next tier is tier 3 (20h -> Dedicated).
    const currentHours = 19.9;
    const tierIdx = reachedTierIndex(currentHours, TIME_TIERS);
    assert.equal(TIME_TIERS[tierIdx].at, 5);
    assert.equal(TIME_TIERS[tierIdx].name, "Recreational");
    assert.equal(TIME_TIERS[tierIdx + 1].at, 20);
    assert.equal(TIME_TIERS[tierIdx + 1].name, "Dedicated");

    // Next tier ETA with 0.1h remaining should produce a valid near-future Date (1 day).
    const eta = estimatedDate(reloaded, "time", 20 - currentHours, now);
    assert.ok(eta instanceof Date);
    assert.equal(eta.getTime(), now + DAY);

    // Variety and Streaming tiers sanity check.
    assert.equal(VARIETY_TIERS.at(-1).at, 100);
    assert.equal(STREAM_TIERS.at(-1).at, 5000);
});

test("user flow: badge profile parser handles empty and populated badge payloads safely", () => {
    const empty = parseAllUserBadges([], []);
    assert.equal(empty.tracks.time, null);
    assert.equal(empty.tracks.variety, null);
    assert.equal(empty.tracks.stream, null);

    const parsed = parseAllUserBadges(
        [{ id: "gaming_time", description: "Dedicated: 20 hours played", icon: TIME_TIERS[2].hash }],
        []
    );
    assert.equal(parsed.tracks.time?.tier?.name, "Dedicated");
    assert.equal(parsed.tracks.time?.parsedFloor, 20);
});
