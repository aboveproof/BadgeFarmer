export interface Activity {
    time: number;
    variety: number;
    stream: number;
}

export type History = Record<string, Activity>;
export const DAY = 86_400_000;
const HOUR = 3_600_000;

export function dateKey(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

function validNumber(n: unknown, limit: number): number {
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(limit, n) : 0;
}

// Store at most 90 UTC dates. Durations are milliseconds, variety is a count.
export function readHistory(raw: unknown, now = Date.now()): History {
    const result: History = {};
    if (!raw || typeof raw !== "object") return result;
    for (let i = 0; i < 90; i++) {
        const day = dateKey(now - i * DAY);
        const row = (raw as History)[day];
        if (row && typeof row === "object") result[day] = {
            time: validNumber(row.time, DAY),
            variety: Math.floor(validNumber(row.variety, 20_000)),
            stream: validNumber(row.stream, DAY)
        };
    }
    return result;
}

export function record(history: History, track: keyof Activity, amount: number, now = Date.now()) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const oldest = dateKey(now - 89 * DAY);
    for (const key of Object.keys(history)) if (key < oldest) delete history[key];
    const bucket = (stamp: number) => history[dateKey(stamp)] ??= { time: 0, stream: 0, variety: 0 };
    if (track === "variety") {
        bucket(now).variety += amount;
        return;
    }
    // Split elapsed time at midnight instead of assigning the entire checkpoint to today.
    let left = Math.min(amount, DAY);
    while (left > 0) {
        const part = Math.min(left, now % DAY || DAY);
        const row = bucket(now - 1);
        row[track] = Math.min(DAY, row[track] + part);
        left -= part;
        now -= part;
    }
}

export function summarize(history: History, days: number, now = Date.now()) {
    const total: Activity = { time: 0, stream: 0, variety: 0 };
    const active = { ...total };
    const rows = [];
    for (let i = 0; i < days; i++) {
        const day = dateKey(now - i * DAY);
        const row = history[day];
        if (!row) continue;
        rows.push({ day, ...row });
        for (const track of ["time", "stream", "variety"] as const) {
            if (row[track] > 0) active[track]++;
            total[track] += row[track] / (track === "variety" ? 1 : HOUR);
        }
    }
    return { total, active, rows };
}

// Include inactive days and exclude today's incomplete sample.
export function estimatedDate(history: History, track: keyof Activity, remaining: number, now = Date.now()): Date | null {
    const { total, active, rows } = summarize(history, 30, now - DAY);
    if (active[track] < 3 || remaining <= 0) return null;
    const first = rows.filter(row => row[track] > 0).at(-1)!;
    const days = (Date.parse(dateKey(now)) - Date.parse(first.day)) / DAY;
    const eta = new Date(now + Math.ceil(remaining * days / total[track]) * DAY);
    return Number.isFinite(eta.getTime()) && eta.getUTCFullYear() <= 9999 ? eta : null;
}
