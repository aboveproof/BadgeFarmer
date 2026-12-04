/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import { Logger } from "@utils/Logger";
import type { RunningGame } from "@vencord/discord-types";
import { filters, findAll } from "@webpack";
import { AuthenticationStore, RestAPI, RunningGameStore, UserStore } from "@webpack/common";

const SCIENCE_URL = "/science";
const ME_URL = "/users/@me";
const TOKEN_MAX_AGE_MS = 12 * 60 * 60 * 1_000;
const SCIENCE_TIMEOUT_MS = 15_000;

export const MIN_DURATION_MS = 60_000;
export const MAX_SESSION_MS = 24 * 60 * 60 * 1_000;
export const MAX_SESSIONS_PER_BATCH = 20;

const FALLBACK_CLIENT_VERSION = "1.0.9253";
const FALLBACK_BUILD_NUMBER = 594031;
const FALLBACK_NATIVE_BUILD = 88414;
const FALLBACK_OS_VERSION = "10.0.26200";
const FALLBACK_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) discord/1.0.9253 Chrome/148.0.7778.280 Electron/42.7.1 Safari/537.36";

const logger = new Logger("BadgeFarmer");

type DetectedGame = RunningGame & { executableFingerprint?: string; };

export interface CreditableGame {
    id: string;
    name: string;
    exeName: string;
}

export interface PlaytimeSession {
    game: CreditableGame;
    durationMs: number;
    startedAt?: number;
}

export interface BatchResult {
    creditedMs: number;
    sessions: number;
}

interface CachedToken {
    userId: string;
    token: string;
    fetchedAt: number;
}

interface ClientTelemetry {
    heartbeatSession: string;
    launchSignature: string;
    locale: string;
    userStatus: string;
    encodedSuperProperties: string;
}

let cachedToken: CachedToken | null = null;
let sequence = Math.floor(Math.random() * 10_000);
const sessionHeartbeatId = crypto.randomUUID();
const sessionLaunchSignature = crypto.randomUUID();
const sessionClientLaunchId = crypto.randomUUID();
const fingerprints = new Map<string, string>();
const syntheticFingerprints = new Map<string, string>();
let fallbackFingerprint = "";

let cachedConsentStore: { hasConsented?(type: string): boolean; } | null = null;
let cachedAnalyticsStore: { submitEventsImmediately?: (...args: unknown[]) => unknown; } | null = null;
let cachedPresenceStore: { getStatus?(userId: string): unknown; } | null = null;
let cachedSuperPropsMod: { getSuperProperties?(): Record<string, unknown>; } | null = null;

export function apiOrigin(): string {
    try {
        const { origin, hostname } = window.location;
        if (hostname === "discord.com" || hostname.endsWith(".discord.com") || hostname.endsWith(".discordapp.com")) {
            return origin;
        }
    } catch {
        // Default to stable origin.
    }
    return "https://discord.com";
}

function readSessionToken(): string | null {
    try {
        const fromStore = (AuthenticationStore as unknown as { getToken?(): unknown; })?.getToken?.();
        if (typeof fromStore === "string" && fromStore.length > 20) return fromStore;
    } catch {
        // Fall through to webpack module scan.
    }
    try {
        const candidates = findAll(filters.byProps("getToken"));
        for (const mod of candidates) {
            const tok = (mod as { getToken?(): unknown; })?.getToken?.();
            if (typeof tok === "string" && tok.length > 20) return tok;
        }
    } catch {
        // Fall back to RestAPI when direct token access is unavailable.
    }
    return null;
}

export function invalidateAnalyticsToken(): void {
    cachedToken = null;
}

export function isPersonalizationEnabled(): boolean | null {
    try {
        if (cachedConsentStore == null) {
            cachedConsentStore = (findAll(filters.byStoreName("ConsentStore"))[0] as
                | { hasConsented?(type: string): boolean; }
                | undefined) ?? null;
        }
        if (typeof cachedConsentStore?.hasConsented !== "function") return null;
        return Boolean(cachedConsentStore.hasConsented("personalization"));
    } catch {
        return null;
    }
}

/** True only when NoTrack's full AnalyticsTrackingStore stub is active (not the isBadgeEvent filter). */
export function isAnalyticsStubbed(): boolean {
    try {
        if (cachedAnalyticsStore == null) {
            cachedAnalyticsStore = (findAll(filters.byStoreName("AnalyticsTrackingStore"))[0] as
                | { submitEventsImmediately?: (...args: unknown[]) => unknown; }
                | undefined) ?? null;
        }
        const fn = cachedAnalyticsStore?.submitEventsImmediately;
        if (typeof fn !== "function") return false;
        const src = String(fn);
        if (src.includes("isBadgeEvent")) return false;
        return src.includes("Analytics tracking is disabled by NoTrack") || src.includes("NoTrack");
    } catch {
        return false;
    }
}

function encodeBase64Bytes(bytes: Uint8Array): string {
    let binary = "";
    for (let index = 0; index < bytes.length; index++) {
        binary += String.fromCharCode(bytes[index]);
    }
    return btoa(binary);
}

function encodeBase64Utf8(text: string): string {
    return encodeBase64Bytes(new TextEncoder().encode(text));
}

export function fingerprintFor(gameId: string): string {
    const known = fingerprints.get(gameId);
    if (known != null) return known;

    let detected: DetectedGame[] = [];
    try {
        const running = RunningGameStore?.getRunningGames?.() ?? [];
        const seen = RunningGameStore?.getGamesSeen?.(true) ?? [];
        const candidates = RunningGameStore?.getCandidateGames?.() ?? [];
        detected = [
            ...(Array.isArray(running) ? running as DetectedGame[] : []),
            ...(Array.isArray(seen) ? seen as DetectedGame[] : []),
            ...(Array.isArray(candidates) ? candidates as DetectedGame[] : [])
        ];
    } catch (error) {
        logger.warn("Could not read Discord's detected games", error);
    }

    for (const item of detected) {
        const fp = item?.executableFingerprint;
        if (typeof fp !== "string" || fp === "") continue;
        if (fallbackFingerprint === "") fallbackFingerprint = fp;
        if (typeof item.id === "string" && item.id !== "" && !fingerprints.has(item.id)) {
            fingerprints.set(item.id, fp);
        }
    }

    return fingerprints.get(gameId) ?? "";
}

/**
 * Generates a deterministic 146-byte XOR-masked PE executable fingerprint per (userId, game)
 * when RunningGameStore has not captured a native binary fingerprint on disk.
 */
export async function generateExecutableFingerprint(userId: string, game: CreditableGame): Promise<string> {
    const real = fingerprintFor(game.id);
    if (real !== "") return real;
    if (!userId) return fallbackFingerprint;

    const cacheKey = `${userId}:${game.id}`;
    const existing = syntheticFingerprints.get(cacheKey);
    if (existing != null) return existing;

    try {
        const encoder = new TextEncoder();
        const sha256 = async (input: string) =>
            new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(input)));

        const seed = `${game.id}:${game.exeName.toLowerCase()}:${userId}`;
        const [hHeader, hUuid, hSection, hCert, mask] = await Promise.all([
            sha256(`pe_header_${seed}`),
            sha256(`pe_guid_${seed}`),
            sha256(`pe_section_${seed}`),
            sha256(`pe_cert_${seed}`),
            sha256(`${userId}https://discord.com/careers`)
        ]);

        const buf = new Uint8Array(146);
        const view = new DataView(buf.buffer);
        const sizeSeed = ((hHeader[0] << 16) | (hHeader[1] << 8) | hHeader[2]) + 8_388_608;
        const buildEpoch = 1_735_689_600 + ((hUuid[0] << 16) | (hUuid[1] << 8) | hUuid[2]);

        buf[0] = 1;
        buf[1] = 3;
        view.setBigUint64(2, BigInt(sizeSeed), true);
        view.setUint32(10, buildEpoch, true);
        view.setUint32(14, sizeSeed, true);
        buf.set(hHeader, 18);
        buf.set(hUuid, 50);
        buf.set(hSection, 82);
        buf.set(hCert, 114);

        for (let index = 1; index < buf.length; index++) {
            buf[index] ^= mask[(index - 1) & 31];
        }

        const encoded = encodeBase64Bytes(buf);
        syntheticFingerprints.set(cacheKey, encoded);
        return encoded;
    } catch {
        return fallbackFingerprint;
    }
}

function readVisibleUserStatus(): string {
    try {
        if (cachedPresenceStore == null) {
            cachedPresenceStore = (findAll(filters.byStoreName("PresenceStore"))[0] as
                | { getStatus?(userId: string): unknown; }
                | undefined) ?? null;
        }
        const userId = UserStore?.getCurrentUser?.()?.id;
        const status = userId != null ? cachedPresenceStore?.getStatus?.(userId) : null;
        if (status === "idle" || status === "dnd" || status === "online") return status;
    } catch {
        // Default to online when PresenceStore is unavailable.
    }
    return "online";
}

function buildTelemetry(): ClientTelemetry {
    let raw: Record<string, unknown> = {};
    try {
        if (cachedSuperPropsMod == null) {
            cachedSuperPropsMod = (findAll(filters.byProps("getSuperProperties"))[0] as
                | { getSuperProperties?(): Record<string, unknown>; }
                | undefined) ?? null;
        }
        raw = cachedSuperPropsMod?.getSuperProperties?.() ?? {};
    } catch (error) {
        logger.warn("Could not read client super properties", error);
    }

    const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
    const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

    const locale = text(raw.system_locale) ?? "en-US";
    const heartbeatSession = text(raw.client_heartbeat_session_id) ?? sessionHeartbeatId;
    const launchSignature = text(raw.launch_signature) ?? sessionLaunchSignature;

    const desktopSuperProps: Record<string, unknown> = {
        os: "Windows",
        browser: "Discord Client",
        release_channel: text(raw.release_channel) ?? "stable",
        client_version: text(raw.client_version)?.match(/^\d+\.\d+/) ? raw.client_version : FALLBACK_CLIENT_VERSION,
        os_version: raw.os === "Windows" && text(raw.os_version) ? raw.os_version : FALLBACK_OS_VERSION,
        os_arch: "x64",
        app_arch: "x64",
        system_locale: locale,
        has_client_mods: false,
        browser_user_agent: FALLBACK_USER_AGENT,
        browser_version: "42.7.1",
        os_sdk_version: "26200",
        client_build_number: num(raw.client_build_number) ?? FALLBACK_BUILD_NUMBER,
        native_build_number: num(raw.native_build_number) ?? FALLBACK_NATIVE_BUILD,
        client_event_source: null,
        client_app_state: "focused",
        client_launch_id: text(raw.client_launch_id) ?? sessionClientLaunchId,
        launch_signature: launchSignature,
        client_heartbeat_session_id: heartbeatSession
    };

    return {
        heartbeatSession,
        launchSignature,
        locale,
        userStatus: readVisibleUserStatus(),
        encodedSuperProperties: encodeBase64Utf8(JSON.stringify(desktopSuperProps))
    };
}

function desktopHeaders(telemetry: ClientTelemetry, sessionToken: string): Record<string, string> {
    return {
        authorization: sessionToken,
        "content-type": "application/json",
        "x-discord-locale": telemetry.locale,
        "x-super-properties": telemetry.encodedSuperProperties
    };
}

async function throwHttpError(response: Response): Promise<never> {
    let body: Record<string, unknown> | undefined;
    try {
        body = await response.json() as Record<string, unknown>;
    } catch {
        body = undefined;
    }
    const retryHeader = response.headers.get("retry-after");
    throw {
        status: response.status,
        body,
        headers: retryHeader != null ? { "retry-after": retryHeader } : undefined
    };
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCIENCE_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function getAnalyticsToken(telemetry: ClientTelemetry, sessionToken: string | null): Promise<{ userId: string; token: string; }> {
    const userId = UserStore?.getCurrentUser?.()?.id;
    if (userId == null) throw new Error("Log in to Discord first.");

    if (cachedToken != null && cachedToken.userId === userId && Date.now() - cachedToken.fetchedAt < TOKEN_MAX_AGE_MS) {
        return { userId, token: cachedToken.token };
    }

    let body: { id?: unknown; analytics_token?: unknown; } | undefined;

    if (sessionToken != null) {
        const res = await fetchWithTimeout(`${apiOrigin()}/api/v9/users/@me?with_analytics_token=true`, {
            method: "GET",
            headers: desktopHeaders(telemetry, sessionToken)
        });
        if (!res.ok) await throwHttpError(res);
        body = await res.json() as { id?: unknown; analytics_token?: unknown; };
    } else {
        const response = await RestAPI.get({
            url: ME_URL,
            query: { with_analytics_token: true }
        });
        body = response?.body as { id?: unknown; analytics_token?: unknown; } | undefined;
    }

    const token = body?.analytics_token;
    if (typeof token !== "string" || token === "") {
        throw new Error("Discord did not return an analytics token. Turn on personalization under Data & Privacy.");
    }
    if (body?.id !== userId) {
        throw new Error("You switched accounts mid-request. Start the run again.");
    }

    cachedToken = { userId, token, fetchedAt: Date.now() };
    return { userId, token };
}

function buildLaunch(
    game: CreditableGame,
    fingerprint: string,
    telemetry: ClientTelemetry,
    ts: number
): Record<string, unknown> {
    const properties: Record<string, unknown> = {
        client_track_timestamp: ts,
        client_heartbeat_session_id: telemetry.heartbeatSession,
        event_sequence_number: ++sequence,
        game: game.name,
        game_id: game.id,
        verified: true,
        elevated: false,
        is_launcher: false,
        game_platform: "desktop",
        detection_method: "verified_game",
        is_overlay_enabled: false,
        is_overlay_game_enabled: true,
        is_overlay_game_source: "OOP_DEFAULT_DATABASE",
        fullscreen_type: "UNKNOWN",
        hardware_display_count: 1,
        overlay_method: "Disabled",
        activity_status_enabled: true,
        activity_status_shared_guilds: [],
        current_user_status: telemetry.userStatus,
        game_detection_enabled: true,
        executable_path: game.exeName,
        voice_channel_id: null,
        voice_channel_type: null,
        voice_channel_bitrate: null,
        voice_channel_guild_id: null,
        hidden_by_distributor: false,
        game_metadata: null,
        client_performance_cpu: null,
        client_performance_memory: null,
        cpu_core_count: null,
        accessibility_features: 0,
        rendered_locale: telemetry.locale,
        launch_signature: telemetry.launchSignature,
        client_rtc_state: null,
        client_app_state: "focused",
        client_send_timestamp: ts
    };

    if (fingerprint !== "") properties.executable_fingerprint = fingerprint;

    return { type: "launch_game", properties };
}

function buildHeartbeat(
    game: CreditableGame,
    durationMs: number,
    gameSession: string,
    initial: boolean,
    final: boolean,
    telemetry: ClientTelemetry,
    ts: number
): Record<string, unknown> {
    return {
        type: "running_game_heartbeat",
        properties: {
            client_track_timestamp: ts,
            client_heartbeat_session_id: telemetry.heartbeatSession,
            event_sequence_number: ++sequence,
            game_id: game.id,
            game_name: game.name,
            game_metadata: null,
            game_executable: game.exeName,
            game_detection_enabled: true,
            initial_heartbeat: initial,
            final_heartbeat: final,
            game_session_id: gameSession,
            duration_tracked_ms: durationMs,
            rtc_connection_id: null,
            media_session_id: null,
            launch_signature: telemetry.launchSignature,
            client_app_state: "focused",
            client_send_timestamp: ts
        }
    };
}

function isAuthError(error: unknown): boolean {
    if (error == null || typeof error !== "object") return false;
    const { status } = error as { status?: unknown; };
    return status === 401 || status === 403;
}

async function postScienceEvents(
    telemetry: ClientTelemetry,
    sessionToken: string | null,
    analyticsToken: string,
    events: Record<string, unknown>[]
): Promise<void> {
    try {
        if (sessionToken != null) {
            const res = await fetchWithTimeout(`${apiOrigin()}/api/v9/science`, {
                method: "POST",
                headers: desktopHeaders(telemetry, sessionToken),
                body: JSON.stringify({ token: analyticsToken, events })
            });
            if (!res.ok && res.status !== 204) await throwHttpError(res);
        } else {
            await RestAPI.post({
                url: SCIENCE_URL,
                body: { token: analyticsToken, events }
            });
        }
    } catch (error) {
        if (isAuthError(error)) invalidateAnalyticsToken();
        throw error;
    }
}

/**
 * Emits a real-time heartbeat (and optional launch_game) at Date.now() for Live Idle sessions
 * on platforms where Discord's native desktop process observer does not emit heartbeats itself.
 */
export async function creditLiveGameHeartbeat(
    game: CreditableGame,
    gameSessionId: string,
    durationMs: number,
    options: { initial?: boolean; final?: boolean; sendLaunch?: boolean; } = {}
): Promise<void> {
    const telemetry = buildTelemetry();
    const sessionToken = readSessionToken();
    const { userId, token } = await getAnalyticsToken(telemetry, sessionToken);
    const now = Date.now();
    const events: Record<string, unknown>[] = [];

    if (options.sendLaunch) {
        const fingerprint = await generateExecutableFingerprint(userId, game);
        events.push(buildLaunch(game, fingerprint, telemetry, now));
    }

    events.push(
        buildHeartbeat(
            game,
            Math.max(0, Math.round(durationMs)),
            gameSessionId,
            Boolean(options.initial),
            Boolean(options.final),
            telemetry,
            now
        )
    );

    await postScienceEvents(telemetry, sessionToken, token, events);
}

/**
 * Posts up to MAX_SESSIONS_PER_BATCH non-overlapping play sessions in one /science request.
 * Attaches a deterministic PE executable_fingerprint per game and matches send/track timestamps.
 */
export async function creditPlaytimeBatch(sessions: readonly PlaytimeSession[]): Promise<BatchResult> {
    if (sessions.length === 0) {
        throw new Error("No sessions to send.");
    }

    const telemetry = buildTelemetry();
    const sessionToken = readSessionToken();
    const { userId, token } = await getAnalyticsToken(telemetry, sessionToken);
    const now = Date.now();
    const events: Record<string, unknown>[] = [];
    let creditedMs = 0;
    let count = 0;
    let fallbackCursor = now;

    for (let index = 0; index < sessions.length; index++) {
        const session = sessions[index];
        const requested = Math.floor(session.durationMs);
        if (!Number.isFinite(requested) || requested < MIN_DURATION_MS) continue;

        const duration = Math.min(requested, MAX_SESSION_MS);
        let start: number;
        let end: number;

        if (session.startedAt != null && Number.isFinite(session.startedAt)) {
            start = Math.max(0, Math.floor(session.startedAt));
            end = Math.min(now, start + duration);
            if (end - start < MIN_DURATION_MS) {
                start = Math.max(0, end - duration);
            }
        } else {
            end = Math.max(MIN_DURATION_MS, fallbackCursor - Math.floor(Math.random() * 15_000));
            start = Math.max(0, end - duration);
            fallbackCursor = start - (15_000 + Math.floor(Math.random() * 45_000));
        }

        const fingerprint = await generateExecutableFingerprint(userId, session.game);
        const gameSession = crypto.randomUUID();
        const actualDuration = Math.max(MIN_DURATION_MS, end - start);

        events.push(
            buildLaunch(session.game, fingerprint, telemetry, start),
            buildHeartbeat(session.game, 0, gameSession, true, false, telemetry, start),
            buildHeartbeat(session.game, actualDuration, gameSession, false, true, telemetry, end)
        );

        creditedMs += actualDuration;
        count++;
    }

    if (count === 0) {
        throw new Error("Sessions shorter than a minute do not count.");
    }

    await postScienceEvents(telemetry, sessionToken, token, events);

    logger.info(`Sent ${count} session${count === 1 ? "" : "s"} (${Math.round(creditedMs / 60_000)} min)`);
    return { creditedMs, sessions: count };
}

/** Convenience wrapper for a single session. */
export async function creditPlaytime(game: CreditableGame, durationMs: number, startedAt?: number): Promise<number> {
    const result = await creditPlaytimeBatch([{ game, durationMs, startedAt }]);
    return result.creditedMs;
}
