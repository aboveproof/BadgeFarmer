import assert from "node:assert/strict";
import test from "node:test";

import { DAY, dateKey, estimatedDate, readHistory, record, summarize } from "../history.ts";

const now = Date.parse("2026-12-21T12:00:00Z");
const hour = 3_600_000;

test("split a checkpoint at midnight UTC", () => {
    const history = {};
    record(history, "stream", hour, now - 11.5 * hour);
    assert.equal(summarize(history, 1, now).total.stream, 0.5);
    assert.equal(summarize(history, 2, now).total.stream, 1);
});

test("only the latest 90 days survive load, including today", () => {
    const history = {};
    for (let i = 0; i < 100; i++) record(history, "variety", 1, now - i * DAY);
    assert.equal(summarize(readHistory(history, now), 100, now).total.variety, 90);
    record(history, "time", hour, now);
    assert.equal(Object.keys(history).length, 90);
});

test("legacy / malformed rows do not contribute invalid activity", () => {
    assert.deepEqual(readHistory(undefined, now), {});
    const day = dateKey(now);
    const data = readHistory({ [day]: { time: -1, stream: Infinity, variety: 1.9 } }, now);
    assert.deepEqual(data[day], { time: 0, stream: 0, variety: 1 });
});

test("ETA needs three completed active days and includes days off", () => {
    const history = {};
    for (const i of [0, 1, 2]) record(history, "time", hour, now - i * DAY);
    assert.equal(estimatedDate(history, "time", 3, now), null);
    record(history, "time", hour, now - 6 * DAY);
    assert.equal(estimatedDate(history, "time", 3, now).getTime(), now + 6 * DAY);
    assert.equal(estimatedDate(history, "time", 0, now), null);
    assert.equal(estimatedDate(history, "stream", 3, now), null);
});

test("a game count is never converted into hours", () => {
    const history = {};
    for (const i of [1, 2, 3]) record(history, "variety", 2, now - i * DAY);
    assert.equal(summarize(history, 7, now).total.variety, 6);
    assert.equal(estimatedDate(history, "variety", 4, now).getTime(), now + 2 * DAY);
});
