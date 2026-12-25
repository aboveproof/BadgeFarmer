/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ORIGIN = "https://discord.com";
const API_BASE = `${API_ORIGIN}/api/v9`;
const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";
const DETECTABLE_URLS = [
    `${API_ORIGIN}/api/v10/applications/detectable`,
    "https://cdn.discordapp.com/detectables/games.json"
];

const FALLBACK_CLIENT_VERSION = "1.0.9253";
const FALLBACK_BUILD_NUMBER = 594031;
const FALLBACK_NATIVE_BUILD = 88414;
const FALLBACK_OS_VERSION = "10.0.26200";
const FALLBACK_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) discord/1.0.9253 Chrome/148.0.7778.280 Electron/42.7.1 Safari/537.36";

const MIN_DURATION_MS = 60_000;
const BATCH_SIZE = 20;
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1_000;
const SAVE_INTERVAL_MS = 30_000;
const STREAM_PING_MS = 15_000;
const TOKEN_MAX_AGE_MS = 12 * 60 * 60 * 1_000;
const REQUEST_TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;

const OP = {
    DISPATCH: 0,
    HEARTBEAT: 1,
    IDENTIFY: 2,
    PRESENCE_UPDATE: 3,
    VOICE_STATE_UPDATE: 4,
    RESUME: 6,
    RECONNECT: 7,
    INVALID_SESSION: 9,
    HELLO: 10,
    HEARTBEAT_ACK: 11,
    STREAM_CREATE: 18,
    STREAM_DELETE: 19,
    STREAM_WATCH: 20,
    STREAM_PING: 21,
    STREAM_SET_PAUSED: 22
};

function log(level, scope, message) {
    const stamp = new Date().toISOString();
    const line = `[${stamp}] [${level}] [${scope}] ${message}`;
    if (level === "ERROR") console.error(line);
    else if (level === "WARN") console.warn(line);
    else console.log(line);
}

export function parseEnvFile(text) {
    const out = {};
    for (const rawLine of String(text).split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        out[key] = value;
    }
    return out;
}

export function loadEnvFromDisk(envPath) {
    if (!fs.existsSync(envPath)) return;
    const parsed = parseEnvFile(fs.readFileSync(envPath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined) process.env[key] = value;
    }
}

function parseBool(value, fallback) {
    if (value == null || value === "") return fallback;
    const lower = String(value).trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(lower)) return true;
    if (["0", "false", "no", "off"].includes(lower)) return false;
    return fallback;
}

function parseNum(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

export function buildConfig(env = process.env, argv = process.argv.slice(2)) {
    const cli = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--help" || arg === "-h") cli.help = true;
        else if (arg === "--status") cli.statusOnly = true;
        else if (arg === "--mode" && argv[i + 1]) cli.mode = argv[++i];
    }

    const mode = String(cli.mode ?? env.MODE ?? "live").trim().toLowerCase();
    const statusRaw = String(env.STATUS ?? "online").trim().toLowerCase();
    const status = ["online", "idle", "dnd"].includes(statusRaw) ? statusRaw : "online";
    const games = String(env.GAMES ?? "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 5);

    const cookieParts = [];
    if (env.DISCORD_COOKIE) cookieParts.push(String(env.DISCORD_COOKIE).trim());
    if (env.CF_CLEARANCE && !String(env.DISCORD_COOKIE ?? "").includes("cf_clearance=")) {
        cookieParts.push(`cf_clearance=${String(env.CF_CLEARANCE).trim()}`);
    }

    return {
        help: Boolean(cli.help),
        statusOnly: Boolean(cli.statusOnly),
        token: String(env.DISCORD_TOKEN ?? "").trim(),
        watcherToken: String(env.WATCHER_TOKEN ?? "").trim(),
        mode: ["live", "variety", "stream", "all"].includes(mode) ? mode : "live",
        status,
        games,
        concurrentGames: Math.floor(parseNum(env.CONCURRENT_GAMES, 1, 1, 5)),
        targetHours: parseNum(env.TARGET_HOURS, 5_000, 0, 100_000),
        varietyTarget: Math.floor(parseNum(env.VARIETY_TARGET, 100, 1, 2_000)),
        varietyMinutes: parseNum(env.VARIETY_MINUTES, 5, 1, 1_440),
        guildId: String(env.GUILD_ID ?? "").trim(),
        channelId: String(env.CHANNEL_ID ?? "").trim(),
        streamTargetHours: parseNum(env.STREAM_TARGET_HOURS, 5_000, 0, 100_000),
        streamCheckpointHours: parseNum(env.STREAM_CHECKPOINT_HOURS, 2, 0, 24),
        coIdleGame: parseBool(env.CO_IDLE_GAME, true),
        rotateHours: parseNum(env.ROTATE_HOURS, 12, 1, 168),
        locale: String(env.DISCORD_LOCALE ?? "en-US").trim() || "en-US",
        cookie: cookieParts.join("; "),
        dataDir: path.resolve(env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "data"))
    };
}

export function buildStreamKey(guildId, channelId, userId) {
    return `guild:${guildId}:${channelId}:${userId}`;
}

export function generateExecutableFingerprint(userId, game) {
    const sha256 = input => crypto.createHash("sha256").update(input).digest();
    const seed = `${game.id}:${game.exeName.toLowerCase()}:${userId}`;
    const hHeader = sha256(`pe_header_${seed}`);
    const hUuid = sha256(`pe_guid_${seed}`);
    const hSection = sha256(`pe_section_${seed}`);
    const hCert = sha256(`pe_cert_${seed}`);
    const mask = sha256(`${userId}https://discord.com/careers`);

    const buf = Buffer.alloc(146);
    const sizeSeed = ((hHeader[0] << 16) | (hHeader[1] << 8) | hHeader[2]) + 8_388_608;
    const buildEpoch = 1_735_689_600 + ((hUuid[0] << 16) | (hUuid[1] << 8) | hUuid[2]);

    buf[0] = 1;
    buf[1] = 3;
    buf.writeBigUInt64LE(BigInt(sizeSeed), 2);
    buf.writeUInt32LE(buildEpoch >>> 0, 10);
    buf.writeUInt32LE(sizeSeed >>> 0, 14);
    hHeader.copy(buf, 18);
    hUuid.copy(buf, 50);
    hSection.copy(buf, 82);
    hCert.copy(buf, 114);

    for (let i = 1; i < buf.length; i++) {
        buf[i] ^= mask[(i - 1) & 31];
    }
    return buf.toString("base64");
}

function utcDayKey(ms = Date.now()) {
    return new Date(ms).toISOString().slice(0, 10);
}

export function recordHistory(history, track, amount, now = Date.now()) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const oldest = utcDayKey(now - 89 * DAY_MS);
    const bucket = stamp => (history[utcDayKey(stamp)] ??= { time: 0, stream: 0, variety: 0 });
    if (track === "variety") {
        const delta = Math.floor(amount);
        if (delta > 0) {
            const row = bucket(now);
            row.variety = Math.min(20_000, row.variety + delta);
        }
    } else {
        let left = Math.min(amount, DAY_MS);
        let cursor = now;
        while (left > 0) {
            const part = Math.min(left, cursor % DAY_MS || DAY_MS);
            const row = bucket(cursor - 1);
            row[track] = Math.min(DAY_MS, row[track] + part);
            left -= part;
            cursor -= part;
        }
    }
    for (const key of Object.keys(history)) if (key < oldest) delete history[key];
}

export function loadLedger(dataDir, userId) {
    const file = path.join(dataDir, `ledger-${userId}.json`);
    const empty = { liveGameMs: 0, streamMs: 0, varietyGames: 0, claimedGameIds: [], history: {} };
    if (!fs.existsSync(file)) return empty;
    try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        const claimed = Array.isArray(raw.claimedGameIds)
            ? [...new Set(raw.claimedGameIds.filter(id => typeof id === "string" && /^\d+$/.test(id)))].slice(-15_000)
            : [];
        return {
            liveGameMs: typeof raw.liveGameMs === "number" && Number.isFinite(raw.liveGameMs) && raw.liveGameMs >= 0 ? raw.liveGameMs : 0,
            streamMs: typeof raw.streamMs === "number" && Number.isFinite(raw.streamMs) && raw.streamMs >= 0 ? raw.streamMs : 0,
            varietyGames: Math.max(claimed.length, typeof raw.varietyGames === "number" && Number.isFinite(raw.varietyGames) ? raw.varietyGames : 0),
            claimedGameIds: claimed,
            history: raw.history && typeof raw.history === "object" ? raw.history : {}
        };
    } catch {
        return empty;
    }
}

export function saveLedger(dataDir, userId, ledger) {
    fs.mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, `ledger-${userId}.json`);
    const tmp = `${file}.tmp.${process.pid}`;
    ledger.claimedGameIds = ledger.claimedGameIds.slice(-15_000);
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), "utf8");
    fs.renameSync(tmp, file);
}

class ScienceClient {
    constructor(token, config) {
        this.token = token;
        this.config = config;
        this.sequence = Math.floor(Math.random() * 10_000);
        this.heartbeatSession = crypto.randomUUID();
        this.launchSignature = crypto.randomUUID();
        this.clientLaunchId = crypto.randomUUID();
        this.analyticsToken = null;
        this.analyticsFetchedAt = 0;
        this.userId = null;
        this.username = "";
        this.superProps = Buffer.from(JSON.stringify({
            os: "Windows",
            browser: "Discord Client",
            release_channel: "stable",
            client_version: FALLBACK_CLIENT_VERSION,
            os_version: FALLBACK_OS_VERSION,
            os_arch: "x64",
            app_arch: "x64",
            system_locale: config.locale,
            has_client_mods: false,
            browser_user_agent: FALLBACK_USER_AGENT,
            browser_version: "42.7.1",
            os_sdk_version: "26200",
            client_build_number: FALLBACK_BUILD_NUMBER,
            native_build_number: FALLBACK_NATIVE_BUILD,
            client_event_source: null,
            client_app_state: "focused",
            client_launch_id: this.clientLaunchId,
            launch_signature: this.launchSignature,
            client_heartbeat_session_id: this.heartbeatSession
        }), "utf8").toString("base64");
    }

    headers(extra = {}) {
        const h = {
            authorization: this.token,
            "content-type": "application/json",
            "user-agent": FALLBACK_USER_AGENT,
            "x-discord-locale": this.config.locale,
            "x-super-properties": this.superProps,
            ...extra
        };
        if (this.config.cookie) h.cookie = this.config.cookie;
        return h;
    }

    async request(url, init = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const res = await fetch(url, { ...init, headers: this.headers(init.headers), signal: controller.signal });
            if (res.status === 204) return { ok: true, status: 204, body: null, headers: res.headers };
            const text = await res.text();
            let body = null;
            try { body = text ? JSON.parse(text) : null; } catch { body = text; }
            if (!res.ok) {
                const retryAfter = Number(res.headers.get("retry-after") || body?.retry_after || 0);
                const err = new Error(
                    res.status === 401 ? "Discord rejected the token (HTTP 401)."
                        : res.status === 403 && typeof body === "string" && body.includes("Just a moment")
                            ? "Blocked by Cloudflare on this IP (HTTP 403). Try a different IP or set DISCORD_COOKIE/CF_CLEARANCE."
                            : `Discord HTTP ${res.status}: ${body?.message ?? String(text).slice(0, 140)}`
                );
                err.status = res.status;
                err.retryAfterMs = retryAfter > 0 ? Math.ceil(retryAfter * 1_000) : 0;
                throw err;
            }
            return { ok: true, status: res.status, body, headers: res.headers };
        } finally {
            clearTimeout(timer);
        }
    }

    async fetchMe(force = false) {
        if (!force && this.userId && this.analyticsToken && Date.now() - this.analyticsFetchedAt < TOKEN_MAX_AGE_MS) {
            return { userId: this.userId, username: this.username, analyticsToken: this.analyticsToken };
        }
        const { body } = await this.request(`${API_BASE}/users/@me?with_analytics_token=true`, { method: "GET" });
        if (!body?.id) throw new Error("Could not read user ID from /users/@me.");
        this.userId = String(body.id);
        this.username = String(body.username ?? body.id);
        if (typeof body.analytics_token === "string" && body.analytics_token !== "") {
            this.analyticsToken = body.analytics_token;
            this.analyticsFetchedAt = Date.now();
        }
        return { userId: this.userId, username: this.username, analyticsToken: this.analyticsToken };
    }

    buildLaunch(game, fingerprint, ts) {
        return {
            type: "launch_game",
            properties: {
                client_track_timestamp: ts,
                client_heartbeat_session_id: this.heartbeatSession,
                event_sequence_number: ++this.sequence,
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
                current_user_status: this.config.status,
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
                rendered_locale: this.config.locale,
                launch_signature: this.launchSignature,
                client_rtc_state: null,
                client_app_state: "focused",
                client_send_timestamp: ts,
                ...(fingerprint ? { executable_fingerprint: fingerprint } : {})
            }
        };
    }

    buildHeartbeat(game, durationMs, gameSessionId, initial, final, ts) {
        return {
            type: "running_game_heartbeat",
            properties: {
                client_track_timestamp: ts,
                client_heartbeat_session_id: this.heartbeatSession,
                event_sequence_number: ++this.sequence,
                game_id: game.id,
                game_name: game.name,
                game_metadata: null,
                game_executable: game.exeName,
                game_detection_enabled: true,
                initial_heartbeat: initial,
                final_heartbeat: final,
                game_session_id: gameSessionId,
                duration_tracked_ms: Math.max(0, Math.round(durationMs)),
                rtc_connection_id: null,
                media_session_id: null,
                launch_signature: this.launchSignature,
                client_app_state: "focused",
                client_send_timestamp: ts
            }
        };
    }

    async postScience(events) {
        const { analyticsToken } = await this.fetchMe();
        if (!analyticsToken) {
            throw new Error("Discord did not return analytics_token. Enable Data Personalization under Discord Data & Privacy.");
        }
        try {
            await this.request(`${API_BASE}/science`, {
                method: "POST",
                body: JSON.stringify({ token: analyticsToken, events })
            });
        } catch (err) {
            if (err.status === 401 || err.status === 403) this.analyticsToken = null;
            throw err;
        }
    }

    async sendLiveHeartbeat(game, gameSessionId, durationMs, { initial = false, final = false, sendLaunch = false } = {}) {
        const { userId } = await this.fetchMe();
        const now = Date.now();
        const events = [];
        if (sendLaunch) {
            events.push(this.buildLaunch(game, generateExecutableFingerprint(userId, game), now));
        }
        events.push(this.buildHeartbeat(game, durationMs, gameSessionId, initial, final, now));
        await this.postScience(events);
    }

    async sendVarietyBatch(games, durationMs) {
        const { userId } = await this.fetchMe();
        const now = Date.now();
        const events = [];
        let cursor = now;
        for (const game of games) {
            const end = Math.max(MIN_DURATION_MS, cursor - Math.floor(Math.random() * 15_000));
            const start = Math.max(0, end - durationMs);
            cursor = start - (15_000 + Math.floor(Math.random() * 45_000));
            const sessionId = crypto.randomUUID();
            const fp = generateExecutableFingerprint(userId, game);
            events.push(
                this.buildLaunch(game, fp, start),
                this.buildHeartbeat(game, 0, sessionId, true, false, start),
                this.buildHeartbeat(game, durationMs, sessionId, false, true, end)
            );
        }
        await this.postScience(events);
    }
}

class GatewayClient {
    constructor(label, token, config) {
        this.label = label;
        this.token = token;
        this.config = config;
        this.ws = null;
        this.seq = null;
        this.sessionId = null;
        this.resumeUrl = null;
        this.userId = null;
        this.heartbeatTimer = null;
        this.ackReceived = true;
        this.closed = false;
        this.reconnectDelayMs = 2_000;
        this.activities = [];
        this.voiceTarget = null;
        this.streamKey = null;
        this.onReady = null;
        this.onDispatch = null;
    }

    connect() {
        if (this.closed) return;
        const url = this.resumeUrl || GATEWAY_URL;
        this.ws = new WebSocket(url);

        this.ws.addEventListener("open", () => {
            log("INFO", this.label, `Gateway connected (${this.resumeUrl ? "resume" : "fresh"})`);
        });

        this.ws.addEventListener("message", event => {
            let packet;
            try { packet = JSON.parse(String(event.data)); } catch { return; }
            if (typeof packet.s === "number") this.seq = packet.s;

            switch (packet.op) {
                case OP.HELLO: {
                    const interval = Number(packet.d?.heartbeat_interval) || 41_250;
                    this.startHeartbeat(interval);
                    if (this.sessionId && this.seq != null) {
                        this.send(OP.RESUME, { token: this.token, session_id: this.sessionId, seq: this.seq });
                    } else {
                        this.send(OP.IDENTIFY, {
                            token: this.token,
                            capabilities: 16381,
                            properties: {
                                os: "Windows",
                                browser: "Discord Client",
                                device: "",
                                system_locale: this.config.locale,
                                browser_user_agent: FALLBACK_USER_AGENT,
                                browser_version: "42.7.1",
                                os_version: FALLBACK_OS_VERSION,
                                release_channel: "stable",
                                client_build_number: FALLBACK_BUILD_NUMBER,
                                native_build_number: FALLBACK_NATIVE_BUILD
                            },
                            presence: {
                                status: this.config.status,
                                since: 0,
                                activities: this.activities,
                                afk: false
                            },
                            compress: false
                        });
                    }
                    break;
                }
                case OP.HEARTBEAT:
                    this.send(OP.HEARTBEAT, this.seq);
                    break;
                case OP.HEARTBEAT_ACK:
                    this.ackReceived = true;
                    break;
                case OP.RECONNECT:
                    log("WARN", this.label, "Gateway requested reconnect.");
                    this.ws?.close(4000, "Reconnect");
                    break;
                case OP.INVALID_SESSION:
                    if (!packet.d) {
                        this.sessionId = null;
                        this.resumeUrl = null;
                        this.seq = null;
                    }
                    setTimeout(() => this.ws?.close(4000, "Invalid session"), 2_000);
                    break;
                case OP.DISPATCH:
                    if (packet.t === "READY") {
                        this.sessionId = packet.d?.session_id ?? null;
                        this.resumeUrl = packet.d?.resume_gateway_url
                            ? `${packet.d.resume_gateway_url}/?v=10&encoding=json`
                            : null;
                        this.userId = packet.d?.user?.id ?? this.userId;
                        this.reconnectDelayMs = 2_000;
                        log("INFO", this.label, `Ready as ${packet.d?.user?.username ?? this.userId}`);
                        this.reapplyState();
                        this.onReady?.(packet.d);
                    } else if (packet.t === "RESUMED") {
                        this.reconnectDelayMs = 2_000;
                        log("INFO", this.label, "Session resumed.");
                        this.reapplyState();
                    }
                    this.onDispatch?.(packet.t, packet.d);
                    break;
            }
        });

        this.ws.addEventListener("close", event => {
            this.stopHeartbeat();
            if (this.closed) return;
            if (event.code === 4004) {
                log("ERROR", this.label, "Authentication failed (code 4004). Check your token.");
                process.exitCode = 1;
                this.closed = true;
                return;
            }
            const delay = this.reconnectDelayMs;
            this.reconnectDelayMs = Math.min(60_000, this.reconnectDelayMs * 2);
            log("WARN", this.label, `Gateway closed (code ${event.code}). Reconnecting in ${Math.round(delay / 1_000)}s...`);
            setTimeout(() => this.connect(), delay);
        });

        this.ws.addEventListener("error", err => {
            log("WARN", this.label, `Gateway socket error: ${err?.message ?? "unknown"}`);
        });
    }

    startHeartbeat(intervalMs) {
        this.stopHeartbeat();
        this.ackReceived = true;
        this.heartbeatTimer = setInterval(() => {
            if (!this.ackReceived) {
                log("WARN", this.label, "Missed heartbeat ACK; reconnecting.");
                this.ws?.close(4000, "Zombie heartbeat");
                return;
            }
            this.ackReceived = false;
            this.send(OP.HEARTBEAT, this.seq);
        }, intervalMs);
    }

    stopHeartbeat() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    }

    send(op, d) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ op, d }));
        }
    }

    setActivities(activities) {
        this.activities = activities;
        this.send(OP.PRESENCE_UPDATE, {
            since: 0,
            activities,
            status: this.config.status,
            afk: false
        });
    }

    joinVoice(guildId, channelId, { selfMute = true, selfDeaf = false } = {}) {
        this.voiceTarget = { guildId, channelId, selfMute, selfDeaf };
        this.send(OP.VOICE_STATE_UPDATE, {
            guild_id: guildId,
            channel_id: channelId,
            self_mute: selfMute,
            self_deaf: selfDeaf,
            self_video: false
        });
    }

    leaveVoice() {
        if (this.voiceTarget) {
            this.send(OP.VOICE_STATE_UPDATE, {
                guild_id: this.voiceTarget.guildId,
                channel_id: null,
                self_mute: false,
                self_deaf: false,
                self_video: false
            });
            this.voiceTarget = null;
        }
    }

    createStream(guildId, channelId) {
        this.send(OP.STREAM_CREATE, {
            type: "guild",
            guild_id: guildId,
            channel_id: channelId,
            preferred_region: null
        });
    }

    setStreamPaused(streamKey, paused) {
        this.streamKey = streamKey;
        this.send(OP.STREAM_SET_PAUSED, { stream_key: streamKey, paused });
    }

    watchStream(streamKey) {
        this.streamKey = streamKey;
        this.send(OP.STREAM_WATCH, { stream_key: streamKey });
    }

    pingStream(streamKey) {
        if (streamKey) this.send(OP.STREAM_PING, { stream_key: streamKey });
    }

    deleteStream(streamKey) {
        if (streamKey) this.send(OP.STREAM_DELETE, { stream_key: streamKey });
        this.streamKey = null;
    }

    reapplyState() {
        if (this.activities.length > 0) this.setActivities(this.activities);
        if (this.voiceTarget) {
            this.joinVoice(this.voiceTarget.guildId, this.voiceTarget.channelId, this.voiceTarget);
        }
    }

    close() {
        this.closed = true;
        this.stopHeartbeat();
        if (this.streamKey) this.deleteStream(this.streamKey);
        this.leaveVoice();
        if (this.activities.length > 0) this.setActivities([]);
        try { this.ws?.close(1000, "Shutdown"); } catch { /* ignore */ }
    }
}

export function normalizeDetectableGames(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const games = [];
    for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const id = typeof item.id === "string" ? item.id.trim() : "";
        const name = typeof item.name === "string" ? item.name.trim() : "";
        if (!/^\d+$/.test(id) || !name || seen.has(id) || !Array.isArray(item.executables)) continue;
        const winExes = item.executables.filter(
            e => e && e.os === "win32" && typeof e.name === "string" && e.name.replace(/^>/, "").trim() !== ""
        );
        if (winExes.length === 0) continue;
        const pick = winExes.find(e => !e.is_launcher && !e.isLauncher) ?? winExes[0];
        seen.add(id);
        games.push({
            id,
            name,
            exeName: pick.name.replace(/^>/, "").trim(),
            isLauncher: Boolean(pick.is_launcher || pick.isLauncher)
        });
    }
    return games;
}

async function fetchCatalogue(science) {
    for (const url of DETECTABLE_URLS) {
        try {
            const res = await fetch(url, { headers: { "user-agent": FALLBACK_USER_AGENT } });
            if (!res.ok) continue;
            const games = normalizeDetectableGames(await res.json());
            if (games.length > 0) return games;
        } catch {
            // Try next URL.
        }
    }
    const { body } = await science.request(`${API_BASE}/applications/detectable`, { method: "GET" });
    const games = normalizeDetectableGames(body);
    if (games.length === 0) throw new Error("Could not load Discord's detectable Windows game catalog.");
    return games;
}

export function pickGames(catalogue, { pinned = [], count = 1, excludeIds = new Set() } = {}) {
    if (pinned.length > 0) {
        const chosen = [];
        const used = new Set();
        for (const query of pinned) {
            const lower = query.toLowerCase();
            const match = catalogue.find(g => g.id === query || g.name.toLowerCase() === lower)
                ?? catalogue.find(g => g.name.toLowerCase().includes(lower));
            if (match && !used.has(match.id)) {
                used.add(match.id);
                chosen.push(match);
            }
        }
        if (chosen.length > 0) return chosen.slice(0, 5);
    }
    const fresh = catalogue.filter(g => !excludeIds.has(g.id) && !g.isLauncher);
    const pool = fresh.length >= count ? [...fresh] : [...catalogue.filter(g => !excludeIds.has(g.id))];
    const source = pool.length >= count ? pool : [...catalogue];
    for (let i = 0; i < Math.min(count, source.length); i++) {
        const j = i + Math.floor(Math.random() * (source.length - i));
        [source[i], source[j]] = [source[j], source[i]];
    }
    return source.slice(0, count);
}

function sleep(ms, signal) {
    if (ms <= 0 || signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
        const onAbort = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

async function runVariety(science, catalogue, ledger, config, signal) {
    const needed = Math.max(0, config.varietyTarget - ledger.varietyGames);
    if (needed <= 0) {
        log("INFO", "variety", `Target already reached (${ledger.varietyGames}/${config.varietyTarget} games).`);
        return;
    }
    const exclude = new Set(ledger.claimedGameIds);
    const pool = pickGames(catalogue, { count: needed, excludeIds: exclude });
    const durationMs = Math.round(config.varietyMinutes * 60_000);
    log("INFO", "variety", `Claiming ${pool.length} unused Windows games (${config.varietyMinutes}m each)...`);

    for (let offset = 0; offset < pool.length && !signal.aborted; offset += BATCH_SIZE) {
        const batch = pool.slice(offset, offset + BATCH_SIZE);
        for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
            try {
                await science.sendVarietyBatch(batch, durationMs);
                const known = new Set(ledger.claimedGameIds);
                let added = 0;
                for (const g of batch) {
                    if (!known.has(g.id)) {
                        ledger.claimedGameIds.push(g.id);
                        added++;
                    }
                }
                ledger.varietyGames = Math.max(ledger.varietyGames + added, ledger.claimedGameIds.length);
                recordHistory(ledger.history, "variety", added);
                saveLedger(config.dataDir, science.userId, ledger);
                log("INFO", "variety", `Progress: ${Math.min(offset + batch.length, pool.length)}/${pool.length} games claimed.`);
                break;
            } catch (err) {
                const waitMs = err.retryAfterMs || 3_000;
                log("WARN", "variety", `${err.message} (retrying in ${Math.round(waitMs / 1_000)}s)`);
                if (err.status === 401) throw err;
                await sleep(waitMs, signal);
            }
        }
        await sleep(750, signal);
    }
}

async function runLiveAndStream(science, gateway, watcherGateway, catalogue, ledger, config, signal) {
    const enableStream = (config.mode === "stream" || config.mode === "all") && config.guildId && config.channelId;
    const enableGame = config.mode === "live" || config.mode === "all" || (enableStream && config.coIdleGame);

    if ((config.mode === "stream") && (!config.guildId || !config.channelId)) {
        throw new Error("MODE=stream requires both GUILD_ID and CHANNEL_ID.");
    }

    if (enableStream) {
        log("WARN", "stream", "Headless mode performs Gateway VC join, STREAM_CREATE, and WATCHER STREAM_WATCH signaling. Note: Discord media servers verify WebRTC video frames for Streaming badge hours, so verify credit on your profile or use the desktop client if Streaming hours do not increment.");
    }

    const rotated = new Set(ledger.claimedGameIds);
    let activeGames = [];
    let sessions = [];
    let startedAt = Date.now();
    let lastHeartbeatAt = Date.now();
    let lastSaveAt = Date.now();
    let lastRotateAt = Date.now();
    let lastStreamPingAt = 0;
    let streamStartedAt = Date.now();
    let streamKey = null;

    const mountGames = async () => {
        if (!enableGame) return;
        activeGames = pickGames(catalogue, {
            pinned: config.games,
            count: config.games.length > 0 ? config.games.length : config.concurrentGames,
            excludeIds: rotated
        });
        const now = Date.now();
        startedAt = now;
        lastHeartbeatAt = now;
        lastRotateAt = now;
        sessions = activeGames.map(g => {
            rotated.add(g.id);
            return { game: g, sessionId: crypto.randomUUID(), startedAt: now };
        });

        gateway.setActivities(sessions.map(s => ({
            name: s.game.name,
            type: 0,
            application_id: s.game.id,
            timestamps: { start: s.startedAt }
        })));

        for (const s of sessions) {
            try {
                await science.sendLiveHeartbeat(s.game, s.sessionId, 0, { initial: true, sendLaunch: true });
            } catch (err) {
                log("WARN", "live", `Initial heartbeat failed for ${s.game.name}: ${err.message}`);
            }
        }
        log("INFO", "live", `Idling: ${sessions.map(s => s.game.name).join(", ")}`);
    };

    const flushFinalHeartbeats = async () => {
        const elapsed = Date.now() - lastHeartbeatAt;
        for (const s of sessions) {
            if (elapsed >= MIN_DURATION_MS) {
                await science.sendLiveHeartbeat(s.game, s.sessionId, elapsed, { final: true }).catch(() => undefined);
            }
        }
    };

    const startStreamSignaling = () => {
        if (!enableStream) return;
        streamKey = buildStreamKey(config.guildId, config.channelId, science.userId);
        streamStartedAt = Date.now();
        gateway.joinVoice(config.guildId, config.channelId, { selfMute: true, selfDeaf: false });
        setTimeout(() => {
            if (signal.aborted) return;
            gateway.createStream(config.guildId, config.channelId);
            gateway.setStreamPaused(streamKey, false);
            log("INFO", "stream", `Joined VC ${config.channelId} in guild ${config.guildId} and created stream ${streamKey}`);
            if (watcherGateway) {
                watcherGateway.joinVoice(config.guildId, config.channelId, { selfMute: true, selfDeaf: true });
                setTimeout(() => {
                    if (signal.aborted) return;
                    watcherGateway.watchStream(streamKey);
                    log("INFO", "watcher", `Watcher watching stream ${streamKey}`);
                }, 2_000);
            }
        }, 2_000);
    };

    await mountGames();
    startStreamSignaling();

    let lastTick = Date.now();
    try {
        while (!signal.aborted) {
            await sleep(5_000, signal);
            if (signal.aborted) break;
            const now = Date.now();
            const delta = Math.min(Math.max(0, now - lastTick), 30_000);
            lastTick = now;

            if (enableGame && sessions.length > 0) {
                ledger.liveGameMs += delta;
                recordHistory(ledger.history, "time", delta, now);
                if (now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
                    const beatMs = now - lastHeartbeatAt;
                    let anyOk = false;
                    for (const s of sessions) {
                        try {
                            await science.sendLiveHeartbeat(s.game, s.sessionId, beatMs, { initial: false, final: false });
                            anyOk = true;
                        } catch (err) {
                            log("WARN", "live", `Heartbeat failed for ${s.game.name}: ${err.message}`);
                        }
                    }
                    if (anyOk) {
                        lastHeartbeatAt = now;
                        log("INFO", "live", `Heartbeat OK · Total tracked Game Time: ${(ledger.liveGameMs / 3_600_000).toFixed(2)}h`);
                    }
                }
                if (config.games.length === 0 && now - lastRotateAt >= config.rotateHours * 3_600_000) {
                    await flushFinalHeartbeats();
                    await mountGames();
                }
                if (config.targetHours > 0 && ledger.liveGameMs >= config.targetHours * 3_600_000 && !enableStream) {
                    log("INFO", "live", `Reached target of ${config.targetHours}h Game Time.`);
                    break;
                }
            }

            if (enableStream && streamKey) {
                ledger.streamMs += delta;
                recordHistory(ledger.history, "stream", delta, now);
                if (now - lastStreamPingAt >= STREAM_PING_MS) {
                    gateway.pingStream(streamKey);
                    watcherGateway?.pingStream(streamKey);
                    lastStreamPingAt = now;
                }
                if (config.streamCheckpointHours > 0 && now - streamStartedAt >= config.streamCheckpointHours * 3_600_000) {
                    log("INFO", "stream", "Running stream checkpoint restart...");
                    gateway.deleteStream(streamKey);
                    await sleep(3_000, signal);
                    if (!signal.aborted) startStreamSignaling();
                }
                if (config.streamTargetHours > 0 && ledger.streamMs >= config.streamTargetHours * 3_600_000) {
                    log("INFO", "stream", `Reached target of ${config.streamTargetHours}h Streaming.`);
                    break;
                }
            }

            if (now - lastSaveAt >= SAVE_INTERVAL_MS) {
                saveLedger(config.dataDir, science.userId, ledger);
                lastSaveAt = now;
            }
        }
    } finally {
        await flushFinalHeartbeats();
        saveLedger(config.dataDir, science.userId, ledger);
    }
}

function printHelp() {
    console.log(`BadgeFarmer Headless VPS Runner (Linux / Windows / Docker / systemd)

Usage:
  node index.mjs [--mode live|variety|stream|all] [--status] [--help]

Required environment variables (or .env file):
  DISCORD_TOKEN           Main Discord user token

Optional environment variables:
  MODE                    live (default), variety, stream, or all
  STATUS                  online (default), idle, or dnd
  GAMES                   Comma-separated game names or IDs to pin (up to 5)
  CONCURRENT_GAMES        1 to 5 (default 1)
  TARGET_HOURS            Game Time goal in hours (0 = 24/7, default 5000)
  VARIETY_TARGET          Variety goal in unique games (default 100)
  VARIETY_MINUTES         Minutes per variety session (default 5)
  GUILD_ID                Target server ID for stream / all mode
  CHANNEL_ID              Target voice channel ID for stream / all mode
  WATCHER_TOKEN           Optional alt account token to watch the stream in VC
  STREAM_TARGET_HOURS     Stream goal in hours (0 = 24/7, default 5000)
  STREAM_CHECKPOINT_HOURS Stream checkpoint restart interval (default 2, 0 = off)
  CO_IDLE_GAME            true/false (default true — idle a game while streaming)
  ROTATE_HOURS            Hours before rotating auto-picked games (default 12)
  DISCORD_COOKIE          Optional Cookie header (or CF_CLEARANCE)
  DATA_DIR                Persistent ledger directory (default ./data)
`);
}

async function main() {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    loadEnvFromDisk(path.join(dir, ".env"));
    loadEnvFromDisk(path.resolve(".env"));

    const config = buildConfig(process.env, process.argv.slice(2));
    if (config.help) {
        printHelp();
        return;
    }
    if (!config.token) {
        log("ERROR", "main", "DISCORD_TOKEN is required. Copy .env.example to .env and set DISCORD_TOKEN.");
        process.exit(1);
    }

    const science = new ScienceClient(config.token, config);
    const me = await science.fetchMe(true);
    const ledger = loadLedger(config.dataDir, me.userId);
    log("INFO", "main", `Authenticated as ${me.username} (${me.userId}) · mode=${config.mode}`);
    log("INFO", "main", `Saved ledger: Game Time ${(ledger.liveGameMs / 3_600_000).toFixed(2)}h · Variety ${ledger.varietyGames} games · Stream ${(ledger.streamMs / 3_600_000).toFixed(2)}h`);

    if (config.statusOnly) return;

    const ac = new AbortController();
    const shutdown = sig => {
        if (ac.signal.aborted) return;
        log("INFO", "main", `Received ${sig}, flushing heartbeats and shutting down...`);
        ac.abort();
    };
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    const catalogue = await fetchCatalogue(science);
    log("INFO", "main", `Loaded ${catalogue.length} detectable Windows games.`);

    if (config.mode === "variety" || config.mode === "all") {
        await runVariety(science, catalogue, ledger, config, ac.signal);
        if (config.mode === "variety" || ac.signal.aborted) return;
    }

    const gateway = new GatewayClient("gateway", config.token, config);
    let watcherGateway = null;
    if (config.watcherToken && (config.mode === "stream" || config.mode === "all")) {
        watcherGateway = new GatewayClient("watcher", config.watcherToken, config);
    }

    const readyPromise = new Promise(resolve => { gateway.onReady = resolve; });
    gateway.connect();
    watcherGateway?.connect();

    await Promise.race([readyPromise, sleep(15_000, ac.signal)]);
    if (!ac.signal.aborted) {
        try {
            await runLiveAndStream(science, gateway, watcherGateway, catalogue, ledger, config, ac.signal);
        } finally {
            watcherGateway?.close();
            gateway.close();
        }
    } else {
        watcherGateway?.close();
        gateway.close();
    }
    log("INFO", "main", "Shutdown complete.");
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
    main().catch(err => {
        log("ERROR", "main", err?.message ?? String(err));
        process.exit(1);
    });
}
