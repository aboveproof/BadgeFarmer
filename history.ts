/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

export interface Activity {
    time: number;
    variety: number;
    stream: number;
}

export interface HistoryRow extends Activity {
    day: string;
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

export function record(history: History, track: keyof Activity, amount: number, now = Date.now()): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const oldest = dateKey(now - 89 * DAY);
    const bucket = (stamp: number) => history[dateKey(stamp)] ??= { time: 0, stream: 0, variety: 0 };
    if (track === "variety") {
        const delta = Math.floor(amount);
        if (delta > 0) {
            const row = bucket(now);
            row.variety = Math.min(20_000, row.variety + delta);
        }
    } else {
        // Split elapsed time at midnight instead of assigning the entire checkpoint to today.
        let left = Math.min(amount, DAY);
        let cursor = now;
        while (left > 0) {
            const part = Math.min(left, cursor % DAY || DAY);
            const row = bucket(cursor - 1);
            row[track] = Math.min(DAY, row[track] + part);
            left -= part;
            cursor -= part;
        }
    }
    for (const key of Object.keys(history)) if (key < oldest) delete history[key];
}

export function summarize(history: History, days: number, now = Date.now()) {
    const total: Activity = { time: 0, stream: 0, variety: 0 };
    const active: Activity = { time: 0, stream: 0, variety: 0 };
    const rows: HistoryRow[] = [];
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

function isRowActive(row: Activity | undefined): boolean {
    return row != null && (row.time > 0 || row.variety > 0 || row.stream > 0);
}

// Count consecutive active UTC days ending today, or ending yesterday if today has no activity yet.
export function activityStreak(history: History, now = Date.now()): number {
    let offset = isRowActive(history[dateKey(now)]) ? 0 : 1;
    let streak = 0;
    while (offset < 90 && isRowActive(history[dateKey(now - offset * DAY)])) {
        streak++;
        offset++;
    }
    return streak;
}

export function dailyAverage(history: History, days: number, now = Date.now()): Activity {
    if (days <= 0) return { time: 0, variety: 0, stream: 0 };
    const { total } = summarize(history, days, now);
    return {
        time: total.time / days,
        variety: total.variety / days,
        stream: total.stream / days
    };
}

// Include inactive days and exclude today's incomplete sample.
export function estimatedDate(history: History, track: keyof Activity, remaining: number, now = Date.now()): Date | null {
    const { total, active, rows } = summarize(history, 30, now - DAY);
    if (active[track] < 3 || remaining <= 0 || total[track] <= 0) return null;
    const first = rows.filter(row => row[track] > 0).at(-1);
    if (first == null) return null;
    const days = (Date.parse(dateKey(now)) - Date.parse(first.day)) / DAY;
    if (days <= 0) return null;
    const eta = new Date(now + Math.ceil(remaining * days / total[track]) * DAY);
    return Number.isFinite(eta.getTime()) && eta.getUTCFullYear() <= 9999 ? eta : null;
}
