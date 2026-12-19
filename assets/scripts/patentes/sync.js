import { countries } from './data/countries.js';
import { getRuntimeConfig } from './config.js';

export const PATENTES_STORAGE_KEY = 'patentes';
export const ACHIEVEMENTS_STORAGE_KEY = 'patentes_achievements';
export const BACKUP_STORAGE_KEY = 'patentes_pre_sync_backup';
export const TOMBSTONES_STORAGE_KEY = 'patentes_sync_tombstones';
export const SYNC_VERSION_KEY = 'patentes_sync_version';
export const SYNC_DIRTY_KEY = 'patentes_sync_dirty';

let activeWidget = null;
let activeOnUpdated = null;
let activeOnAchievementsUnlocked = null;
let activeOnAutoJoinedGroups = null;
let activeOnAuthChange = null;
let syncTimer = null;
let syncInFlight = null;

export function getServerAchievements() {
    try {
        const raw = localStorage.getItem(ACHIEVEMENTS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

export async function getSyncAuthToken() {
    if (!activeWidget || typeof activeWidget.getAccessToken !== 'function') return null;
    try {
        return await activeWidget.getAccessToken();
    } catch {
        return null;
    }
}

export function getSyncUser() {
    if (!activeWidget || typeof activeWidget.getUser !== 'function') return null;
    try {
        return activeWidget.getUser() || null;
    } catch {
        return null;
    }
}

export function getSyncApiUrl() {
    return getRuntimeConfig().syncApiUrl;
}

/**
 * Deterministic ID for legacy captures that don't have a UUID yet.
 * Two devices with the same exported/imported item produce the exact same ID.
 */
export function computeLegacyId(item) {
    const patente = String(item?.patente || '').trim().toUpperCase();
    const date = String(item?.date || '');
    const lat = Number(item?.lat ?? 0).toFixed(6);
    const lon = Number(item?.lon ?? 0).toFixed(6);
    return `legacy:${patente}|${date}|${lat}|${lon}`;
}

/**
 * Resolve country name from a complete diplomatic plate (e.g. D001BGA -> REINO DE ESPAÑA).
 */
export function resolveCountryFromPatente(patente) {
    const clean = String(patente || '').trim().toUpperCase();
    if (/^[A-Z]\d{3}[A-Z]{3}$/.test(clean)) {
        const code = clean.substring(4, 6);
        return countries[code] || null;
    }
    return null;
}

/**
 * Ensure a localStorage item has stable id, updatedAt, and denormalized country
 * while preserving the original { patente, lat, lon, date } fields.
 */
export function normalizePatenteItem(item, { isNew = false, nowIso = new Date().toISOString() } = {}) {
    const patente = String(item?.patente || '').trim().toUpperCase();
    const date = item?.date || nowIso;
    const id = item?.id || (isNew && typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : computeLegacyId({ ...item, patente, date }));
    const updatedAt = item?.updatedAt || (isNew ? nowIso : date);
    const country = item?.country ?? resolveCountryFromPatente(patente);
    const carMake = typeof item?.carMake === 'string' && item.carMake.trim()
        ? item.carMake.trim().slice(0, 80)
        : null;
    const carModel = typeof item?.carModel === 'string' && item.carModel.trim()
        ? item.carModel.trim().slice(0, 80)
        : null;

    return {
        ...item,
        id,
        patente,
        lat: Number(item?.lat),
        lon: Number(item?.lon),
        date,
        updatedAt,
        country,
        carMake,
        carModel,
    };
}

export function readLocalPatentes() {
    try {
        const raw = localStorage.getItem(PATENTES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function createPreSyncBackupIfNeeded(items) {
    if (!Array.isArray(items) || items.length === 0) return false;
    if (localStorage.getItem(BACKUP_STORAGE_KEY)) return false;
    localStorage.setItem(
        BACKUP_STORAGE_KEY,
        JSON.stringify({
            createdAt: new Date().toISOString(),
            items,
        })
    );
    return true;
}

export function readTombstones() {
    try {
        const raw = localStorage.getItem(TOMBSTONES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * Record tombstones for deleted items only when sync is active (logged in or previously synced).
 */
export function recordTombstones(items, { force = false } = {}) {
    if (!Array.isArray(items) || items.length === 0) return;
    const syncActive =
        force ||
        Boolean(localStorage.getItem(SYNC_VERSION_KEY)) ||
        Boolean(activeWidget?.getUser?.());
    if (!syncActive) return;

    const nowIso = new Date().toISOString();
    const current = readTombstones();
    const byId = new Map(current.map((t) => [t.id, t]));

    for (const item of items) {
        const normalized = normalizePatenteItem(item, { nowIso });
        byId.set(normalized.id, { id: normalized.id, deletedAt: nowIso });
    }

    localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(Array.from(byId.values())));
    localStorage.setItem(SYNC_DIRTY_KEY, 'true');
}

export function markSyncDirty() {
    localStorage.setItem(SYNC_DIRTY_KEY, 'true');
}

export function isCloudSyncActive() {
    return Boolean(activeWidget?.getUser?.() && localStorage.getItem(SYNC_VERSION_KEY));
}

function updateWidgetStatus(widget, state, label) {
    if (widget && typeof widget.setStatus === 'function') {
        widget.setStatus(state, label);
    }
}

/**
 * Perform a single cloud sync with Saul.
 * Never overwrites localStorage['patentes'] unless 200 OK + zero-data-loss checks pass.
 */
export async function syncNow({
    widget = activeWidget,
    onUpdated = activeOnUpdated,
    fetchFn = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null,
} = {}) {
    if (!widget || typeof widget.getAccessToken !== 'function') {
        return { synced: false, reason: 'no_widget' };
    }
    if (!fetchFn) {
        return { synced: false, reason: 'no_fetch' };
    }

    if (syncInFlight) {
        return syncInFlight;
    }

    syncInFlight = (async () => {
      try {
        const token = await widget.getAccessToken();
        if (!token) {
            updateWidgetStatus(widget, 'idle', '');
            return { synced: false, reason: 'unauthenticated' };
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            markSyncDirty();
            updateWidgetStatus(widget, 'offline', 'Sin conexión');
            return { synced: false, reason: 'offline' };
        }

        updateWidgetStatus(widget, 'syncing', 'Sincronizando...');

        const rawLocal = readLocalPatentes();
        createPreSyncBackupIfNeeded(rawLocal);

        const nowIso = new Date().toISOString();
        const normalizedLocal = rawLocal.map((item) => normalizePatenteItem(item, { nowIso }));
        const isFirstSync = !localStorage.getItem(SYNC_VERSION_KEY);
        const pendingTombstones = isFirstSync ? [] : readTombstones();
        const { syncApiUrl } = getRuntimeConfig();

        try {
            const res = await fetchFn(`${syncApiUrl}/api/sync`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    items: normalizedLocal,
                    tombstones: pendingTombstones,
                }),
            });

            const data = await res.json().catch(() => null);
            if (!res.ok || !data || data.ok !== true || !Array.isArray(data.items)) {
                markSyncDirty();
                updateWidgetStatus(widget, 'error', 'Error de sync');
                return { synced: false, reason: 'server_error', status: res.status };
            }

            // Zero-data-loss guardrail: first sync is strictly additive, so cloud cannot return fewer items than local.
            if (isFirstSync && normalizedLocal.length > 0 && data.items.length < normalizedLocal.length) {
                markSyncDirty();
                updateWidgetStatus(widget, 'error', 'Sync abortado');
                return { synced: false, reason: 'safety_abort' };
            }

            // Persist canonical cloud state ONLY after verified 200 OK + guardrail
            localStorage.setItem(PATENTES_STORAGE_KEY, JSON.stringify(data.items));
            localStorage.setItem(SYNC_VERSION_KEY, String(data.version ?? 1));
            localStorage.removeItem(SYNC_DIRTY_KEY);

            if (data.achievements && typeof data.achievements === 'object') {
                localStorage.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(data.achievements));
            }

            // Remove only the tombstones that were actually sent in this request
            if (pendingTombstones.length > 0) {
                const sentIds = new Set(pendingTombstones.map((t) => t.id));
                const remaining = readTombstones().filter((t) => !sentIds.has(t.id));
                if (remaining.length > 0) {
                    localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(remaining));
                } else {
                    localStorage.removeItem(TOMBSTONES_STORAGE_KEY);
                }
            }

            updateWidgetStatus(widget, 'synced', 'Sincronizado');
            if (typeof onUpdated === 'function') {
                onUpdated();
            }
            if (Array.isArray(data.newlyUnlocked) && data.newlyUnlocked.length > 0 && typeof activeOnAchievementsUnlocked === 'function') {
                activeOnAchievementsUnlocked(data.newlyUnlocked);
            }
            if (Array.isArray(data.autoJoinedGroups) && data.autoJoinedGroups.length > 0 && typeof activeOnAutoJoinedGroups === 'function') {
                activeOnAutoJoinedGroups(data.autoJoinedGroups);
            }
            return {
                synced: true,
                version: data.version,
                count: data.items.length,
                achievements: data.achievements || {},
                newlyUnlocked: data.newlyUnlocked || [],
                autoJoinedGroups: data.autoJoinedGroups || [],
            };
        } catch (err) {
            markSyncDirty();
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            updateWidgetStatus(widget, offline ? 'offline' : 'error', offline ? 'Sin conexión' : 'Error de red');
            return { synced: false, reason: 'network_error', error: err };
        }
      } finally {
          syncInFlight = null;
      }
    })();

    return syncInFlight;
}

export function scheduleSync(delayMs = 800) {
    if (!activeWidget?.getUser?.()) return;
    markSyncDirty();
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
        syncTimer = null;
        void syncNow();
    }, delayMs);
}

function injectWidgetScript(ssoOrigin) {
    const src = `${ssoOrigin}/widget.js`;
    if (document.querySelector(`script[src="${src}"]`)) return;
    const script = document.createElement('script');
    script.type = 'module';
    script.src = src;
    document.head.appendChild(script);
}

/**
 * Mount <gati-sso-widget> into #gati-sso-mount (if present) and wire sync lifecycle.
 */
export function initSync({ onUpdated, onAchievementsUnlocked, onAutoJoinedGroups, onAuthChange } = {}) {
    activeOnUpdated = onUpdated || null;
    activeOnAchievementsUnlocked = onAchievementsUnlocked || null;
    activeOnAutoJoinedGroups = onAutoJoinedGroups || null;
    activeOnAuthChange = onAuthChange || null;
    const mount = document.getElementById('gati-sso-mount');
    if (!mount) return null;

    const { environment, ssoOrigin } = getRuntimeConfig();
    injectWidgetScript(ssoOrigin);

    let widget = mount.querySelector('gati-sso-widget');
    if (!widget) {
        widget = document.createElement('gati-sso-widget');
        widget.setAttribute('app', 'patentes');
        widget.setAttribute('issuer', ssoOrigin);
        widget.setAttribute('environment', environment);
        mount.appendChild(widget);
    }
    activeWidget = widget;

    const registerActions = () => {
        if (typeof widget.setMenuActions === 'function') {
            widget.setMenuActions([
                {
                    id: 'sync-now',
                    label: 'Sincronizar ahora',
                    onClick: () => {
                        void syncNow();
                    },
                },
            ]);
        }
    };

    widget.addEventListener('gati-auth:ready', (e) => {
        registerActions();
        const authenticated = Boolean(e.detail?.authenticated);
        if (typeof activeOnAuthChange === 'function') activeOnAuthChange(authenticated);
        if (authenticated) {
            void syncNow();
        }
    });

    widget.addEventListener('gati-auth:login', () => {
        registerActions();
        if (typeof activeOnAuthChange === 'function') activeOnAuthChange(true);
        void syncNow();
    });

    widget.addEventListener('gati-auth:logout', () => {
        // NEVER delete localStorage['patentes'] on logout!
        localStorage.removeItem(SYNC_VERSION_KEY);
        localStorage.removeItem(SYNC_DIRTY_KEY);
        localStorage.removeItem(TOMBSTONES_STORAGE_KEY);
        localStorage.removeItem(ACHIEVEMENTS_STORAGE_KEY);
        if (typeof activeOnAuthChange === 'function') activeOnAuthChange(false);
        if (typeof activeOnUpdated === 'function') {
            activeOnUpdated();
        }
    });

    window.addEventListener('online', () => {
        if (activeWidget?.getUser?.() && localStorage.getItem(SYNC_DIRTY_KEY) === 'true') {
            void syncNow();
        }
    });

    return widget;
}

export function _resetSyncStateForTests() {
    activeWidget = null;
    activeOnUpdated = null;
    activeOnAchievementsUnlocked = null;
    activeOnAutoJoinedGroups = null;
    activeOnAuthChange = null;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = null;
    syncInFlight = null;
}
