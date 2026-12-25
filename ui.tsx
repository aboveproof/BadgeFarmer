/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { copyToClipboard } from "@utils/clipboard";
import { classNameFactory } from "@utils/css";
import { useForceUpdater } from "@utils/react";
import type { RenderModalProps } from "@vencord/discord-types";
import {
    ChannelStore,
    closeModal,
    Modal,
    openModal,
    PermissionStore,
    ReactDOM,
    RTCConnectionStore,
    SelectedChannelStore,
    showToast,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    UserProfileStore,
    useState,
    VoiceStateStore
} from "@webpack/common";
import type { JSX, KeyboardEvent, ReactNode } from "react";

import {
    type BadgeTier,
    reachedTierIndex,
    STREAM_TIERS,
    TIME_TIERS,
    VARIETY_TIERS
} from "./badges";
import type {
    AccountProgress,
    DesktopSource,
    DetectableApp,
    FarmerStatus,
    TrackProgress,
    VoiceReadiness
} from "./farmer";
import * as Farmer from "./farmer";
import { isTurkish, t, toggleTurkish, watchLanguage } from "./language";
import { isPersonalizationEnabled } from "./science";
import { Statistics } from "./statistics";

const cl = classNameFactory("vc-badge-farmer-");

const MODAL_KEY = "vc-badge-farmer-modal";
const MAX_RESULTS = 40;
const SECONDS_PER_BATCH = 0.7;

type Tab = "time" | "variety" | "stream" | "all";
type TimeStrategy = "live" | "spread" | "single";
type GoalMode = "delta" | "add";

const TABS: Array<{ id: Tab; label: string; }> = [
    { id: "time", label: "Game Time" },
    { id: "variety", label: "Variety" },
    { id: "stream", label: "Streaming" },
    { id: "all", label: "All three" }
];

interface IndexedApp {
    app: DetectableApp;
    lower: string;
    aliases: string[];
    exe: string;
}

function useCatalogue(): { apps: DetectableApp[] | null; error: string | null; retry: () => void; } {
    const [apps, setApps] = useState<DetectableApp[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setError(null);
        Farmer.loadCatalogue().then(
            loaded => { if (!cancelled) setApps(loaded); },
            cause => {
                if (!cancelled) {
                    const detail = cause instanceof Error ? cause.message : String(cause ?? "");
                    setError(`Could not load Discord's game list. ${detail}`.trim());
                }
            }
        );
        return () => { cancelled = true; };
    }, [attempt]);

    function retry() {
        Farmer.clearCatalogueCache();
        setApps(null);
        setAttempt(count => count + 1);
    }

    return { apps, error, retry };
}

function useFarmerState(): { status: FarmerStatus; progress: AccountProgress; } {
    const forceUpdate = useForceUpdater();
    useEffect(() => {
        const unsub = Farmer.subscribe(forceUpdate);
        const dirStore = Farmer.getBadgeDirectoryStore();
        const settingsStore = Farmer.getUserSettingsProtoStore();
        dirStore?.addChangeListener?.(forceUpdate);
        settingsStore?.addChangeListener?.(forceUpdate);
        UserProfileStore?.addChangeListener?.(forceUpdate);
        void Farmer.syncAccountProgress(false);
        return () => {
            unsub();
            dirStore?.removeChangeListener?.(forceUpdate);
            settingsStore?.removeChangeListener?.(forceUpdate);
            UserProfileStore?.removeChangeListener?.(forceUpdate);
        };
    }, [forceUpdate]);
    return {
        status: Farmer.getStatus(),
        progress: Farmer.getAccountProgress()
    };
}

function useVoiceReadiness(active: boolean): VoiceReadiness {
    const [voice, setVoice] = useState<VoiceReadiness>(() => Farmer.getVoiceState());

    useEffect(() => {
        if (!active) return;
        const refresh = () => {
            const next = Farmer.getVoiceState();
            setVoice(prev => (
                prev.channelName === next.channelName
                && prev.peersInChannel === next.peersInChannel
                && prev.problem === next.problem
                && prev.watchProblem === next.watchProblem
                    ? prev
                    : next
            ));
        };
        refresh();
        SelectedChannelStore?.addChangeListener?.(refresh);
        VoiceStateStore?.addChangeListener?.(refresh);
        ChannelStore?.addChangeListener?.(refresh);
        PermissionStore?.addChangeListener?.(refresh);
        RTCConnectionStore?.addChangeListener?.(refresh);
        return () => {
            SelectedChannelStore?.removeChangeListener?.(refresh);
            VoiceStateStore?.removeChangeListener?.(refresh);
            ChannelStore?.removeChangeListener?.(refresh);
            PermissionStore?.removeChangeListener?.(refresh);
            RTCConnectionStore?.removeChangeListener?.(refresh);
        };
    }, [active]);

    return voice;
}

function useStreamSources(active: boolean): {
    sources: DesktopSource[];
    loading: boolean;
    refresh: () => void;
} {
    const [sources, setSources] = useState<DesktopSource[]>([]);
    const [loading, setLoading] = useState(false);
    const [tick, setTick] = useState(0);

    useEffect(() => {
        if (!active) {
            setLoading(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        Farmer.listStreamSources()
            .then(list => { if (!cancelled) setSources(list); })
            .catch(() => { if (!cancelled) setSources([]); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => {
            cancelled = true;
            setLoading(false);
        };
    }, [active, tick]);

    return {
        sources,
        loading,
        refresh: () => setTick(value => value + 1)
    };
}

function parseNumber(value: string, min: number, max: number, integer: boolean): number | null {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed.replace(/[,_\s]/g, ""));
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
    if (integer && !Number.isInteger(parsed)) return null;
    return parsed;
}

function parseOptionalBaseline(value: string, max: number, integer: boolean): { ok: boolean; num: number | null; } {
    const trimmed = value.trim();
    if (trimmed === "") return { ok: true, num: null };
    const parsed = Number(trimmed.replace(/[,_\s]/g, ""));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return { ok: false, num: null };
    if (integer && !Number.isInteger(parsed)) return { ok: false, num: null };
    return { ok: true, num: parsed };
}

function formatCount(value: number): string {
    return value >= 10 ? Math.floor(value).toLocaleString() : (Math.round(value * 10) / 10).toString();
}

function formatDuration(seconds: number): string {
    if (seconds < 60) return `about ${Math.max(1, Math.ceil(seconds))} sec`;
    if (seconds < 3_600) return `about ${Math.ceil(seconds / 60)} min`;
    if (seconds < 172_800) {
        const hrs = Math.floor(seconds / 3_600);
        const mins = Math.round((seconds % 3_600) / 60);
        return mins > 0 && hrs < 12 ? `about ${hrs}h ${mins}m` : `about ${Math.round(seconds / 3_600)} hr`;
    }
    return `about ${Math.round(seconds / 86_400).toLocaleString()} days`;
}

function TrackIcon({ src, earned }: { src: string; earned: boolean; }) {
    const [broken, setBroken] = useState(false);

    useEffect(() => {
        setBroken(false);
    }, [src]);

    if (broken) {
        return (
            <span className={cl("track-fallback", { "track-fallback-dim": !earned })}>
                <BadgeIcon width={20} height={20} />
            </span>
        );
    }

    return (
        <img
            src={src}
            alt=""
            width={28}
            height={28}
            className={cl("track-img", { "track-img-dim": !earned })}
            onError={() => setBroken(true)}
        />
    );
}

const progressNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function progressPercent(value: number, target: number): string {
    if (value >= target) return "100%";
    if (value <= 0) return "0%";
    if (value < target / 100) return "<1%";
    return `${Math.floor(value * 100 / target)}%`;
}

function ProgressOverview({
    progress,
    activeTab,
    busy,
    onSelectTab
}: {
    progress: AccountProgress;
    activeTab: Tab;
    busy: boolean;
    onSelectTab: (tab: Tab) => void;
}) {
    const [editing, setEditing] = useState(false);
    const [baseTime, setBaseTime] = useState("");
    const [baseVariety, setBaseVariety] = useState("");
    const [baseStream, setBaseStream] = useState("");

    function openEditor() {
        setBaseTime(progress.time.manualBaseline != null ? String(progress.time.manualBaseline) : "");
        setBaseVariety(progress.variety.manualBaseline != null ? String(progress.variety.manualBaseline) : "");
        setBaseStream(progress.stream.manualBaseline != null ? String(progress.stream.manualBaseline) : "");
        setConfirmReset(false);
        setEditing(prev => !prev);
    }

    const parsedTime = parseOptionalBaseline(baseTime, Farmer.MAX_TARGET_HOURS, false);
    const parsedVariety = parseOptionalBaseline(baseVariety, 20_000, true);
    const parsedStream = parseOptionalBaseline(baseStream, Farmer.MAX_TARGET_HOURS, false);
    const canSave = parsedTime.ok && parsedVariety.ok && parsedStream.ok;

    function saveBaselines() {
        if (!canSave) return;
        void Farmer.updateManualBaselines({
            timeHours: parsedTime.num,
            varietyGames: parsedVariety.num,
            streamHours: parsedStream.num
        })
            .then(ok => {
                if (!ok) {
                    showToast({ text: t("Log in to Discord before saving baselines.", "Başlangıç değerlerini kaydetmek için Discord’a giriş yap."), variant: "critical" });
                    return;
                }
                setEditing(false);
                showToast({ text: t("Saved your starting progress baseline.", "Başlangıç değerleri kaydedildi."), variant: "success" });
            })
            .catch(() => {
                showToast({ text: t("Could not save progress baseline.", "Başlangıç değerleri kaydedilemedi."), variant: "critical" });
            });
    }

    const [confirmReset, setConfirmReset] = useState(false);
    function resetCache() {
        if (!confirmReset) return setConfirmReset(true);
        setConfirmReset(false);
        void Farmer.resetLocalProgressCache()
            .then(ok => {
                if (!ok) {
                    showToast({ text: t("Log in to Discord before resetting cache.", "Kaydı sıfırlamak için Discord’a giriş yap."), variant: "critical" });
                    return;
                }
                setBaseTime("");
                setBaseVariety("");
                setBaseStream("");
                setEditing(false);
                showToast({ text: t("Cleared local BadgeFarmer progress cache.", "Yerel ilerleme kaydı temizlendi."), variant: "success" });
            })
            .catch(() => {
                showToast({ text: t("Could not clear progress cache.", "İlerleme kaydı temizlenemedi."), variant: "critical" });
            });
    }

    const cards: Array<{ tab: Tab; title: string; singular: string; plural: string; data: TrackProgress; maxAt: number; }> = [
        { tab: "time", title: t("Game Time", "Oyun süresi"), singular: t("hr", "saat"), plural: t("hrs", "saat"), data: progress.time, maxAt: Farmer.ETERNAL_HOURS },
        { tab: "variety", title: t("Variety", "Çeşitlilik"), singular: t("game", "oyun"), plural: t("games", "oyun"), data: progress.variety, maxAt: Farmer.UNIVERSALIST_GAMES },
        { tab: "stream", title: t("Streaming", "Yayın"), singular: t("hr", "saat"), plural: t("hrs", "saat"), data: progress.stream, maxAt: Farmer.ETERNAL_HOURS }
    ];

    return (
        <section className={cl("overview")} aria-label={t("Account badge progress", "Hesabın rozet ilerlemesi")}>
            <div className={cl("overview-head")}>
                <span className={cl("overview-title")}>{t("Estimated badge progress", "Tahmini rozet ilerlemesi")}</span>
                <div className={cl("overview-actions")}>
                    <button
                        type="button"
                        className={cl("ghost", "ghost-sm")}
                        onClick={() => toggleTurkish()}
                        title={t("Switch dashboard language to Turkish", "Panel dilini İngilizce yap")}
                        aria-label={t("Switch dashboard language to Turkish", "Panel dilini İngilizce yap")}
                    >
                        {isTurkish() ? "EN" : "TR"}
                    </button>
                    <button
                        type="button"
                        className={cl("ghost", "ghost-sm")}
                        disabled={busy}
                        onClick={openEditor}
                    >
                        {editing ? t("Close", "Kapat") : t("Set baseline", "Başlangıç değerleri")}
                    </button>
                    <button
                        type="button"
                        className={cl("ghost", "ghost-sm")}
                        disabled={progress.loading}
                        onClick={() => void Farmer.syncAccountProgress(true)}
                    >
                        {progress.loading ? t("Syncing...", "Eşitleniyor…") : t("Sync profile", "Profili eşitle")}
                    </button>
                </div>
            </div>

            <div className={cl("sync-status")} role="status">
                <span className={cl({ "sync-error": !progress.loading && progress.syncState === "failed" })}>
                    {progress.loading ? t("Syncing…", "Eşitleniyor…") : {
                        idle: t("Profile not checked", "Profil kontrol edilmedi"),
                        cached: t("Using cached profile", "Önbellekteki profil kullanılıyor"),
                        success: t("Profile synced", "Profil eşitlendi"),
                        failed: t("Profile sync failed. Retry with Sync profile.", "Profil eşitlenemedi. Profili eşitle ile tekrar dene.")
                    }[progress.syncState]}
                </span>
                {progress.syncedAt != null && <span>{t("Last successful sync", "Son başarılı eşitleme")} · {new Date(progress.syncedAt).toLocaleString()}</span>}
                {progress.storageError && <span className={cl("sync-error")}>{t("Local storage error. Progress may be incomplete.", "Yerel kayıt hatası. İlerleme eksik olabilir.")}</span>}
            </div>

            <div className={cl("tracks")}>
                {cards.map(({ tab, title, singular, plural, data, maxAt }) => {
                    const tierLabel = data.currentTier != null
                        ? `${data.currentTier.name} · T${data.currentTier.level}/10`
                        : t("Unranked · T0/10", "Seviyesiz · T0/10");
                    const pct = Math.min(100, (data.current / maxAt) * 100);
                    const remaining = Math.round(((data.nextTier?.at ?? maxAt) - data.current) * 10) / 10;
                    const subline = data.nextTier != null
                        ? `${progressNumber.format(remaining)} ${remaining === 1 ? singular : plural}${t(" to ", " kaldı · ")}${data.nextTier.name}`
                        : t("Max tier reached", "Son seviyeye ulaşıldı");

                    return (
                        <button
                            key={tab}
                            type="button"
                            className={cl("track-card", { "track-card-active": activeTab === tab })}
                            onClick={() => onSelectTab(tab)}
                        >
                            <div className={cl("track-top")}>
                                <TrackIcon src={data.iconUrl} earned={data.currentTier != null} />
                                <div className={cl("track-meta")}>
                                    <span className={cl("track-name")}>{title}</span>
                                    <span className={cl("track-tier")}>{tierLabel}</span>
                                </div>
                            </div>

                            <div className={cl("track-stat")}>
                                <span className={cl("track-value")}>{progressNumber.format(data.current)}</span>
                                <span className={cl("track-unit")}>/ {maxAt.toLocaleString()} {plural}</span>
                                <span className={cl("track-percent")}>{progressPercent(data.current, maxAt)}</span>
                            </div>

                            <div className={cl("track-bar")}>
                                <div className={cl("track-bar-fill")} style={{ width: `${pct}%` }} />
                            </div>

                            <div className={cl("track-foot")}>
                                <span className={cl("track-next")}>{subline}</span>
                                {data.pendingSync > 0 && (
                                    <span className={cl("track-pending")} title={t("Sent by BadgeFarmer and awaiting Discord's 24 to 48 hour badge sync", "Discord’un rozet eşitlemesi bekleniyor (24–48 saat)")}>
                                        +{progressNumber.format(data.pendingSync)} {t("queued", "bekliyor")}
                                    </span>
                                )}
                            </div>
                        </button>
                    );
                })}
            </div>

            <details className={cl("insights")}>
                <summary>{t("Progress breakdown", "İlerleme ayrıntıları")}</summary>
                <div className={cl("insights-scroll")}>
                    <table aria-label={t("Progress sources by badge", "Rozetlere göre ilerleme kaynakları")}>
                        <thead>
                            <tr>
                                <th scope="col">{t("Source", "Kaynak")}</th>
                                {cards.map(({ tab, title, plural }) => (
                                    <th key={tab} scope="col">{title} ({plural})</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <th scope="row">{t("Profile tier", "Profil seviyesi")}</th>
                                {cards.map(({ tab, data }) => (
                                    <td key={tab}>{data.profileTier?.name ?? "—"}</td>
                                ))}
                            </tr>
                            {[
                                { label: t("Profile floor", "Profil alt sınırı"), values: cards.map(c => c.data.profileFloor || null) },
                                { label: t("Locally tracked", "Yerel kayıt"), values: cards.map(c => c.data.trackedTotal) },
                                { label: t("Unique games seen or claimed", "Görülen veya eklenen farklı oyunlar"), values: cards.map(c => c.tab === "variety" ? c.data.clientSeenGames : null) },
                                { label: t("Manual baseline", "Elle girilen değer"), values: cards.map(c => c.data.manualBaseline) },
                                { label: t("Left to max tier", "Son seviyeye kalan"), values: cards.map(c => Math.max(0, c.maxAt - c.data.current)) }
                            ].map(({ label, values }) => (
                                <tr key={label}>
                                    <th scope="row">{label}</th>
                                    {values.map((value, i) => (
                                        <td key={cards[i].tab}>{value == null ? "—" : progressNumber.format(value)}</td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>
                    {t("Each estimate uses the highest available value. Local activity and manual baselines can put it ahead of your profile.", "Her tahminde en yüksek değer kullanılır. Yerel etkinlik ve elle girilen değerler profilin önüne geçebilir.")}
                </p>
            </details>

            <Statistics progress={progress} busy={busy || editing} />

            {editing && (
                <div className={cl("baseline-box")}>
                    <p className={cl("baseline-note")}>
                        {t("BadgeFarmer reads your exact hours and games from Discord's badge directory when available. Enter manual overrides if you played or streamed more before Discord's next sync, or clear the local cache.", "Varsa Discord’un rozet dizinindeki veriler kullanılır. Henüz eşitlenmemiş saat ve oyunları elle girebilir veya yerel kaydı temizleyebilirsin.")}
                    </p>
                    <div className={cl("baseline-grid")}>
                        <Field
                            label={t("Game Time floor", "Oyun süresi alt sınırı")}
                            suffix={t("hrs", "saat")}
                            value={baseTime}
                            disabled={busy}
                            placeholder={String(progress.time.profileFloor)}
                            onChange={setBaseTime}
                            error={parsedTime.ok ? null : t("Invalid hours", "Geçersiz süre")}
                        />
                        <Field
                            label={t("Variety floor", "Oyun sayısı alt sınırı")}
                            suffix={t("games", "oyun")}
                            value={baseVariety}
                            disabled={busy}
                            placeholder={String(Math.max(progress.variety.profileFloor, progress.variety.clientSeenGames))}
                            onChange={setBaseVariety}
                            error={parsedVariety.ok ? null : t("Whole number", "Tam sayı gir")}
                        />
                        <Field
                            label={t("Stream floor", "Yayın süresi alt sınırı")}
                            suffix={t("hrs", "saat")}
                            value={baseStream}
                            disabled={busy}
                            placeholder={String(progress.stream.profileFloor)}
                            onChange={setBaseStream}
                            error={parsedStream.ok ? null : t("Invalid hours", "Geçersiz süre")}
                        />
                    </div>
                    <div className={cl("baseline-actions")}>
                        <button
                            type="button"
                            className={cl("ghost", "ghost-danger")}
                            disabled={busy}
                            onClick={resetCache}
                        >
                            {confirmReset ? t("Confirm clearing progress and history", "İlerlemeyi ve geçmişi silmeyi onayla") : t("Reset local cache", "Yerel kaydı sıfırla")}
                        </button>
                        <Button size="small" disabled={busy || !canSave} onClick={saveBaselines}>
                            {t("Save baseline", "Başlangıç değerlerini kaydet")}
                        </Button>
                    </div>
                </div>
            )}
        </section>
    );
}

function TierMeter({ value, current, tiers, unit, onPick, disabled }: {
    value: number | null;
    current: number;
    tiers: readonly BadgeTier[];
    unit: string;
    onPick: (target: number) => void;
    disabled: boolean;
}) {
    const earnedIdx = reachedTierIndex(current, tiers);
    const targetIdx = value == null ? -1 : reachedTierIndex(value, tiers);
    const label = value == null
        ? t("Invalid target", "Geçersiz hedef")
        : targetIdx >= 0 ? tiers[targetIdx].name : `${t("Below", "Altında")} ${tiers[0].name}`;

    return (
        <div className={cl("tiers")}>
            <div className={cl("tiers-track")} role="group" aria-label={t("Badge tier presets", "Rozet seviyeleri")}>
                {tiers.map((tier, index) => {
                    const isEarned = index <= earnedIdx;
                    const isPlanned = !isEarned && index <= targetIdx;
                    const stateNote = isEarned ? t(" (already reached)", " (ulaşıldı)") : "";
                    return (
                        <button
                            key={tier.name}
                            type="button"
                            disabled={disabled}
                            className={cl("tier", { "tier-earned": isEarned, "tier-on": isPlanned })}
                            title={`${tier.name}: ${tier.at.toLocaleString()} ${unit}${stateNote}`}
                            aria-label={`Set target to ${tier.name} (${tier.at.toLocaleString()} ${unit})`}
                            onClick={() => onPick(tier.at)}
                        />
                    );
                })}
            </div>
            <span className={cl("tiers-label")}>{label}</span>
        </div>
    );
}

function Field({ label, hint, value, placeholder, onChange, error, suffix, disabled }: {
    label: string;
    hint?: string;
    value: string;
    placeholder?: string;
    onChange: (value: string) => void;
    error: string | null;
    suffix?: string;
    disabled?: boolean;
}) {
    return (
        <label className={cl("field")}>
            <span className={cl("field-label")}>{label}</span>
            <span className={cl("input-wrap", { "input-invalid": error != null })}>
                <input
                    className={cl("input")}
                    value={value}
                    placeholder={placeholder}
                    disabled={disabled}
                    inputMode="decimal"
                    spellCheck={false}
                    onChange={event => onChange(event.currentTarget.value)}
                    aria-invalid={error != null}
                />
                {suffix != null && <span className={cl("input-suffix")}>{suffix}</span>}
            </span>
            {(error != null || hint != null) && (
                <span className={cl("field-note", { "field-error": error != null })}>{error ?? hint}</span>
            )}
        </label>
    );
}

function ToggleOption({ checked, disabled, title, note, onChange }: {
    checked: boolean;
    disabled: boolean;
    title: string;
    note: string;
    onChange: (next: boolean) => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            className={cl("toggle", { "toggle-on": checked })}
            onClick={() => onChange(!checked)}
        >
            <div className={cl("toggle-copy")}>
                <span className={cl("toggle-title")}>{title}</span>
                <span className={cl("toggle-note")}>{note}</span>
            </div>
            <span className={cl("switch", { "switch-on": checked })} aria-hidden="true">
                <span className={cl("switch-knob")} />
            </span>
        </button>
    );
}

function ModePills<T extends string>({ options, value, disabled, onChange }: {
    options: Array<{ id: T; label: string; }>;
    value: T;
    disabled: boolean;
    onChange: (next: T) => void;
}) {
    return (
        <div className={cl("subtabs")} role="radiogroup">
            {options.map(option => (
                <button
                    key={option.id}
                    type="button"
                    role="radio"
                    disabled={disabled}
                    aria-checked={option.id === value}
                    className={cl("subtab", { "subtab-on": option.id === value })}
                    onClick={() => onChange(option.id)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

let pickerIdCounter = 0;

function GamePicker({ apps, error, selected, onSelect, disabled, emptyPlaceholder }: {
    apps: DetectableApp[] | null;
    error: string | null;
    selected: DetectableApp | null;
    onSelect: (app: DetectableApp | null) => void;
    disabled: boolean;
    emptyPlaceholder?: string;
}) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [highlight, setHighlight] = useState(0);
    const wrapRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const listIdRef = useRef<string>("");
    if (listIdRef.current === "") listIdRef.current = `vc-badge-farmer-results-${++pickerIdCounter}`;

    const indexed = useMemo<IndexedApp[]>(() => {
        if (apps == null) return [];
        return apps.map(app => ({
            app,
            lower: app.name.toLowerCase(),
            aliases: (app.aliases ?? []).map(alias => alias.toLowerCase()),
            exe: Farmer.executableFor(app)
        }));
    }, [apps]);

    const results = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (indexed.length === 0 || needle.length < 2) return [];

        const matches: IndexedApp[] = [];
        for (const item of indexed) {
            if (item.lower.includes(needle) || item.aliases.some(alias => alias.includes(needle))) {
                matches.push(item);
            }
        }

        matches.sort((left, right) => {
            const leftExact = Number(left.lower === needle);
            const rightExact = Number(right.lower === needle);
            if (leftExact !== rightExact) return rightExact - leftExact;

            const leftPrefix = Number(left.lower.startsWith(needle));
            const rightPrefix = Number(right.lower.startsWith(needle));
            if (leftPrefix !== rightPrefix) return rightPrefix - leftPrefix;

            return left.app.name.length - right.app.name.length || left.app.name.localeCompare(right.app.name);
        });

        return matches.slice(0, MAX_RESULTS);
    }, [indexed, query]);

    useEffect(() => {
        if (disabled) setOpen(false);
    }, [disabled]);

    const showResults = !disabled && open && results.length > 0;
    const activeIndex = highlight < results.length ? highlight : 0;

    useEffect(() => {
        if (!showResults) return;
        const row = listRef.current?.children[activeIndex] as HTMLElement | undefined;
        row?.scrollIntoView({ block: "nearest" });
    }, [showResults, activeIndex]);

    useEffect(() => {
        if (!showResults) return;
        function onMouseDown(event: MouseEvent) {
            if (!wrapRef.current?.contains(event.target as Node | null)) setOpen(false);
        }
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [showResults]);

    function choose(app: DetectableApp) {
        if (disabled) return;
        onSelect(app);
        setQuery("");
        setOpen(false);
        setHighlight(0);
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === "Escape") {
            if (open || query !== "") {
                event.preventDefault();
                event.stopPropagation();
            }
            setOpen(false);
            setQuery("");
            return;
        }
        if (results.length === 0) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setHighlight(Math.min(activeIndex + 1, results.length - 1));
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setHighlight(Math.max(activeIndex - 1, 0));
        } else if (event.key === "Enter" && showResults) {
            event.preventDefault();
            const picked = results[activeIndex];
            if (picked != null) choose(picked.app);
        }
    }

    if (selected != null) {
        return (
            <div className={cl("picked")}>
                <div className={cl("picked-text")}>
                    <span className={cl("picked-name")}>{selected.name}</span>
                    <span className={cl("picked-meta")}>{Farmer.executableFor(selected)}</span>
                </div>
                <button type="button" className={cl("ghost")} onClick={() => onSelect(null)} disabled={disabled}>
                    {emptyPlaceholder != null ? t("Auto-rotate", "Otomatik değiştir") : t("Change", "Değiştir")}
                </button>
            </div>
        );
    }

    const placeholder = error != null
        ? t("Game list unavailable", "Oyun listesi alınamadı")
        : apps == null
            ? t("Loading Discord's game list", "Discord oyun listesi yükleniyor")
            : (emptyPlaceholder ?? `Search ${apps.length.toLocaleString()} Windows games`);

    return (
        <div className={cl("search")} ref={wrapRef}>
            <span className={cl("input-wrap")}>
                <input
                    className={cl("input")}
                    value={query}
                    placeholder={placeholder}
                    disabled={disabled || apps == null}
                    spellCheck={false}
                    role="combobox"
                    aria-expanded={showResults}
                    aria-controls={listIdRef.current}
                    aria-label={t("Search for a game", "Oyun ara")}
                    onFocus={() => setOpen(true)}
                    onChange={event => {
                        setQuery(event.currentTarget.value);
                        setOpen(true);
                        setHighlight(0);
                    }}
                    onKeyDown={onKeyDown}
                />
                {query !== "" && !disabled && (
                    <button
                        type="button"
                        className={cl("clear")}
                        aria-label={t("Clear search", "Aramayı temizle")}
                        onClick={() => {
                            setQuery("");
                            setOpen(false);
                        }}
                    >
                        ×
                    </button>
                )}
            </span>
            {showResults && (
                <div className={cl("results")} id={listIdRef.current} role="listbox" ref={listRef}>
                    {results.map((item, index) => (
                        <button
                            key={item.app.id}
                            type="button"
                            role="option"
                            disabled={disabled}
                            aria-selected={index === activeIndex}
                            className={cl("result", { "result-active": index === activeIndex })}
                            onMouseEnter={() => setHighlight(index)}
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => choose(item.app)}
                        >
                            <span className={cl("result-name")}>{item.app.name}</span>
                            <span className={cl("result-meta")}>{item.exe}</span>
                        </button>
                    ))}
                </div>
            )}
            {open && !disabled && query.trim().length >= 2 && results.length === 0 && apps != null && (
                <span className={cl("field-note")}>{t("No Windows game in Discord's catalog matches that name.", "Discord kataloğunda eşleşen Windows oyunu yok.")}</span>
            )}
        </div>
    );
}

function MultiGamePicker({ apps, error, selected, max, onChange, disabled, emptyPlaceholder }: {
    apps: DetectableApp[] | null;
    error: string | null;
    selected: DetectableApp[];
    max: number;
    onChange: (apps: DetectableApp[]) => void;
    disabled: boolean;
    emptyPlaceholder?: string;
}) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [highlight, setHighlight] = useState(0);
    const wrapRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const listIdRef = useRef<string>("");
    if (listIdRef.current === "") listIdRef.current = `vc-badge-farmer-results-${++pickerIdCounter}`;

    const selectedIds = useMemo(() => new Set(selected.map(a => a.id)), [selected]);
    const atLimit = selected.length >= max;

    const indexed = useMemo<IndexedApp[]>(() => {
        if (apps == null) return [];
        return apps.map(app => ({
            app,
            lower: app.name.toLowerCase(),
            aliases: (app.aliases ?? []).map(alias => alias.toLowerCase()),
            exe: Farmer.executableFor(app)
        }));
    }, [apps]);

    const results = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (indexed.length === 0 || needle.length < 2) return [];

        const matches: IndexedApp[] = [];
        for (const item of indexed) {
            if (selectedIds.has(item.app.id)) continue;
            if (item.lower.includes(needle) || item.aliases.some(alias => alias.includes(needle))) {
                matches.push(item);
            }
        }

        matches.sort((left, right) => {
            const leftExact = Number(left.lower === needle);
            const rightExact = Number(right.lower === needle);
            if (leftExact !== rightExact) return rightExact - leftExact;

            const leftPrefix = Number(left.lower.startsWith(needle));
            const rightPrefix = Number(right.lower.startsWith(needle));
            if (leftPrefix !== rightPrefix) return rightPrefix - leftPrefix;

            return left.app.name.length - right.app.name.length || left.app.name.localeCompare(right.app.name);
        });

        return matches.slice(0, MAX_RESULTS);
    }, [indexed, query, selectedIds]);

    useEffect(() => {
        if (disabled || atLimit) setOpen(false);
    }, [disabled, atLimit]);

    const showResults = !disabled && !atLimit && open && results.length > 0;
    const activeIndex = highlight < results.length ? highlight : 0;

    useEffect(() => {
        if (!showResults) return;
        const row = listRef.current?.children[activeIndex] as HTMLElement | undefined;
        row?.scrollIntoView({ block: "nearest" });
    }, [showResults, activeIndex]);

    useEffect(() => {
        if (!showResults) return;
        function onMouseDown(event: MouseEvent) {
            if (!wrapRef.current?.contains(event.target as Node | null)) setOpen(false);
        }
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [showResults]);

    function addGame(app: DetectableApp) {
        if (disabled || atLimit || selectedIds.has(app.id)) return;
        onChange([...selected, app]);
        setQuery("");
        setOpen(false);
        setHighlight(0);
    }

    function removeGame(id: string) {
        if (disabled) return;
        onChange(selected.filter(a => a.id !== id));
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === "Escape") {
            if (open || query !== "") {
                event.preventDefault();
                event.stopPropagation();
            }
            setOpen(false);
            setQuery("");
            return;
        }
        if (results.length === 0) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setHighlight(Math.min(activeIndex + 1, results.length - 1));
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setHighlight(Math.max(activeIndex - 1, 0));
        } else if (event.key === "Enter" && showResults) {
            event.preventDefault();
            const picked = results[activeIndex];
            if (picked != null) addGame(picked.app);
        }
    }

    const placeholder = error != null
        ? t("Game list unavailable", "Oyun listesi alınamadı")
        : apps == null
            ? t("Loading Discord's game list", "Discord oyun listesi yükleniyor")
            : atLimit
                ? `Maximum ${max} games pinned`
                : selected.length > 0
                    ? `Add another game (${selected.length}/${max} pinned)`
                    : (emptyPlaceholder ?? `Auto-pick games (or search to pin up to ${max})`);

    return (
        <div className={cl("search")} ref={wrapRef}>
            {selected.length > 0 && (
                <div className={cl("chips")}>
                    {selected.map(app => (
                        <span key={app.id} className={cl("chip")} title={Farmer.executableFor(app)}>
                            <span className={cl("chip-name")}>{app.name}</span>
                            <button
                                type="button"
                                className={cl("chip-remove")}
                                aria-label={`Remove ${app.name}`}
                                disabled={disabled}
                                onClick={() => removeGame(app.id)}
                            >
                                ×
                            </button>
                        </span>
                    ))}
                    <button
                        type="button"
                        className={cl("ghost", "ghost-sm")}
                        disabled={disabled}
                        onClick={() => onChange([])}
                    >
                        {t("Auto-rotate", "Otomatik değiştir")}
                    </button>
                </div>
            )}
            <span className={cl("input-wrap")}>
                <input
                    className={cl("input")}
                    value={query}
                    placeholder={placeholder}
                    disabled={disabled || apps == null || atLimit}
                    spellCheck={false}
                    role="combobox"
                    aria-expanded={showResults}
                    aria-controls={listIdRef.current}
                    aria-label={t("Search to pin up to 5 games", "En fazla 5 oyun sabitlemek için ara")}
                    onFocus={() => setOpen(true)}
                    onChange={event => {
                        setQuery(event.currentTarget.value);
                        setOpen(true);
                        setHighlight(0);
                    }}
                    onKeyDown={onKeyDown}
                />
                {query !== "" && !disabled && (
                    <button
                        type="button"
                        className={cl("clear")}
                        aria-label={t("Clear search", "Aramayı temizle")}
                        onClick={() => {
                            setQuery("");
                            setOpen(false);
                        }}
                    >
                        ×
                    </button>
                )}
            </span>
            {showResults && (
                <div className={cl("results")} id={listIdRef.current} role="listbox" ref={listRef}>
                    {results.map((item, index) => (
                        <button
                            key={item.app.id}
                            type="button"
                            role="option"
                            disabled={disabled}
                            aria-selected={index === activeIndex}
                            className={cl("result", { "result-active": index === activeIndex })}
                            onMouseEnter={() => setHighlight(index)}
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => addGame(item.app)}
                        >
                            <span className={cl("result-name")}>{item.app.name}</span>
                            <span className={cl("result-meta")}>{item.exe}</span>
                        </button>
                    ))}
                </div>
            )}
            {open && !disabled && !atLimit && query.trim().length >= 2 && results.length === 0 && apps != null && (
                <span className={cl("field-note")}>{t("No Windows game in Discord's catalog matches that name.", "Discord kataloğunda eşleşen Windows oyunu yok.")}</span>
            )}
        </div>
    );
}

interface LiveView {
    title: string;
    detail: string | null;
    rightNote: string | null;
    current: number;
    target: number;
    unit: string;
    paused: boolean;
    viewerMode?: boolean;
}

function liveView(status: FarmerStatus): LiveView {
    if (status.mode === "VIEWER") {
        const active = status.watchingOwner != null;
        return {
            title: t("Viewer Helper", "İzleyici yardımcısı"),
            detail: active ? t("Keeping incoming stream active and unpaused", "Gelen yayın açık tutuluyor") : t("Standing by for a Go Live stream in this call", "Bu aramada yayın bekleniyor"),
            rightNote: null,
            current: 0,
            target: 0,
            unit: "",
            paused: !active,
            viewerMode: true
        };
    }

    const game = status.activeGame?.name ?? null;
    const errorNote = status.errors > 0
        ? `${status.errors} failed ${status.errors === 1 ? "request" : "requests"}`
        : null;

    const liveExtraCount = Math.max(0, status.concurrentGames - 1);
    const liveBeatsSuffix = status.liveHeartbeats > 0
        ? ` · ${status.liveHeartbeats} ${status.liveHeartbeats === 1 ? "heartbeat" : "heartbeats"}`
        : "";
    const liveGameLabel = game == null
        ? t("Starting game presence", "Oyun durumu başlatılıyor")
        : liveExtraCount > 0
            ? `Playing ${game} + ${liveExtraCount} more${liveBeatsSuffix}`
            : `Playing ${game}${liveBeatsSuffix}`;
    const liveRemainingSec = Math.max(0, (status.hoursTarget - status.hoursCredited) * 3_600);
    const liveRightNote = !status.livePaused && liveRemainingSec > 0
        ? `${formatDuration(liveRemainingSec).replace(/^about /, "~")} left`
        : null;

    const liveTime: LiveView = {
        title: t("Game Time · Live Idle", "Oyun süresi · Canlı"),
        detail: status.livePaused ? t("Paused · check Activity Privacy above", "Duraklatıldı · Etkinlik gizliliğini kontrol et") : liveGameLabel,
        rightNote: liveRightNote ?? errorNote,
        current: status.hoursCredited,
        target: status.hoursTarget,
        unit: "hours",
        paused: status.livePaused
    };

    const burstDetail = status.gamesTarget > 0 && status.mode !== "VARIETY"
        ? `${status.gamesCredited}/${status.gamesTarget} batch games · ${game ?? t("Starting", "Başlatılıyor")}`
        : game;

    const streamRemainingSec = Math.max(0, (status.streamTarget - status.streamHours) * 3_600);
    const streamRightNote = !status.streamPaused && (status.streamViewers ?? 0) > 0 && streamRemainingSec > 0
        ? `${formatDuration(streamRemainingSec).replace(/^about /, "~")} left`
        : null;

    const viewersBase = status.streamViewers == null
        ? t("Starting Go Live", "Yayın başlatılıyor")
        : status.streamPaused
            ? t("Paused · waiting for a viewer", "Duraklatıldı · İzleyici bekleniyor")
            : status.streamViewers === 1 ? t("1 viewer · unpaused", "1 izleyici · etkin") : `${status.streamViewers} viewers · unpaused`;
    const viewers = game != null && status.streamViewers != null && !status.streamPaused
        ? `${viewersBase} · Playing ${game}`
        : viewersBase;

    const time: LiveView = {
        title: t("Game Time · Fast Burst", "Oyun süresi · Hızlı"),
        detail: burstDetail,
        rightNote: errorNote,
        current: status.hoursCredited,
        target: status.hoursTarget,
        unit: "hours",
        paused: false
    };
    const variety: LiveView = {
        title: t("Variety", "Çeşitlilik"),
        detail: game,
        rightNote: errorNote,
        current: status.gamesCredited,
        target: status.gamesTarget,
        unit: "games",
        paused: false
    };
    const stream: LiveView = {
        title: t("Streaming", "Yayın"),
        detail: viewers,
        rightNote: streamRightNote ?? errorNote,
        current: status.streamHours,
        target: status.streamTarget,
        unit: "hours",
        paused: status.streamPaused
    };

    switch (status.mode) {
        case "LIVE_TIME": return liveTime;
        case "GAME_TIME": return time;
        case "VARIETY": return variety;
        case "STREAM": return stream;
        default: {
            if (status.phase === "LIVE_TIME") {
                return { ...liveTime, title: t("Step 2 of 2 · Live Game Time", "2/2 · Canlı oyun süresi") };
            }
            if (status.phase === "STREAM" || status.streamTarget > 0) {
                return { ...stream, title: t("Step 2 of 2 · Streaming", "2/2 · Yayın") };
            }
            if (status.hoursTarget > 0) {
                return { ...liveTime, title: t("Step 2 of 2 · Live Game Time", "2/2 · Canlı oyun süresi") };
            }
            return { ...variety, title: t("Step 1 of 2 · Game Variety", "1/2 · Oyun çeşitliliği") };
        }
    }
}

function LiveCard({ status }: { status: FarmerStatus; }) {
    const view = liveView(status);
    const pct = view.target > 0 ? Math.min(100, (view.current / view.target) * 100) : 0;
    const formattedCurrent = view.unit === "hours" && (!Number.isInteger(view.target) || view.target - view.current < 1)
        ? (Math.round(view.current * 10) / 10).toLocaleString()
        : formatCount(view.current);

    return (
        <section className={cl("live")}>
            <div className={cl("live-head")}>
                <div className={cl("live-title")}>
                    <span className={cl("pulse", { "pulse-paused": view.paused })} />
                    <span>{view.title}</span>
                </div>
                <Button variant="dangerSecondary" size="small" onClick={Farmer.stop}>{t("Stop", "Durdur")}</Button>
            </div>

            {view.viewerMode ? (
                <div className={cl("live-figure")}>
                    <span className={cl("live-status-text")}>
                        {status.watchingOwner != null ? t("Watching live", "Canlı izleniyor") : t("Waiting for stream", "Yayın bekleniyor")}
                    </span>
                </div>
            ) : (
                <>
                    <div className={cl("live-figure")}>
                        <span className={cl("live-number")}>{formattedCurrent}</span>
                        <span className={cl("live-target")}>{t("of", "/")} {view.target.toLocaleString()} {view.unit}</span>
                        <span className={cl("live-pct")}>{Math.floor(pct)}%</span>
                    </div>

                    <div className={cl("bar")}>
                        <div className={cl("bar-fill", { "bar-fill-active": pct > 0 })} style={{ width: `${pct}%` }} />
                    </div>
                </>
            )}

            <div className={cl("live-foot")}>
                <span className={cl("live-detail")}>{view.detail ?? t("Starting", "Başlatılıyor")}</span>
                {view.rightNote != null && <span className={cl("live-detail", "live-right-note")}>{view.rightNote}</span>}
            </div>

            {status.lastError != null && <div className={cl("callout", "callout-warn")}>{status.lastError}</div>}
        </section>
    );
}

function DoneCard({ message, error }: { message: string | null; error: string | null; }) {
    if (message == null && error == null) return null;
    const failed = message == null;

    return (
        <section className={cl("done", { "done-failed": failed })}>
            <span className={cl("done-mark")} aria-hidden="true">{failed ? "!" : "\u2713"}</span>
            <span className={cl("done-text")}>{message ?? error}</span>
            <button type="button" className={cl("ghost")} onClick={Farmer.dismissFinished}>{t("Dismiss", "Kapat")}</button>
        </section>
    );
}

function Tabs({ value, onChange }: { value: Tab; onChange: (tab: Tab) => void; }) {
    const index = TABS.findIndex(tab => tab.id === value);
    const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const nextIndex = (index + step + TABS.length) % TABS.length;
        onChange(TABS[nextIndex].id);
        buttonRefs.current[nextIndex]?.focus();
    }

    return (
        <div className={cl("tabs")} role="tablist" onKeyDown={onKeyDown}>
            <span
                className={cl("tabs-thumb")}
                style={{ width: `calc((100% - 8px) / ${TABS.length})`, transform: `translateX(${index * 100}%)` }}
            />
            {TABS.map((tab, tabIndex) => (
                <button
                    key={tab.id}
                    ref={el => { buttonRefs.current[tabIndex] = el; }}
                    type="button"
                    role="tab"
                    aria-selected={tab.id === value}
                    tabIndex={tab.id === value ? 0 : -1}
                    className={cl("tab", { "tab-on": tab.id === value })}
                    onClick={() => onChange(tab.id)}
                >
                    {t(tab.label, { time: "Oyun süresi", variety: "Çeşitlilik", stream: "Yayın", all: "Tümü" }[tab.id])}
                </button>
            ))}
        </div>
    );
}

function Panel({ intro, children, action }: { intro: string; children?: ReactNode; action: ReactNode; }) {
    return (
        <div className={cl("panel")} role="tabpanel">
            <p className={cl("intro")}>{intro}</p>
            {children}
            <div className={cl("action")}>{action}</div>
        </div>
    );
}

function StartButton({ label, eta, disabled, onClick }: { label: string; eta: string | null; disabled: boolean; onClick: () => void; }) {
    return (
        <>
            <Button className={cl("start")} disabled={disabled} onClick={onClick}>{label}</Button>
            {eta != null && <span className={cl("eta")}>{eta}</span>}
        </>
    );
}

interface SourceOption {
    id: string;
    label: string;
    tag: string;
}

interface PopoverCoords {
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
}

function SourcePicker({ sources, value, loading, disabled, onChange }: {
    sources: DesktopSource[];
    value: string;
    loading: boolean;
    disabled: boolean;
    onChange: (id: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [highlight, setHighlight] = useState(0);
    const [coords, setCoords] = useState<PopoverCoords | null>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const turkish = isTurkish();
    const options = useMemo<SourceOption[]>(() => [
        { id: "", label: t("Main screen", "Ana ekran"), tag: t("Auto", "Otomatik") },
        ...sources.map(source => ({
            id: source.id,
            label: source.name,
            tag: source.kind === "screen" ? t("Screen", "Ekran") : t("Window", "Pencere")
        }))
    ], [sources, turkish]);

    const selectedIndex = Math.max(0, options.findIndex(option => option.id === value));
    const current = options[selectedIndex] ?? options[0];
    const activeIndex = highlight < options.length ? highlight : selectedIndex;

    function updatePosition() {
        const button = triggerRef.current;
        if (button == null) return;
        const rect = button.getBoundingClientRect();
        const margin = 12;
        const gap = 6;
        const width = Math.min(Math.max(rect.width, 260), window.innerWidth - margin * 2);
        const left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
        const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
        const spaceAbove = rect.top - margin - gap;
        const desired = Math.min(240, options.length * 36 + 12);

        if (spaceBelow < desired && spaceAbove > spaceBelow) {
            setCoords({
                bottom: window.innerHeight - rect.top + gap,
                left,
                width,
                maxHeight: Math.max(120, Math.min(260, spaceAbove))
            });
        } else {
            setCoords({
                top: rect.bottom + gap,
                left,
                width,
                maxHeight: Math.max(120, Math.min(260, spaceBelow))
            });
        }
    }

    useLayoutEffect(() => {
        if (!open) return;
        updatePosition();
    }, [open, options.length]);

    useEffect(() => {
        if (!open) return;

        function onMouseDown(event: MouseEvent) {
            const target = event.target as Node | null;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        }

        function onKey(event: globalThis.KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                triggerRef.current?.focus();
            }
        }

        function onViewportChange(event: Event) {
            if (event.type === "scroll" && menuRef.current?.contains(event.target as Node | null)) return;
            updatePosition();
        }

        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("resize", onViewportChange);
        window.addEventListener("scroll", onViewportChange, true);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKey, true);
            window.removeEventListener("resize", onViewportChange);
            window.removeEventListener("scroll", onViewportChange, true);
        };
    }, [open, options.length]);

    useEffect(() => {
        if (!open) return;
        const row = menuRef.current?.children[activeIndex] as HTMLElement | undefined;
        row?.scrollIntoView({ block: "nearest" });
    }, [open, activeIndex]);

    useEffect(() => {
        if (disabled) setOpen(false);
    }, [disabled]);

    function pick(option: SourceOption) {
        onChange(option.id);
        setOpen(false);
        triggerRef.current?.focus();
    }

    function toggle() {
        if (disabled || loading) return;
        setHighlight(selectedIndex);
        setOpen(prev => !prev);
    }

    function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (disabled || loading) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            if (!open) {
                setHighlight(selectedIndex);
                setOpen(true);
            } else {
                setHighlight(Math.min(activeIndex + 1, options.length - 1));
            }
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) {
                setHighlight(selectedIndex);
                setOpen(true);
            } else {
                setHighlight(Math.max(activeIndex - 1, 0));
            }
        } else if ((event.key === "Enter" || event.key === " ") && open) {
            event.preventDefault();
            const chosen = options[activeIndex];
            if (chosen != null) pick(chosen);
        } else if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
        }
    }

    const menu = open && coords != null && typeof document !== "undefined"
        ? ReactDOM.createPortal(
            <div
                ref={menuRef}
                role="listbox"
                aria-label={t("Stream capture source", "Yayın kaynağı")}
                className={cl("popover")}
                style={{
                    top: coords.top,
                    bottom: coords.bottom,
                    left: coords.left,
                    width: coords.width,
                    maxHeight: coords.maxHeight
                }}
            >
                {options.map((option, index) => {
                    const isSelected = option.id === value;
                    const isActive = index === activeIndex;
                    return (
                        <button
                            key={option.id || "__auto__"}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={cl("option", { "option-active": isActive, "option-selected": isSelected })}
                            onMouseEnter={() => setHighlight(index)}
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => pick(option)}
                        >
                            <span className={cl("option-label")}>{option.label}</span>
                            <span className={cl("option-right")}>
                                <span className={cl("option-tag")}>{option.tag}</span>
                                {isSelected && <span className={cl("option-check")} aria-hidden="true">{"\u2713"}</span>}
                            </span>
                        </button>
                    );
                })}
            </div>,
            document.body
        )
        : null;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                role="combobox"
                aria-expanded={open}
                aria-haspopup="listbox"
                aria-label={t("Stream capture source", "Yayın kaynağı")}
                disabled={disabled || loading}
                className={cl("picker-btn", { "picker-btn-open": open })}
                onClick={toggle}
                onKeyDown={onTriggerKeyDown}
            >
                <span className={cl("picker-label")}>
                    {loading ? t("Loading sources...", "Kaynaklar yükleniyor…") : current.label}
                </span>
                <svg
                    className={cl("picker-chevron", { "picker-chevron-open": open })}
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                >
                    <path
                        d="M6 9L12 15L18 9"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
            </button>
            {menu}
        </>
    );
}

export function BadgeFarmerDashboard({ isModal = false }: { isModal?: boolean; } = {}): JSX.Element {
    const { apps, error: catalogueError, retry: retryCatalogue } = useCatalogue();
    const { status, progress } = useFarmerState();
    const refreshView = useForceUpdater();
    useEffect(() => watchLanguage(refreshView), [refreshView]);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [tab, setTab] = useState<Tab>("time");
    const [timeStrategy, setTimeStrategy] = useState<TimeStrategy>("live");
    const [goalMode, setGoalMode] = useState<GoalMode>("delta");
    const [liveSelectedApps, setLiveSelectedApps] = useState<DetectableApp[]>([]);
    const [liveTarget, setLiveTarget] = useState("1");
    const [liveTouched, setLiveTouched] = useState(false);
    const [liveConcurrent, setLiveConcurrent] = useState("1");
    const [selected, setSelected] = useState<DetectableApp | null>(null);
    const [spreadTarget, setSpreadTarget] = useState(String(Farmer.ETERNAL_HOURS));
    const [hoursPerGame, setHoursPerGame] = useState(String(Farmer.DEFAULT_HOURS_PER_GAME));
    const [singleTarget, setSingleTarget] = useState(String(Farmer.DEFAULT_SINGLE_GAME_HOURS));
    const [singleChunk, setSingleChunk] = useState(String(Farmer.DEFAULT_HOURS_PER_GAME));
    const [varietyCount, setVarietyCount] = useState(String(Farmer.UNIVERSALIST_GAMES));
    const [varietyMinutes, setVarietyMinutes] = useState(String(Farmer.DEFAULT_VARIETY_MINUTES));
    const [streamTarget, setStreamTarget] = useState("1");
    const [streamTouched, setStreamTouched] = useState(false);
    const [selectedSourceId, setSelectedSourceId] = useState("");
    const [lowPower, setLowPower] = useState(true);
    const [checkpoint, setCheckpoint] = useState(false);
    const [idleWithStream, setIdleWithStream] = useState(false);
    const [streamCoGame, setStreamCoGame] = useState<DetectableApp | null>(null);
    const [copiedAlt, setCopiedAlt] = useState(false);

    const busy = status.mode !== "IDLE" || status.starting;
    const subtractExisting = goalMode === "delta";
    const personalization = isPersonalizationEnabled();
    const noTrackState = Farmer.getNoTrackStreamState();
    const gamePrivacy = Farmer.getGamePrivacyState();
    const voice = useVoiceReadiness(tab === "stream" || tab === "all");
    const streamSources = useStreamSources(tab === "stream");

    useEffect(() => () => {
        if (copyTimerRef.current != null) clearTimeout(copyTimerRef.current);
    }, []);

    // Advance default Live Game Time target to the user's next unearned tier once progress syncs.
    useEffect(() => {
        if (!subtractExisting || liveTouched || progress.time.current <= 0) return;
        const nextAt = progress.time.nextTier?.at ?? Farmer.ETERNAL_HOURS;
        setLiveTarget(String(nextAt));
    }, [progress.time.current, progress.time.nextTier, liveTouched, subtractExisting]);

    // Advance default Stream target to the user's next unearned tier once progress syncs.
    useEffect(() => {
        if (!subtractExisting || streamTouched || progress.stream.current <= 0) return;
        const nextAt = progress.stream.nextTier?.at ?? Farmer.ETERNAL_HOURS;
        setStreamTarget(String(nextAt));
    }, [progress.stream.current, progress.stream.nextTier, streamTouched, subtractExisting]);

    useEffect(() => {
        if (selectedSourceId === "" || streamSources.loading || streamSources.sources.length === 0) return;
        if (!streamSources.sources.some(item => item.id === selectedSourceId)) {
            setSelectedSourceId("");
        }
    }, [selectedSourceId, streamSources.loading, streamSources.sources]);

    const liveHours = parseNumber(liveTarget, 0.1, Farmer.MAX_TARGET_HOURS, false);
    const concurrentCount = parseNumber(liveConcurrent, 1, Farmer.MAX_CONCURRENT_LIVE_GAMES, true);

    const perGame = parseNumber(hoursPerGame, 1, Farmer.MAX_CHUNK_HOURS, true);
    const maxSpreadHours = apps != null && perGame != null ? apps.length * perGame : Farmer.MAX_TARGET_HOURS;
    const spreadHours = parseNumber(spreadTarget, 1, Math.max(1, maxSpreadHours), false);

    const singleHours = parseNumber(singleTarget, 1, Farmer.MAX_TARGET_HOURS, false);
    const chunk = parseNumber(singleChunk, 1, Farmer.MAX_CHUNK_HOURS, true);

    const games = parseNumber(varietyCount, 1, apps?.length ?? 1_000, true);
    const minutes = parseNumber(varietyMinutes, 1, 1_440, false);
    const streamHours = parseNumber(streamTarget, 0.1, Farmer.MAX_TARGET_HOURS, false);

    const activeSource = streamSources.sources.find(item => item.id === selectedSourceId) ?? null;
    const sharingFullScreen = activeSource == null || activeSource.kind === "screen";

    const liveNeededHours = liveHours == null
        ? null
        : subtractExisting ? Math.max(0, liveHours - progress.time.current) : liveHours;
    const effectiveConcurrent = liveSelectedApps.length > 0 ? liveSelectedApps.length : (concurrentCount ?? 1);

    const spreadNeededHours = spreadHours == null
        ? null
        : subtractExisting ? Math.max(0, spreadHours - progress.time.current) : spreadHours;
    const spreadGamesCount = spreadNeededHours != null && perGame != null && spreadNeededHours > 0
        ? Math.min(apps?.length ?? Infinity, Math.max(1, Math.ceil(spreadNeededHours / perGame)))
        : 0;
    const spreadBatches = spreadGamesCount > 0 ? Math.ceil(spreadGamesCount / Farmer.BATCH_SIZE) : 0;

    const singleBatches = singleHours != null && chunk != null
        ? Math.ceil(Math.ceil(singleHours / chunk) / Farmer.BATCH_SIZE)
        : null;
    const todaySingleSent = selected != null ? Farmer.getTodaySingleGameHours(selected.id) : 0;

    const varietyNeeded = games == null
        ? null
        : subtractExisting ? Math.max(0, games - progress.variety.current) : games;
    const varietyBatches = varietyNeeded != null && varietyNeeded > 0
        ? Math.ceil(varietyNeeded / Farmer.BATCH_SIZE)
        : 0;

    const streamNeeded = streamHours == null
        ? null
        : subtractExisting ? Math.max(0, streamHours - progress.stream.current) : streamHours;

    const allMissingHours = Math.max(0, Farmer.ETERNAL_HOURS - progress.time.current);
    const allMissingGames = Math.max(0, Farmer.UNIVERSALIST_GAMES - progress.variety.current);
    const allMissingStream = Math.max(0, Farmer.ETERNAL_HOURS - progress.stream.current);
    const allBatches = allMissingGames > 0 ? Math.ceil(allMissingGames / Farmer.BATCH_SIZE) : 0;

    async function copyAltScript() {
        try {
            await copyToClipboard(Farmer.ALT_WATCH_SNIPPET);
            setCopiedAlt(true);
            showToast({ text: t("Copied alt auto-watch script. Paste it into your alt's DevTools console.", "Yardımcı betik kopyalandı. İkinci hesabın geliştirici konsoluna yapıştır."), variant: "success" });
            if (copyTimerRef.current != null) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopiedAlt(false), 2_500);
        } catch {
            showToast({ text: t("Could not copy script to clipboard.", "Betik panoya kopyalanamadı."), variant: "critical" });
        }
    }

    function fixNoTrack() {
        if (Farmer.enableNoTrackBadgeTracking()) {
            refreshView();
            showToast({ text: t("Enabled badge tracking in NoTrack. Reload Discord to apply.", "NoTrack rozet takibi açıldı. Discord’u yeniden yükle."), variant: "success" });
        } else {
            showToast({ text: t("Could not update NoTrack settings automatically. Open Plugins › NoTrack manually.", "NoTrack ayarları değiştirilemedi. Eklentiler › NoTrack bölümünü aç."), variant: "critical" });
        }
    }

    function fixActivitySharing() {
        void Farmer.enableGameActivitySharing().then(ok => {
            refreshView();
            if (ok) showToast({ text: t("Enabled Discord activity sharing.", "Etkinlik paylaşımı açıldı."), variant: "success" });
            else showToast({ text: t("Could not enable activity sharing. Turn it on under Activity Privacy.", "Etkinlik paylaşımı açılamadı. Etkinlik Gizliliği bölümünü kontrol et."), variant: "critical" });
        });
    }

    function fixInvisibleStatus() {
        void Farmer.setVisibleOnlineStatus().then(ok => {
            refreshView();
            if (ok) showToast({ text: t("Switched Discord status to Online.", "Durum çevrimiçi olarak değiştirildi."), variant: "success" });
            else showToast({ text: t("Could not change Discord status. Switch off Invisible manually.", "Discord durumu değiştirilemedi. Görünmez modunu elle kapat."), variant: "critical" });
        });
    }

    const voiceStatusText = voice.problem != null
        ? voice.problem
        : voice.peersInChannel > 0
            ? `Connected to ${voice.channelName} · ${voice.peersInChannel} other ${voice.peersInChannel === 1 ? "person" : "people"} in call`
            : `Connected to ${voice.channelName} · alone in call (bring an alt so hours count)`;

    const activeTimeValue = timeStrategy === "live"
        ? (liveHours != null && !subtractExisting ? progress.time.current + liveHours : liveHours)
        : timeStrategy === "spread"
            ? (spreadHours != null && !subtractExisting ? progress.time.current + spreadHours : spreadHours)
            : (singleHours != null ? progress.time.current + singleHours : null);

    const liveAlreadyMet = liveNeededHours != null && liveNeededHours * 3_600_000 < 30_000;
    const spreadAlreadyMet = spreadNeededHours != null && spreadNeededHours * 3_600_000 < 60_000;
    const varietyAlreadyMet = varietyNeeded != null && varietyNeeded <= 0;
    const streamAlreadyMet = streamNeeded != null && streamNeeded * 3_600_000 < 30_000;
    const allAlreadyMet = allMissingHours * 3_600_000 < 60_000 && allMissingGames <= 0 && allMissingStream * 3_600_000 < 30_000;

    const liveBlocker = noTrackState !== "ok"
        ? t("Enable badge tracking in NoTrack above", "NoTrack’te rozet takibini aç")
        : (liveSelectedApps.length === 0 && apps == null ? t("Loading game catalog...", "Oyun kataloğu yükleniyor…") : null);

    const streamBlocker = voice.problem != null
        ? voice.problem
        : noTrackState !== "ok"
            ? t("Enable badge tracking in NoTrack above", "NoTrack’te rozet takibini aç")
            : null;

    return (
        <div className={cl("root", { "root-modal": isModal })}>
            {!isModal && (
                <header className={cl("header")}>
                    <div>
                        <h2 className={cl("title")}>Badge Farmer</h2>
                        <p className={cl("subtitle")}>{t("Pick a badge, start a run, and keep Discord open.", "Bir rozet seç, oturumu başlat ve Discord’u açık tut.")}</p>
                    </div>
                    <span className={cl("status", { "status-on": busy })}>{busy ? t("Running", "Çalışıyor") : t("Idle", "Beklemede")}</span>
                </header>
            )}

            <ProgressOverview
                key={progress.userId}
                progress={progress}
                activeTab={tab}
                busy={busy}
                onSelectTab={setTab}
            />

            {personalization === false && (
                <div className={cl("callout", "callout-danger")}>
                    {t("Data personalization is off. Turn on \"Use data to personalize my Discord experience\" under Data & Privacy or Discord will drop these sessions.", "Veri kişiselleştirme kapalı. Discord bu oturumları kaydetmeyebilir. Veri ve Gizlilik ayarlarını kontrol et.")}
                </div>
            )}

            {status.mode !== "IDLE" && <LiveCard status={status} />}
            {status.mode === "IDLE" && <DoneCard message={status.finishedMessage} error={status.finishedMessage == null ? status.lastError : null} />}

            {catalogueError != null && (
                <div className={cl("callout", "callout-danger", "callout-row")}>
                    <span>{catalogueError}</span>
                    <button type="button" className={cl("ghost")} onClick={retryCatalogue}>{t("Retry", "Tekrar dene")}</button>
                </div>
            )}

            <Tabs value={tab} onChange={setTab} />

            {tab === "time" && (
                <Panel
                    key="time"
                    intro={
                        timeStrategy === "live"
                            ? t("Shows up to 5 Windows games as running in Discord so real playtime counts at 1x real-time while the app stays open.", "Discord’da en fazla 5 Windows oyununu açık gösterir. Uygulama açıkken süre gerçek zamanlı ilerler.")
                            : timeStrategy === "spread"
                                ? `Sends ${perGame ?? Farmer.DEFAULT_HOURS_PER_GAME}-hour play sessions across unused Windows games.`
                                : t("Logs sessions on one game. Discord caps single-game credit at about 24 hours per day.", "Tek bir oyunun oturumlarını kaydeder. Günlük sınır yaklaşık 24 saattir.")
                    }
                    action={
                        timeStrategy === "live" ? (
                            <StartButton
                                label={liveAlreadyMet ? t("Target reached", "Hedefe ulaşıldı") : t("Start Live Idle", "Canlı oturumu başlat")}
                                eta={
                                    liveAlreadyMet
                                        ? `At ${formatCount(progress.time.current)}h · pick a higher tier`
                                        : liveBlocker != null
                                            ? liveBlocker
                                            : liveNeededHours != null
                                                ? `${formatCount(liveNeededHours)}h remaining · ${formatDuration(liveNeededHours * 3_600)}`
                                                : null
                                }
                                disabled={
                                    busy
                                    || (liveSelectedApps.length === 0 && apps == null)
                                    || liveHours == null
                                    || (liveSelectedApps.length === 0 && concurrentCount == null)
                                    || noTrackState !== "ok"
                                    || liveAlreadyMet
                                }
                                onClick={() => void Farmer.startLiveGameTime(apps ?? [], liveHours!, {
                                    specificApps: liveSelectedApps.length > 0 ? liveSelectedApps : undefined,
                                    concurrentGames: effectiveConcurrent,
                                    subtractExisting
                                })}
                            />
                        ) : timeStrategy === "spread" ? (
                            <StartButton
                                label={spreadAlreadyMet ? t("Target reached", "Hedefe ulaşıldı") : t("Start Fast Spread", "Hızlı dağıtımı başlat")}
                                eta={
                                    spreadAlreadyMet
                                        ? `At ${formatCount(progress.time.current)}h · switch Goal mode to add more`
                                        : spreadNeededHours != null && spreadGamesCount > 0
                                            ? `+${formatCount(spreadNeededHours)}h across ${spreadGamesCount.toLocaleString()} games · ${formatDuration(spreadBatches * SECONDS_PER_BATCH)}`
                                            : null
                                }
                                disabled={busy || apps == null || spreadHours == null || perGame == null || spreadAlreadyMet}
                                onClick={() => void Farmer.startSpreadGameTime(apps!, spreadHours!, perGame!, subtractExisting)}
                            />
                        ) : (
                            <StartButton
                                label={selected == null ? t("Pick a game", "Oyun seç") : t(`Start ${selected.name}`, `${selected.name} başlat`)}
                                eta={singleBatches != null && singleHours != null ? `+${singleHours.toLocaleString()}h · ${formatDuration(singleBatches * SECONDS_PER_BATCH)}` : null}
                                disabled={busy || selected == null || singleHours == null || chunk == null}
                                onClick={() => void Farmer.startSingleGameTime(selected!, singleHours!, chunk!, false)}
                            />
                        )
                    }
                >
                    {!gamePrivacy.activitySharingEnabled && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("Activity sharing is off under Activity Privacy. Discord skips Game Time while your game status is hidden.", "Etkinlik paylaşımı kapalı. Oyun durumu gizliyken Discord oyun süresini saymaz.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixActivitySharing}>{t("Enable sharing", "Paylaşımı aç")}</button>
                        </div>
                    )}

                    {gamePrivacy.isInvisible && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Your Discord status is Invisible. Switch to Online, Idle, or Do Not Disturb so Discord records game presence.", "Görünmez modundasın. Discord’un oyun etkinliğini kaydetmesi için görünür bir durum seç.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixInvisibleStatus}>{t("Go Online", "Çevrimiçi ol")}</button>
                        </div>
                    )}

                    {!gamePrivacy.presenceEnabled && timeStrategy !== "live" && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Game presence is turned off in plugin settings. Enable it so Discord sees an active game session.", "Eklentide oyun durumu kapalı. Discord’un oturumu görmesi için aç.")}</span>
                            <button type="button" className={cl("ghost")} onClick={() => Farmer.setShowSpoofedPresence(true)}>{t("Show status", "Durumu göster")}</button>
                        </div>
                    )}

                    {timeStrategy === "live" && noTrackState === "disabled_in_settings" && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("NoTrack has badge tracking off, blocking Discord's native game heartbeats.", "NoTrack’te rozet takibi kapalı. Oyun etkinliği engelleniyor.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixNoTrack}>{t("Enable in NoTrack", "NoTrack’te aç")}</button>
                        </div>
                    )}

                    {timeStrategy === "live" && noTrackState === "needs_restart" && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Reload Discord once so NoTrack's badge tracking change takes effect.", "Değişikliğin uygulanması için Discord’u yeniden yükle.")}</span>
                            <button type="button" className={cl("ghost")} onClick={() => location.reload()}>{t("Reload", "Yeniden yükle")}</button>
                        </div>
                    )}

                    <ModePills
                        options={[
                            { id: "live", label: t("Live idle", "Canlı oturum") },
                            { id: "spread", label: t("Fast spread", "Hızlı dağıtım") },
                            { id: "single", label: t("Single game", "Tek oyun") }
                        ]}
                        value={timeStrategy}
                        disabled={busy}
                        onChange={setTimeStrategy}
                    />

                    {timeStrategy === "live" ? (
                        <>
                            <ModePills
                                options={[
                                    { id: "delta", label: t(`Reach target (resumes from ${formatCount(progress.time.current)}h)`, `Hedefe ulaş (${formatCount(progress.time.current)} saatten devam et)`) },
                                    { id: "add", label: t("Idle full duration on top", "Sürenin tamamını ekle") }
                                ]}
                                value={goalMode}
                                disabled={busy}
                                onChange={setGoalMode}
                            />
                            <MultiGamePicker
                                apps={apps}
                                error={catalogueError}
                                selected={liveSelectedApps}
                                max={Farmer.MAX_CONCURRENT_LIVE_GAMES}
                                onChange={setLiveSelectedApps}
                                disabled={busy}
                                emptyPlaceholder={t("Auto-pick games (or search to pin up to 5)", "Otomatik seç veya en fazla 5 oyun sabitle")}
                            />
                            <div className={cl("row")}>
                                <Field
                                    label={subtractExisting ? t("Target milestone", "Hedef seviye") : t("Hours to idle", "Oturum süresi")}
                                    suffix={t("hours", "saat")}
                                    value={liveTarget}
                                    disabled={busy}
                                    onChange={val => {
                                        setLiveTouched(true);
                                        setLiveTarget(val);
                                    }}
                                    hint={t("Saves progress across restarts (1x real-time)", "Yeniden başlatınca ilerleme korunur (gerçek zamanlı)")}
                                    error={liveHours == null ? `Use 0.1 to ${Farmer.MAX_TARGET_HOURS.toLocaleString()}` : null}
                                />
                                <Field
                                    label={t("Concurrent games", "Eş zamanlı oyunlar")}
                                    suffix={t("games", "oyun")}
                                    value={liveSelectedApps.length > 0 ? String(liveSelectedApps.length) : liveConcurrent}
                                    disabled={busy || liveSelectedApps.length > 0}
                                    onChange={setLiveConcurrent}
                                    hint={
                                        liveSelectedApps.length > 0
                                            ? `Pinned to ${liveSelectedApps.length} selected ${liveSelectedApps.length === 1 ? "game" : "games"} (1x Game Time)`
                                            : t("1 is normal; 2–5 show multiple games (Discord counts 1x real-time)", "Normal değer 1. Birden fazla oyunda da süre gerçek zamanlı ilerler.")
                                    }
                                    error={liveSelectedApps.length === 0 && concurrentCount == null ? `Whole number, 1 to ${Farmer.MAX_CONCURRENT_LIVE_GAMES}` : null}
                                />
                            </div>
                        </>
                    ) : timeStrategy === "spread" ? (
                        <>
                            <div className={cl("callout", "callout-warn")}>
                                {t("Discord patched instant /science Game Time in Nov 2026, so this mode usually only adds Game Variety now. Use Live idle for real Game Time hours.", "Kasım 2026 değişikliğinden sonra bu mod genellikle yalnızca oyun çeşitliliğini artırır.")}
                            </div>
                            <ModePills
                                options={[
                                    { id: "delta", label: t(`Reach target (subtracts ${formatCount(progress.time.current)}h)`, `Hedefe ulaş (${formatCount(progress.time.current)} saat düşülür)`) },
                                    { id: "add", label: t("Add full amount on top", "Tam miktarı ekle") }
                                ]}
                                value={goalMode}
                                disabled={busy}
                                onChange={setGoalMode}
                            />
                            <div className={cl("row")}>
                                <Field
                                    label={subtractExisting ? t("Target milestone", "Hedef seviye") : t("Hours to add", "Eklenecek saat")}
                                    suffix={t("hours", "saat")}
                                    value={spreadTarget}
                                    disabled={busy}
                                    onChange={setSpreadTarget}
                                    hint={
                                        spreadNeededHours != null
                                            ? (spreadAlreadyMet
                                                ? `Already at ${formatCount(progress.time.current)} hours`
                                                : `Queues ${formatCount(spreadNeededHours)}h across ${spreadGamesCount.toLocaleString()} unused games`)
                                            : undefined
                                    }
                                    error={spreadHours == null ? `Use 1 to ${maxSpreadHours.toLocaleString()}` : null}
                                />
                                <Field
                                    label={t("Hours per game", "Oyun başına saat")}
                                    suffix={t("hours", "saat")}
                                    value={hoursPerGame}
                                    disabled={busy}
                                    onChange={setHoursPerGame}
                                    hint={t("2 to 4 hours per game matches natural sessions", "Oyun başına 2–4 saat doğal oturumlara karşılık gelir")}
                                    error={perGame == null ? `Whole number, 1 to ${Farmer.MAX_CHUNK_HOURS}` : null}
                                />
                            </div>
                        </>
                    ) : (
                        <>
                            <div className={cl("callout", "callout-warn")}>
                                {t("Discord patched instant /science Game Time in Nov 2026. Use Live idle (with a pinned game) for real hours.", "Kasım 2026 değişikliğinden sonra anlık oyun süresi kullanılamıyor.")}
                            </div>
                            <GamePicker apps={apps} error={catalogueError} selected={selected} onSelect={setSelected} disabled={busy} />
                            {selected != null && todaySingleSent > 0 && (
                                <div className={cl("callout", "callout-warn")}>
                                    Queued {todaySingleSent}h on {selected.name} today (UTC). Discord caps single-game credit around 24 hours per day.
                                </div>
                            )}
                            {singleHours != null && singleHours > 24 && (
                                <div className={cl("callout", "callout-warn")}>
                                    {t("Discord discards extra hours past ~24 hours per game per day. Switch to \"Live idle\" above for real-time milestones.", "Discord oyun başına günlük yaklaşık 24 saati aşan süreyi saymaz.")}
                                </div>
                            )}
                            <div className={cl("row")}>
                                <Field
                                    label={t("Hours to send today", "Bugün gönderilecek saat")}
                                    suffix={t("hours", "saat")}
                                    value={singleTarget}
                                    disabled={busy}
                                    onChange={setSingleTarget}
                                    hint={t("24 hours max credited per day on one title", "Tek oyun için günlük sınır 24 saat")}
                                    error={singleHours == null ? `Use 1 to ${Farmer.MAX_TARGET_HOURS.toLocaleString()}` : null}
                                />
                                <Field
                                    label={t("Hours per session", "Oturum başına saat")}
                                    suffix={t("hours", "saat")}
                                    value={singleChunk}
                                    disabled={busy}
                                    onChange={setSingleChunk}
                                    hint={`Batches up to ${Farmer.BATCH_SIZE} non-overlapping sessions`}
                                    error={chunk == null ? `Whole number, 1 to ${Farmer.MAX_CHUNK_HOURS}` : null}
                                />
                            </div>
                        </>
                    )}

                    <TierMeter
                        value={activeTimeValue}
                        current={progress.time.current}
                        tiers={TIME_TIERS}
                        unit={t("hours", "saat")}
                        disabled={busy}
                        onPick={target => {
                            if (timeStrategy === "live") {
                                setLiveTouched(true);
                                setGoalMode("delta");
                                setLiveTarget(String(target));
                            } else if (timeStrategy === "spread") {
                                setGoalMode("delta");
                                setSpreadTarget(String(target));
                            } else {
                                setSingleTarget(String(Math.min(24, Math.max(1, Math.ceil(target - progress.time.current)))));
                            }
                        }}
                    />
                </Panel>
            )}

            {tab === "variety" && (
                <Panel
                    key="variety"
                    intro={t("Posts one session per unused Windows game, skipping games Discord already saw you play on this PC and titles claimed in prior runs.", "Daha önce oynanan ve önceki oturumlarda eklenen oyunları atlar. Her yeni Windows oyunu için bir oturum kaydeder.")}
                    action={
                        <StartButton
                            label={varietyAlreadyMet ? t("Target reached", "Hedefe ulaşıldı") : t("Start Variety", "Çeşitliliği başlat")}
                            eta={
                                varietyAlreadyMet
                                    ? `At ${progress.variety.current} games · switch Goal mode to claim more`
                                    : varietyNeeded != null
                                        ? `+${varietyNeeded.toLocaleString()} new games · ${formatDuration(varietyBatches * SECONDS_PER_BATCH)}`
                                        : null
                            }
                            disabled={busy || apps == null || games == null || minutes == null || varietyAlreadyMet}
                            onClick={() => void Farmer.startVariety(apps!, games!, minutes!, subtractExisting)}
                        />
                    }
                >
                    <ModePills
                        options={[
                            { id: "delta", label: t(`Reach target (subtracts ${progress.variety.current} games)`, `Hedefe ulaş (${progress.variety.current} oyun düşülür)`) },
                            { id: "add", label: t("Add full amount on top", "Tam miktarı ekle") }
                        ]}
                        value={goalMode}
                        disabled={busy}
                        onChange={setGoalMode}
                    />
                    <div className={cl("row")}>
                        <Field
                            label={subtractExisting ? t("Target milestone", "Hedef seviye") : t("New games to add", "Eklenecek yeni oyun")}
                            value={varietyCount}
                            disabled={busy}
                            onChange={setVarietyCount}
                            hint={
                                varietyNeeded != null
                                    ? (varietyAlreadyMet
                                        ? `Already at ${progress.variety.current} unique games`
                                        : `Claims ${varietyNeeded.toLocaleString()} unused games (${progress.variety.clientSeenGames} seen on this PC)`)
                                    : undefined
                            }
                            error={games == null ? `Whole number, 1 to ${(apps?.length ?? 1_000).toLocaleString()}` : null}
                        />
                        <Field
                            label={t("Each session", "Oturum süresi")}
                            suffix={t("min", "dk")}
                            value={varietyMinutes}
                            disabled={busy}
                            onChange={setVarietyMinutes}
                            hint={t("Five minutes per game is plenty", "Oyun başına beş dakika yeterli")}
                            error={minutes == null ? t("Use 1 to 1,440", "1 ile 1.440 arasında gir") : null}
                        />
                    </div>
                    <TierMeter
                        value={games != null && !subtractExisting ? progress.variety.current + games : games}
                        current={progress.variety.current}
                        tiers={VARIETY_TIERS}
                        unit={t("games", "oyun")}
                        disabled={busy}
                        onPick={target => {
                            setGoalMode("delta");
                            setVarietyCount(String(target));
                        }}
                    />
                </Panel>
            )}

            {tab === "stream" && (
                <Panel
                    key="stream"
                    intro={t("Discord verifies streaming hours against live media servers and an active viewer. BadgeFarmer resumes from your saved hours and keeps Go Live unpaused at low GPU cost.", "Discord yayın süresini canlı yayın sunucuları ve etkin izleyici üzerinden doğrular. Oturum kayıtlı süreden devam eder.")}
                    action={
                        <StartButton
                            label={streamAlreadyMet ? t("Target reached", "Hedefe ulaşıldı") : t("Go live", "Yayına başla")}
                            eta={
                                streamAlreadyMet
                                    ? `At ${formatCount(progress.stream.current)}h · pick a higher tier`
                                    : streamBlocker != null
                                        ? streamBlocker
                                        : streamNeeded != null
                                            ? `${formatCount(streamNeeded)}h remaining · ${formatDuration(streamNeeded * 3_600)}`
                                            : null
                            }
                            disabled={busy || streamHours == null || voice.problem != null || noTrackState !== "ok" || streamAlreadyMet}
                            onClick={() => void Farmer.startStreamFarm(streamHours!, {
                                sourceId: selectedSourceId || undefined,
                                lowPower,
                                checkpoint,
                                subtractExisting,
                                idleGameWhileStreaming: idleWithStream,
                                specificGame: idleWithStream ? streamCoGame : null,
                                apps: apps ?? undefined
                            })}
                        />
                    }
                >
                    <div className={cl("voice-bar", {
                        "voice-bar-ok": voice.problem == null && voice.peersInChannel > 0,
                        "voice-bar-warn": voice.problem == null && voice.peersInChannel === 0
                    })}>
                        <span className={cl("voice-dot")} />
                        <span className={cl("voice-text")}>{voiceStatusText}</span>
                    </div>

                    {noTrackState === "disabled_in_settings" && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("NoTrack has badge tracking off, blocking Discord's stream badge events.", "NoTrack yayın rozeti olaylarını engelliyor.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixNoTrack}>{t("Enable in NoTrack", "NoTrack’te aç")}</button>
                        </div>
                    )}

                    {noTrackState === "needs_restart" && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Reload Discord once so NoTrack's badge tracking change takes effect.", "Değişikliğin uygulanması için Discord’u yeniden yükle.")}</span>
                            <button type="button" className={cl("ghost")} onClick={() => location.reload()}>{t("Reload", "Yeniden yükle")}</button>
                        </div>
                    )}

                    {idleWithStream && !gamePrivacy.activitySharingEnabled && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("Activity sharing is off under Activity Privacy. Enable it so co-idled Game Time counts while streaming.", "Etkinlik paylaşımı kapalı. Yayın sırasında oyun süresi kaydedilmeyebilir.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixActivitySharing}>{t("Enable sharing", "Paylaşımı aç")}</button>
                        </div>
                    )}

                    {idleWithStream && gamePrivacy.isInvisible && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Your Discord status is Invisible. Go Online so co-idled Game Time counts while streaming.", "Görünmez modundasın. Yayın sırasında oyun süresi kaydedilmeyebilir.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixInvisibleStatus}>{t("Go Online", "Çevrimiçi ol")}</button>
                        </div>
                    )}

                    {sharingFullScreen && (
                        <div className={cl("callout", "callout-warn")}>
                            {t("Default capture shares your main screen. Pick a single window below or close private tabs before you go live.", "Varsayılan olarak ana ekranın paylaşılır. Yayına başlamadan tek bir pencere seç veya özel sekmelerini kapat.")}
                        </div>
                    )}

                    <ModePills
                        options={[
                            { id: "delta", label: t(`Reach target (resumes from ${formatCount(progress.stream.current)}h)`, `Hedefe ulaş (${formatCount(progress.stream.current)} saatten devam et)`) },
                            { id: "add", label: t("Stream full duration on top", "Yayın süresinin tamamını ekle") }
                        ]}
                        value={goalMode}
                        disabled={busy}
                        onChange={setGoalMode}
                    />

                    <div className={cl("row")}>
                        <Field
                            label={subtractExisting ? t("Target milestone", "Hedef seviye") : t("Hours to stream", "Yayın süresi")}
                            suffix={t("hours", "saat")}
                            value={streamTarget}
                            disabled={busy}
                            onChange={val => {
                                setStreamTouched(true);
                                setStreamTarget(val);
                            }}
                            hint={t("Saves live progress across restarts while a viewer watches", "İzleyici varken ilerleme yeniden başlatmalar arasında korunur")}
                            error={streamHours == null ? `Use 0.1 to ${Farmer.MAX_TARGET_HOURS.toLocaleString()}` : null}
                        />
                        <div className={cl("field")}>
                            <span className={cl("field-label")}>{t("Capture source", "Yayın kaynağı")}</span>
                            <div className={cl("select-row")}>
                                <SourcePicker
                                    sources={streamSources.sources}
                                    value={selectedSourceId}
                                    loading={streamSources.loading}
                                    disabled={busy}
                                    onChange={setSelectedSourceId}
                                />
                                <button
                                    type="button"
                                    className={cl("ghost")}
                                    disabled={busy || streamSources.loading}
                                    onClick={streamSources.refresh}
                                >
                                    {streamSources.loading ? "..." : t("Refresh", "Yenile")}
                                </button>
                            </div>
                            <span className={cl("field-note")}>{t("Pick a blank window to avoid sharing your desktop", "Masaüstünü paylaşmamak için boş bir pencere seç")}</span>
                        </div>
                    </div>

                    <div className={cl("toggles")}>
                        <ToggleOption
                            checked={lowPower}
                            disabled={busy}
                            title={t("Low-power 480p / 15 FPS", "Düşük güç · 480p / 15 FPS")}
                            note={t("Cuts GPU and upload load while farming, then restores your stream quality on Stop", "GPU ve ağ yükünü azaltır. Durdurunca önceki kaliteye döner.")}
                            onChange={setLowPower}
                        />
                        <ToggleOption
                            checked={checkpoint}
                            disabled={busy}
                            title={t("2-hour checkpoints", "2 saatlik kontrol noktaları")}
                            note={t("Restarts Go Live every 2 hours (avoids Discord's 10h stream cap). Pair with alt auto-watch", "Yayını iki saatte bir yeniden başlatır")}
                            onChange={setCheckpoint}
                        />
                        <ToggleOption
                            checked={idleWithStream}
                            disabled={busy}
                            title={t("Also idle a game while live", "Yayın sırasında oyun da çalıştır")}
                            note={t("Counts the same hours toward Game Time and Streaming at once", "Aynı süreyi oyun ve yayın için kaydeder")}
                            onChange={setIdleWithStream}
                        />
                    </div>

                    {idleWithStream && (
                        <GamePicker
                            apps={apps}
                            error={catalogueError}
                            selected={streamCoGame}
                            onSelect={setStreamCoGame}
                            disabled={busy}
                            emptyPlaceholder={t("Auto-pick co-idle game (or search to pin one)", "Otomatik seç veya bir oyun sabitle")}
                        />
                    )}

                    <div className={cl("alt-box")}>
                        <div className={cl("alt-copy")}>
                            <span className={cl("alt-title")}>{t("Alt viewer auto-watch", "İkinci hesapla otomatik izleme")}</span>
                            <span className={cl("alt-note")}>
                                {t("Keeps your alt watching and unpaused across reconnects, background tabs, and checkpoints.", "Yeniden bağlanma ve sekme değişimlerinde izlemeyi sürdürür.")}
                            </span>
                        </div>
                        <div className={cl("alt-actions")}>
                            <button
                                type="button"
                                className={cl("ghost")}
                                disabled={busy || voice.watchProblem != null}
                                onClick={() => void Farmer.startViewerWatch()}
                            >
                                {t("Watch this call", "Bu aramayı izle")}
                            </button>
                            <button
                                type="button"
                                className={cl("ghost")}
                                onClick={copyAltScript}
                            >
                                {copiedAlt ? t("Copied", "Kopyalandı") : t("Copy alt script", "Yardımcı betiği kopyala")}
                            </button>
                        </div>
                    </div>

                    <TierMeter
                        value={streamHours != null && !subtractExisting ? progress.stream.current + streamHours : streamHours}
                        current={progress.stream.current}
                        tiers={STREAM_TIERS}
                        unit={t("hours", "saat")}
                        disabled={busy}
                        onPick={target => {
                            setStreamTouched(true);
                            setGoalMode("delta");
                            setStreamTarget(String(target));
                        }}
                    />
                </Panel>
            )}

            {tab === "all" && (
                <Panel
                    key="all"
                    intro={t("Calculates the missing games and hours from your current progress, finishes Game Variety first (~4 seconds), then transitions into Go Live + Live Game Time (if in a voice channel) or Live Game Time.", "Eksik oyun ve saatleri hesaplar. Önce oyun çeşitliliğini, ardından ses kanalındaysan yayın ve oyun süresini, değilsen sadece oyun süresini işler.")}
                    action={
                        <StartButton
                            label={allAlreadyMet ? t("All three reached", "Üç hedefe de ulaşıldı") : t("Start all three", "Üçünü başlat")}
                            eta={
                                allAlreadyMet
                                    ? t("Max tier reached on each track", "Tüm rozetler son seviyede")
                                    : allBatches > 0
                                        ? `Step 1 takes ${formatDuration(allBatches * SECONDS_PER_BATCH)}`
                                        : noTrackState !== "ok"
                                            ? t("Enable badge tracking in NoTrack above", "NoTrack’te rozet takibini aç")
                                            : t("Step 1 done · starts live session", "1. adım bitti · Canlı oturum başlıyor")
                            }
                            disabled={busy || apps == null || allAlreadyMet || (allMissingGames <= 0 && noTrackState !== "ok")}
                            onClick={() => void Farmer.maxAll(apps!, {
                                sourceId: selectedSourceId || undefined,
                                lowPower,
                                checkpoint
                            })}
                        />
                    }
                >
                    {noTrackState === "disabled_in_settings" && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("NoTrack has badge tracking off, blocking live Game Time and Streaming heartbeats.", "NoTrack oyun ve yayın etkinliğini engelliyor.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixNoTrack}>{t("Enable in NoTrack", "NoTrack’te aç")}</button>
                        </div>
                    )}

                    {noTrackState === "needs_restart" && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Reload Discord once so NoTrack's badge tracking change takes effect.", "Değişikliğin uygulanması için Discord’u yeniden yükle.")}</span>
                            <button type="button" className={cl("ghost")} onClick={() => location.reload()}>{t("Reload", "Yeniden yükle")}</button>
                        </div>
                    )}

                    {allMissingHours > 0 && !gamePrivacy.activitySharingEnabled && (
                        <div className={cl("callout", "callout-danger", "callout-row")}>
                            <span>{t("Activity sharing is off under Activity Privacy. Enable it so Game Time counts during Step 2.", "Etkinlik paylaşımı kapalı. İkinci adımda oyun süresi kaydedilmeyebilir.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixActivitySharing}>{t("Enable sharing", "Paylaşımı aç")}</button>
                        </div>
                    )}

                    {allMissingHours > 0 && gamePrivacy.isInvisible && (
                        <div className={cl("callout", "callout-warn", "callout-row")}>
                            <span>{t("Your Discord status is Invisible. Go Online so Game Time counts during Step 2.", "Görünmez modundasın. İkinci adımda oyun süresi kaydedilmeyebilir.")}</span>
                            <button type="button" className={cl("ghost")} onClick={fixInvisibleStatus}>{t("Go Online", "Çevrimiçi ol")}</button>
                        </div>
                    )}

                    <ol className={cl("flow")}>
                        <li className={cl("flow-step")}>
                            <span className={cl("flow-name")}>{t("Game Variety", "Oyun çeşitliliği")}</span>
                            <span className={cl("flow-note")}>
                                {allMissingGames <= 0
                                    ? t("Universalist (100 games) is already reached; step skipped", "Universalist (100 oyun) tamamlandı, bu adım atlandı")
                                    : t(
                                        `Claims ${allMissingGames.toLocaleString()} unused Windows games to unlock Universalist`,
                                        `Universalist için ${allMissingGames.toLocaleString("tr-TR")} yeni Windows oyunu ekler`
                                    )}
                            </span>
                        </li>
                        <li className={cl("flow-step")}>
                            <span className={cl("flow-name")}>{t("Live Session", "Canlı oturum")}</span>
                            <span className={cl("flow-note")}>
                                {voice.problem == null && noTrackState === "ok" && allMissingStream > 0
                                    ? t(
                                        `Goes live in ${voice.channelName}${allMissingHours > 0 ? " while idling a game at the same time" : ""} (${Math.ceil(allMissingStream).toLocaleString()}h left)`,
                                        `${voice.channelName} kanalında yayına başlar${allMissingHours > 0 ? " ve aynı anda oyun çalıştırır" : ""} (${Math.ceil(allMissingStream).toLocaleString("tr-TR")} saat kaldı)`
                                    )
                                    : allMissingHours > 0 && noTrackState === "ok"
                                        ? t(
                                            `Starts Live Game Time (${Math.ceil(allMissingHours).toLocaleString()}h remaining) until you join a voice channel for Streaming`,
                                            `Yayın için bir ses kanalına katılana kadar canlı oyun süresini başlatır (${Math.ceil(allMissingHours).toLocaleString("tr-TR")} saat kaldı)`
                                        )
                                        : allMissingStream <= 0
                                            ? t("Phenomenon (5,000h) is already reached", "Phenomenon (5.000 saat) tamamlandı")
                                            : t(
                                                `Join a voice channel (with NoTrack badge tracking on) for the remaining ${Math.ceil(allMissingStream).toLocaleString()} stream hours`,
                                                `Kalan ${Math.ceil(allMissingStream).toLocaleString("tr-TR")} yayın saati için bir ses kanalına katıl (NoTrack rozet takibi açık olmalı)`
                                            )}
                            </span>
                        </li>
                    </ol>
                </Panel>
            )}

            <p className={cl("footnote")}>
                {t("Discord syncs Game Time and Variety badges within 24 to 48 hours, and Streaming within 48 hours. Keep Activity Sharing enabled so Discord credits live Game Time.", "Discord’da oyun süresi ve çeşitlilik rozetlerinin eşitlenmesi 24–48 saat, yayın rozetinin eşitlenmesi 48 saat sürebilir.")}
            </p>
        </div>
    );
}

export function BadgeIcon({
    width = 20,
    height = 20,
    className,
    size: _size,
    color: _color,
    ...props
}: {
    width?: number;
    height?: number;
    className?: string;
    size?: string;
    color?: string;
    [key: string]: unknown;
}) {
    return (
        <svg
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="none"
            className={className}
            {...props}
        >
            <path
                d="M12 2L4.5 5.5V11.5C4.5 16.5 7.7 20.8 12 22C16.3 20.8 19.5 16.5 19.5 11.5V5.5L12 2Z"
                fill="currentColor"
                fillOpacity="0.2"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d="M12 6.8L13.4 9.6L16.5 10.1L14.2 12.3L14.8 15.4L12 13.9L9.2 15.4L9.8 12.3L7.5 10.1L10.6 9.6L12 6.8Z"
                fill="currentColor"
            />
        </svg>
    );
}

export function closeBadgeFarmerModal(): void {
    try {
        closeModal(MODAL_KEY);
    } catch {
        // Ignore if modal is not open.
    }
}

function BadgeFarmerModal(props: RenderModalProps) {
    const refresh = useForceUpdater();
    useEffect(() => watchLanguage(refresh), [refresh]);
    return (
        <Modal
            {...props}
            size="lg"
            title="Badge Farmer"
            subtitle={t("Pick a badge, start a run, and keep Discord open.", "Bir rozet seç, oturumu başlat ve Discord’u açık tut.")}
        >
            <div className={cl("modal-body")}>
                <BadgeFarmerDashboard isModal />
            </div>
        </Modal>
    );
}

export function openBadgeFarmerModal(): string {
    return openModal(
        (props: RenderModalProps) => (
            <ErrorBoundary>
                <BadgeFarmerModal {...props} />
            </ErrorBoundary>
        ),
        { modalKey: MODAL_KEY }
    );
}
