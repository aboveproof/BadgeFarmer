import { classNameFactory } from "@utils/css";
import { showToast, useEffect, useState } from "@webpack/common";

import * as Farmer from "./farmer";
import { dateKey, estimatedDate, readHistory, summarize } from "./history";
import { t } from "./language";

const cl = classNameFactory("vc-badge-farmer-");
const tracks = ["time", "variety", "stream"] as const;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function exportStats(progress: Farmer.AccountProgress) {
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
    const link = document.createElement("a");
    link.download = `badge-progress-${dateKey(Date.now())}.json`;
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    try {
        link.click();
    } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
    }
}

type Action = "save" | "restore" | "delete";

function BackupControls({ userId, disabled }: { userId: string; disabled: boolean; }) {
    const [saved, setSaved] = useState<number | null>(null);
    const [pending, setPending] = useState(true);
    const [confirm, setConfirm] = useState<Action | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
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
    return (
        <>
            <p>{t("Local backup", "Yerel yedek")} · {saved ? new Date(saved).toLocaleString() : pending ? "…" : t("None", "Yok")}</p>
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
    const disabled = busy || progress.loading;
    const labels = [t("Game hours", "Oyun saati"), t("New games", "Yeni oyun"), t("Stream hours", "Yayın saati")];

    return (
        <details className={cl("insights")}>
            <summary>{t("Activity history & backups", "Etkinlik geçmişi ve yedekler")}</summary>
            <div className={cl("overview-actions")}>
                {[1, 7, 30, 90].map(n => (
                    <button key={n} type="button" className={cl("ghost", "ghost-sm")} aria-pressed={days === n} onClick={() => setDays(n)}>
                        {n === 1 ? t("Today", "Bugün") : n + t(" days", " gün")}
                    </button>
                ))}
                <button type="button" className={cl("ghost", "ghost-sm")} disabled={!progress.userId || progress.loading}
                    onClick={() => {
                        try { exportStats(progress); }
                        catch { showToast({ text: t("JSON export failed.", "JSON dışa aktarılamadı."), variant: "critical" }); }
                    }}>
                    {t("Export JSON", "JSON indir")}
                </button>
            </div>
            <div className={cl("insights-scroll", "history")}>
                <table>
                    <thead><tr><th scope="col">{t("Date", "Tarih")} (UTC)</th>{labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.day}>
                                <th scope="row">{row.day}</th>
                                <td>{number.format(row.time / 3_600_000)}</td>
                                <td>{row.variety}</td>
                                <td>{number.format(row.stream / 3_600_000)}</td>
                            </tr>
                        ))}
                        <tr><th scope="row">{t("Total", "Toplam")}</th>{tracks.map(key => <td key={key}>{number.format(total[key])}</td>)}</tr>
                    </tbody>
                    <tfoot>
                        <tr>
                            <th scope="row">{t("Next tier ETA", "Tahmini seviye tarihi")}</th>
                            {tracks.map(key => {
                                const { current, nextTier } = progress[key];
                                const eta = nextTier && estimatedDate(progress.history, key, nextTier.at - current);
                                return <td key={key}>{nextTier ? eta?.toLocaleDateString() ?? "—" : t("Max", "Son seviye")}</td>;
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
