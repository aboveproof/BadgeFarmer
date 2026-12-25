/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

import "./styles.css";

import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { classes } from "@utils/misc";
import { useForceUpdater } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import { findCssClassesLazy, onceReady } from "@webpack";
import { Clickable, FluxDispatcher, Tooltip, useEffect, UserStore } from "@webpack/common";

import {
    flushAndCleanupOnUnload,
    getStatus,
    handleAccountSwitch,
    loadCatalogue,
    maxAll,
    setShowSpoofedPresence,
    stop as stopFarmer,
    subscribe,
    syncAccountProgress
} from "./farmer";
import { setLanguagePersistHandler, setTurkish, t, watchLanguage } from "./language";
import { BadgeFarmerDashboard, BadgeIcon, closeBadgeFarmerModal, openBadgeFarmerModal } from "./ui";

const logger = new Logger("BadgeFarmer");
const HeaderBarClasses = findCssClassesLazy("clickable", "selected", "badge", "badgeContainer");

let enabled = false;
let pendingConnectionHandler: (() => void) | null = null;

function handleBeforeUnload(): void {
    flushAndCleanupOnUnload();
}

const settings = definePluginSettings({
    turkish: {
        type: OptionType.BOOLEAN,
        description: "Türkçe panel / Turkish dashboard",
        default: false,
        onChange: setTurkish
    },
    dashboard: {
        type: OptionType.COMPONENT,
        description: "Badge Farmer dashboard",
        component: () => <BadgeFarmerDashboard />
    },
    headerButton: {
        type: OptionType.BOOLEAN,
        description: "Show a badge button in the top right header bar (Equicord)",
        default: true
    },
    showSpoofedPresence: {
        type: OptionType.BOOLEAN,
        description: "Broadcast farmed games on your Discord activity status (keep enabled so Game Time credits)",
        default: true,
        onChange(value: boolean) {
            setShowSpoofedPresence(value);
        }
    },
    autoStartMaxAll: {
        type: OptionType.BOOLEAN,
        description: "Run All three on Discord startup",
        default: false
    }
});

function detachConnectionWaiter(): void {
    if (pendingConnectionHandler == null) return;
    FluxDispatcher.unsubscribe("CONNECTION_OPEN", pendingConnectionHandler);
    pendingConnectionHandler = null;
}

function onClientConnected(): void {
    if (!enabled) return;
    void syncAccountProgress(false);
    if (!settings.store.autoStartMaxAll) return;
    loadCatalogue()
        .then(apps => (enabled ? maxAll(apps) : undefined))
        .catch(error => logger.error("Could not start All three on launch", error));
}

function HeaderBadgeButton() {
    const { headerButton } = settings.use(["headerButton"]);
    const forceUpdate = useForceUpdater();
    useEffect(() => subscribe(forceUpdate), [forceUpdate]);
    useEffect(() => watchLanguage(forceUpdate), [forceUpdate]);
    const status = getStatus();
    const busy = status.mode !== "IDLE";

    if (!headerButton) return null;

    const label = busy ? t("Badge Farmer (Running)", "Badge Farmer (Çalışıyor)") : "Badge Farmer";
    const className = classes("vc-badge-farmer-header-btn", busy && "vc-badge-farmer-header-btn-busy");

    return (
        <Tooltip text={label} position="bottom">
            {({ onMouseEnter, onMouseLeave }) => (
                <Clickable
                    className={classes(HeaderBarClasses?.clickable, className)}
                    style={{ width: 24, height: 24, boxSizing: "content-box", justifyContent: "center" }}
                    onClick={() => openBadgeFarmerModal()}
                    onMouseEnter={onMouseEnter}
                    onMouseLeave={onMouseLeave}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    aria-haspopup="dialog"
                >
                    <BadgeIcon width={18} height={18} />
                </Clickable>
            )}
        </Tooltip>
    );
}

// Spread onto definePlugin so upstream Vencord compiles without Equicord's HeaderBarAPI types.
const equicordHeaderBar = {
    headerBarButton: {
        icon: BadgeIcon,
        render: HeaderBadgeButton,
        priority: 50
    }
};

export default definePlugin({
    name: "BadgeFarmer",
    description: "Earns Discord's Game Time, Variety, and Streaming badges while you keep the client open.",
    authors: [{
        name: "rico",
        id: 1361736124858630274n
    }],
    dependencies: ["UserSettingsAPI"],
    tags: ["Activity", "Customisation", "Utility"],
    searchTerms: ["badges", "farm", "game time", "game variety", "streaming", "progress"],
    settings,

    flux: {
        LOGIN_SUCCESS() {
            handleAccountSwitch();
            if (!enabled) return;
            if (UserStore?.getCurrentUser?.() != null) {
                onClientConnected();
                return;
            }
            detachConnectionWaiter();
            pendingConnectionHandler = () => {
                detachConnectionWaiter();
                onClientConnected();
            };
            FluxDispatcher.subscribe("CONNECTION_OPEN", pendingConnectionHandler);
        },
        LOGOUT() {
            detachConnectionWaiter();
            handleAccountSwitch();
        }
    },

    toolboxActions: {
        "Open Badge Farmer"() {
            openBadgeFarmerModal();
        }
    },

    ...equicordHeaderBar,

    start() {
        enabled = true;
        setTurkish(settings.store.turkish);
        setLanguagePersistHandler(value => {
            settings.store.turkish = value;
        });
        setShowSpoofedPresence(settings.store.showSpoofedPresence !== false);
        window.addEventListener("beforeunload", handleBeforeUnload);

        onceReady
            .then(() => {
                if (!enabled) return;
                if (UserStore?.getCurrentUser?.() != null) {
                    onClientConnected();
                    return;
                }
                pendingConnectionHandler = () => {
                    detachConnectionWaiter();
                    onClientConnected();
                };
                FluxDispatcher.subscribe("CONNECTION_OPEN", pendingConnectionHandler);
            })
            .catch(error => logger.error("Failed waiting for Discord startup", error));
    },

    stop() {
        enabled = false;
        setLanguagePersistHandler(null);
        window.removeEventListener("beforeunload", handleBeforeUnload);
        detachConnectionWaiter();
        closeBadgeFarmerModal();
        stopFarmer();
    }
});
