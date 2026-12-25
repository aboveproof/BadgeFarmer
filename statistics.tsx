/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import { copyToClipboard } from "@utils/clipboard";
import { classNameFactory } from "@utils/css";
import { saveFile } from "@utils/web";
import { showToast, useEffect, useState } from "@webpack/common";

import * as Farmer from "./farmer";
import { activityStreak, dailyAverage, dateKey, estimatedDate, readHistory, summarize } from "./history";
import { isTurkish, t } from "./language";

const cl = classNameFactory("vc-badge-farmer-");
const tracks = ["time", "variety", "stream"] as const;

function formatNum(value: number, maxDecimals = 2): string {
    return new Intl.NumberFormat(isTurkish() ? "tr-TR" : undefined, { maximumFractionDigits: maxDecimals }).format(value);
}

function exportStats(progress: Farmer.AccountProgress): void {
    const data = {
        version: 1,
        exportedAt: new Date().toISOString(),
        profileSyncedAt: progress.syncedAt,
        units: { time: "hours", variety: "games", stream: "hours" },
        estimates: Object.fromEntries(tracks.map(key => [key, progress[key].current])),
        profileFloors: Object.fromEntries(tracks.map(key => [key, progress[key].profileFloor])),
        manualBaselines: Object.fromEntries(tracks.map(key => [key, progress[key].manualBaseline])),
        dailyUTC: summarize(readHistory(progress.history), 90).rows.map(row => ({
            ...row, time: row.time / 3_600_000, stream: row.stream / 3_600_000
        }))
    };
    const filename = `badge-progress-${dateKey(Date.now())}.json`;
    saveFile(new File([JSON.stringify(data, null, 2)], filename, { type: "application/json" }));
}

export function buildProgressSummary(progress: Farmer.AccountProgress): string {
    const locale = isTurkish() ? "tr-TR" : undefined;
    const streak = activityStreak(progress.history);
    const items: Array<{ key: typeof tracks[number]; label: string; unit: string; maxAt: number; }> = [
        { key: "time", label: t("Game Time", "Oyun süresi"), unit: t("hrs", "saat"), maxAt: Farmer.ETERNAL_HOURS },
        { key: "variety", label: t("Variety", "Çeşitlilik"), unit: t("games", "oyun"), maxAt: Farmer.UNIVERSALIST_GAMES },
        { key: "stream", label: t("Streaming", "Yayın"), unit: t("hrs", "saat"), maxAt: Farmer.ETERNAL_HOURS }
    ];
    const lines = [
        `BadgeFarmer — ${dateKey(Date.now())} (UTC)`,
        ...items.map(({ key, label, unit, maxAt }) => {
            const track = progress[key];
            const tier = track.currentTier != null ? `${track.currentTier.name} (T${track.currentTier.level}/10)` : t("Unranked", "Seviyesiz");
            const pct = Math.min(100, Math.floor((track.current / maxAt) * 100));
            const eta = track.nextTier != null ? estimatedDate(progress.history, key, track.nextTier.at - track.current) : null;
            const etaText = track.nextTier == null
                ? t("Max", "Son seviye")
                : eta != null
                    ? `${t("ETA", "Tahmin")}: ${eta.toLocaleDateString(locale)}`
                    : `${t("Next", "Sonraki")}: ${track.nextTier.name}`;
            return `- ${label}: ${formatNum(track.current, 1)} / ${maxAt.toLocaleString(locale)} ${unit} (${pct}%) · ${tier} · ${etaText}`;
        })
    ];
    if (streak > 0) {
        lines.push(`${t("Active streak", "Aktif seri")}: ${streak} ${streak === 1 ? t("day", "gün") : t("days", "gün")}`);
    }
    return lines.join("\n");
}

type Action = "save" | "restore" | "delete";

function BackupControls({ userId, disabled }: { userId: string; disabled: boolean; }) {
    const [saved, setSaved] = useState<number | null>(null);
    const [pending, setPending] = useState(true);
    const [confirm, setConfirm] = useState<Action | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        setPending(true);
        setConfirm(null);
        Farmer.backupDate(userId)
            .then(date => { if (!cancelled) setSaved(date); })
            .catch(() => { if (!cancelled) setFailed(true); })
            .finally(() => { if (!cancelled) setPending(false); });
        return () => { cancelled = true; };
    }, [userId]);

    async function run(action: Action) {
        if (pending || disabled) return;
        if (saved != null && confirm !== action) {
            setConfirm(action);
            return;
        }
        setPending(true);
        setConfirm(null);
        try {
            if (action === "save") setSaved(await Farmer.saveBackup(userId));
            else if (action === "restore" && saved != null) await Farmer.restoreBackup(userId, saved);
            else if (action === "delete") {
                await Farmer.deleteBackup(userId);
                setSaved(null);
            }
            showToast({ text: t("Backup operation completed.", "Yedek işlemi tamamlandı."), variant: "success" });
        } catch {
            showToast({ text: t("Backup operation failed. Reopen the panel and retry.", "Yedek işlemi başarısız. Paneli tekrar açıp dene."), variant: "critical" });
        } finally {
            setPending(false);
        }
    }

    if (failed) return <p role="alert">{t("Could not read the local backup.", "Yerel yedek okunamadı.")}</p>;
    const prompts = {
        save: t("Replace your saved backup?", "Mevcut yedek değiştirilsin mi?"),
        restore: t("Replace local progress and history with this backup?", "Yerel ilerleme ve geçmiş bu yedekle değiştirilsin mi?"),
        delete: t("Delete this backup permanently?", "Yedek kalıcı olarak silinsin mi?")
    };
    const locale = isTurkish() ? "tr-TR" : undefined;
    return (
        <>
            <p>{t("Local backup", "Yerel yedek")} · {saved ? new Date(saved).toLocaleString(locale) : pending ? "…" : t("None", "Yok")}</p>
            <div className={cl("overview-actions")}>
                {confirm ? <>
                    <span>{prompts[confirm]}</span>
                    <button type="button" className={cl("ghost")} disabled={disabled || pending} onClick={() => void run(confirm)}>{t("Confirm", "Onayla")}</button>
                    <button type="button" className={cl("ghost")} onClick={() => setConfirm(null)}>{t("Cancel", "İptal")}</button>
                </> : (["save", "restore", "delete"] as const).map(action => (
                    <button type="button" className={cl("ghost")} key={action}
                        disabled={disabled || pending || (action !== "save" && saved == null)}
                        onClick={() => void run(action)}>
                        {{ save: t("Back up", "Yedekle"), restore: t("Restore", "Geri yükle"), delete: t("Delete backup", "Yedeği sil") }[action]}
                    </button>
                ))}
            </div>
        </>
    );
}

export function Statistics({ progress, busy }: { progress: Farmer.AccountProgress; busy: boolean; }) {
    const [days, setDays] = useState(7);
    const { rows, total } = summarize(progress.history, days);
    const streak = activityStreak(progress.history);
    const avg = dailyAverage(progress.history, days);
    const disabled = busy || progress.loading;
    const locale = isTurkish() ? "tr-TR" : undefined;
    const labels = [t("Game hours", "Oyun saati"), t("New games", "Yeni oyun"), t("Stream hours", "Yayın saati")];

    const chartRows = [...rows].reverse();
    const chartScores = chartRows.map(row => (row.time + row.stream) / 3_600_000 + row.variety * 0.25);
    const maxScore = Math.max(...chartScores, 0);

    async function copySummary() {
        try {
            await copyToClipboard(buildProgressSummary(progress));
            showToast({ text: t("Copied progress summary to clipboard.", "İlerleme özeti panoya kopyalandı."), variant: "success" });
        } catch {
            showToast({ text: t("Could not copy progress summary.", "İlerleme özeti kopyalanamadı."), variant: "critical" });
        }
    }

    return (
        <details className={cl("insights")}>
            <summary>{t("Activity history & backups", "Etkinlik geçmişi ve yedekler")}</summary>
            <div className={cl("overview-actions")}>
                {[1, 7, 30, 90].map(n => (
                    <button key={n} type="button" className={cl("ghost", "ghost-sm")} aria-pressed={days === n} onClick={() => setDays(n)}>
                        {n === 1 ? t("Today", "Bugün") : `${n}${t(" days", " gün")}`}
                    </button>
                ))}
                <button type="button" className={cl("ghost", "ghost-sm")} disabled={!progress.userId || progress.loading} onClick={copySummary}>
                    {t("Copy summary", "Özeti kopyala")}
                </button>
                <button type="button" className={cl("ghost", "ghost-sm")} disabled={!progress.userId || progress.loading}
                    onClick={() => {
                        try { exportStats(progress); }
                        catch { showToast({ text: t("JSON export failed.", "JSON dışa aktarılamadı."), variant: "critical" }); }
                    }}>
                    {t("Export JSON", "JSON indir")}
                </button>
            </div>

            <div className={cl("insights-kpis")}>
                <div className={cl("insights-kpi")}>
                    <span className={cl("insights-kpi-label")}>{t("Active streak", "Aktif seri")}</span>
                    <span className={cl("insights-kpi-val")}>{streak} {streak === 1 ? t("day", "gün") : t("days", "gün")}</span>
                </div>
                <div className={cl("insights-kpi")}>
                    <span className={cl("insights-kpi-label")}>{t("Active days", "Aktif günler")}</span>
                    <span className={cl("insights-kpi-val")}>{rows.length} / {days}</span>
                </div>
                <div className={cl("insights-kpi")}>
                    <span className={cl("insights-kpi-label")}>{t("Avg game / day", "Ort. oyun / gün")}</span>
                    <span className={cl("insights-kpi-val")}>{formatNum(avg.time)} {t("h", "sa")}</span>
                </div>
                <div className={cl("insights-kpi")}>
                    <span className={cl("insights-kpi-label")}>{t("Avg stream / day", "Ort. yayın / gün")}</span>
                    <span className={cl("insights-kpi-val")}>{formatNum(avg.stream)} {t("h", "sa")}</span>
                </div>
            </div>

            {days > 1 && chartRows.length > 0 && maxScore > 0 && (
                <div className={cl("sparkline")} role="img" aria-label={t("Daily activity chart", "Günlük etkinlik grafiği")}>
                    {chartRows.map((row, idx) => {
                        const heightPct = Math.max(10, Math.round((chartScores[idx] / maxScore) * 100));
                        const title = `${row.day}: ${formatNum(row.time / 3_600_000)}h ${t("game", "oyun")} · ${row.variety} ${t("new", "yeni")} · ${formatNum(row.stream / 3_600_000)}h ${t("stream", "yayın")}`;
                        return (
                            <span
                                key={row.day}
                                className={cl("sparkline-bar")}
                                style={{ height: `${heightPct}%` }}
                                title={title}
                            />
                        );
                    })}
                </div>
            )}

            <div className={cl("insights-scroll", "history")}>
                <table>
                    <thead><tr><th scope="col">{t("Date", "Tarih")} (UTC)</th>{labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.day}>
                                <th scope="row">{row.day}</th>
                                <td>{formatNum(row.time / 3_600_000)}</td>
                                <td>{row.variety}</td>
                                <td>{formatNum(row.stream / 3_600_000)}</td>
                            </tr>
                        ))}
                        <tr><th scope="row">{t("Total", "Toplam")}</th>{tracks.map(key => <td key={key}>{formatNum(total[key])}</td>)}</tr>
                    </tbody>
                    <tfoot>
                        <tr>
                            <th scope="row">{t("Next tier ETA", "Tahmini seviye tarihi")}</th>
                            {tracks.map(key => {
                                const { current, nextTier } = progress[key];
                                const eta = nextTier && estimatedDate(progress.history, key, nextTier.at - current);
                                return <td key={key}>{nextTier ? eta?.toLocaleDateString(locale) ?? "—" : t("Max", "Son seviye")}</td>;
                            })}
                        </tr>
                    </tfoot>
                </table>
            </div>
            {rows.length === 0 && <p>{t("No activity recorded in this period.", "Bu dönemde kayıtlı etkinlik yok.")}</p>}
            <p>{t("Local activity only. Estimates need 3 completed active days in the past 30 and include idle days since the first sample.",
                "Yalnızca yerel kayıtlar gösterilir. Tahmin için son 30 günde 3 tamamlanmış aktif gün gerekir. İlk kayıttan sonraki boş günler de hesaba katılır.")}</p>
            {progress.userId && <BackupControls key={progress.userId} userId={progress.userId} disabled={disabled} />}
        </details>
    );
}
