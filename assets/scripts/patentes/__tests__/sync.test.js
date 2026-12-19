import { getRuntimeConfig } from '../config.js';
import {
    BACKUP_STORAGE_KEY,
    PATENTES_STORAGE_KEY,
    SYNC_DIRTY_KEY,
    SYNC_VERSION_KEY,
    TOMBSTONES_STORAGE_KEY,
    _resetSyncStateForTests,
    computeLegacyId,
    createPreSyncBackupIfNeeded,
    initSync,
    isCloudSyncActive,
    markSyncDirty,
    normalizePatenteItem,
    readLocalPatentes,
    readTombstones,
    recordTombstones,
    resolveCountryFromPatente,
    scheduleSync,
    syncNow,
} from '../sync.js';

describe('config.js', () => {
    test('resolves local, production, and preview environments by hostname', () => {
        expect(getRuntimeConfig('localhost')).toEqual({
            environment: 'local',
            ssoOrigin: 'http://localhost:5173',
            syncApiUrl: 'http://localhost:8789',
        });
        expect(getRuntimeConfig('127.0.0.1')).toEqual({
            environment: 'local',
            ssoOrigin: 'http://localhost:5173',
            syncApiUrl: 'http://localhost:8789',
        });
        expect(getRuntimeConfig('ezegatica.com')).toEqual({
            environment: 'production',
            ssoOrigin: 'https://sso.eze.net.ar',
            syncApiUrl: 'https://saul.eze.net.ar',
        });
        expect(getRuntimeConfig('www.ezegatica.com')).toEqual({
            environment: 'production',
            ssoOrigin: 'https://sso.eze.net.ar',
            syncApiUrl: 'https://saul.eze.net.ar',
        });
        expect(getRuntimeConfig('web.preview.ezegatica.com')).toEqual({
            environment: 'preview',
            ssoOrigin: 'https://sso.eze.net.ar',
            syncApiUrl: 'https://saul.eze.net.ar',
        });
        expect(getRuntimeConfig('')).toEqual({
            environment: 'preview',
            ssoOrigin: 'https://sso.eze.net.ar',
            syncApiUrl: 'https://saul.eze.net.ar',
        });
    });
});

describe('sync.js', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = '';
        document.head.innerHTML = '';
        _resetSyncStateForTests();
        jest.useRealTimers();
    });

    test('computeLegacyId produces deterministic fingerprints', () => {
        const a = computeLegacyId({
            patente: 'd001bga',
            lat: -34.6037221,
            lon: -58.3815921,
            date: '2026-01-01T10:00:00.000Z',
        });
        const b = computeLegacyId({
            patente: 'D001BGA',
            lat: -34.6037224,
            lon: -58.3815924,
            date: '2026-01-01T10:00:00.000Z',
        });
        expect(a).toBe(b);
        expect(a).toBe('legacy:D001BGA|2026-01-01T10:00:00.000Z|-34.603722|-58.381592');
    });

    test('resolveCountryFromPatente extracts country for valid diplomatic plates', () => {
        expect(resolveCountryFromPatente('D001BGA')).toBe('REINO DE ESPAÑA');
        expect(resolveCountryFromPatente('AA')).toBeNull();
        expect(resolveCountryFromPatente('D001ZZA')).toBeNull();
    });

    test('normalizePatenteItem preserves fields and adds id, updatedAt, country', () => {
        const legacy = normalizePatenteItem({
            patente: 'd001bga',
            lat: -34.6,
            lon: -58.3,
            date: '2026-01-01T10:00:00.000Z',
        });
        expect(legacy.id).toMatch(/^legacy:D001BGA\|/);
        expect(legacy.country).toBe('REINO DE ESPAÑA');
        expect(legacy.updatedAt).toBe('2026-01-01T10:00:00.000Z');

        const fresh = normalizePatenteItem(
            { patente: 'D001BGA', lat: -34.6, lon: -58.3 },
            { isNew: true, nowIso: '2026-12-13T10:00:00.000Z' }
        );
        expect(fresh.id).toBeTruthy();
        expect(fresh.date).toBe('2026-12-13T10:00:00.000Z');
    });

    test('readLocalPatentes and readTombstones handle corrupt JSON safely', () => {
        localStorage.setItem(PATENTES_STORAGE_KEY, '{bad-json');
        localStorage.setItem(TOMBSTONES_STORAGE_KEY, '{bad-json');
        expect(readLocalPatentes()).toEqual([]);
        expect(readTombstones()).toEqual([]);

        localStorage.setItem(PATENTES_STORAGE_KEY, JSON.stringify({ notAnArray: true }));
        expect(readLocalPatentes()).toEqual([]);
    });

    test('createPreSyncBackupIfNeeded creates immutable backup once', () => {
        expect(createPreSyncBackupIfNeeded([])).toBe(false);
        const items = [{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T00:00:00.000Z' }];
        expect(createPreSyncBackupIfNeeded(items)).toBe(true);
        expect(createPreSyncBackupIfNeeded(items)).toBe(false);
        const backup = JSON.parse(localStorage.getItem(BACKUP_STORAGE_KEY));
        expect(backup.items).toEqual(items);
    });

    test('recordTombstones only records when sync is active', () => {
        const items = [{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T00:00:00.000Z' }];
        recordTombstones(items);
        expect(readTombstones()).toEqual([]);

        recordTombstones(items, { force: true });
        expect(readTombstones()).toHaveLength(1);
        expect(localStorage.getItem(SYNC_DIRTY_KEY)).toBe('true');
    });

    test('syncNow handles missing widget, unauthenticated, and offline states without touching patentes', async () => {
        const initial = [{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T00:00:00.000Z' }];
        localStorage.setItem(PATENTES_STORAGE_KEY, JSON.stringify(initial));

        expect(await syncNow({ widget: null })).toEqual({ synced: false, reason: 'no_widget' });
        expect(await syncNow({ widget: { getAccessToken: async () => null }, fetchFn: null })).toEqual({
            synced: false,
            reason: 'no_fetch',
        });

        const setStatus = jest.fn();
        const unauthRes = await syncNow({
            widget: { getAccessToken: async () => null, setStatus },
            fetchFn: jest.fn(),
        });
        expect(unauthRes).toEqual({ synced: false, reason: 'unauthenticated' });
        expect(setStatus).toHaveBeenCalledWith('idle', '');

        // Offline check
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
        const offlineRes = await syncNow({
            widget: { getAccessToken: async () => 'jwt-token', setStatus },
            fetchFn: jest.fn(),
        });
        expect(offlineRes).toEqual({ synced: false, reason: 'offline' });
        expect(setStatus).toHaveBeenCalledWith('offline', 'Sin conexión');
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });

        expect(JSON.parse(localStorage.getItem(PATENTES_STORAGE_KEY))).toEqual(initial);
    });

    test('syncNow aborts overwriting localStorage if first-sync response shrinks local data (guardrail)', async () => {
        const initial = [
            { patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T00:00:00.000Z' },
            { patente: 'D002BGA', lat: -34.6, lon: -58.3, date: '2026-01-02T00:00:00.000Z' },
        ];
        localStorage.setItem(PATENTES_STORAGE_KEY, JSON.stringify(initial));

        const setStatus = jest.fn();
        const fetchFn = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ ok: true, version: 1, items: [initial[0]] }),
        });

        const res = await syncNow({
            widget: { getAccessToken: async () => 'jwt', setStatus },
            fetchFn,
        });

        expect(res).toEqual({ synced: false, reason: 'safety_abort' });
        expect(JSON.parse(localStorage.getItem(PATENTES_STORAGE_KEY))).toEqual(initial);
        expect(localStorage.getItem(SYNC_DIRTY_KEY)).toBe('true');
        expect(setStatus).toHaveBeenCalledWith('error', 'Sync abortado');
    });

    test('syncNow handles server error and network error safely', async () => {
        const setStatus = jest.fn();
        const errFetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: async () => ({ ok: false }),
        });
        const serverErr = await syncNow({
            widget: { getAccessToken: async () => 'jwt', setStatus },
            fetchFn: errFetch,
        });
        expect(serverErr).toEqual({ synced: false, reason: 'server_error', status: 500 });

        const netFetch = jest.fn().mockRejectedValue(new Error('Network down'));
        const netErr = await syncNow({
            widget: { getAccessToken: async () => 'jwt', setStatus },
            fetchFn: netFetch,
        });
        expect(netErr.synced).toBe(false);
        expect(netErr.reason).toBe('network_error');
    });

    test('syncNow persists merged items and clears sent tombstones on 200 OK', async () => {
        localStorage.setItem(SYNC_VERSION_KEY, '2');
        localStorage.setItem(
            TOMBSTONES_STORAGE_KEY,
            JSON.stringify([{ id: 'del-1', deletedAt: '2026-12-13T10:00:00.000Z' }])
        );
        const cloudItems = [
            {
                id: 'keep-1',
                patente: 'D001BGA',
                country: 'REINO DE ESPAÑA',
                lat: -34.6,
                lon: -58.3,
                date: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
            },
        ];
        const onUpdated = jest.fn();
        const setStatus = jest.fn();
        const fetchFn = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ ok: true, version: 3, items: cloudItems }),
        });

        const res = await syncNow({
            widget: { getAccessToken: async () => 'jwt', setStatus },
            onUpdated,
            fetchFn,
        });

        expect(res).toEqual({
            synced: true,
            version: 3,
            count: 1,
            achievements: {},
            newlyUnlocked: [],
            autoJoinedGroups: [],
        });
        expect(JSON.parse(localStorage.getItem(PATENTES_STORAGE_KEY))).toEqual(cloudItems);
        expect(localStorage.getItem(SYNC_VERSION_KEY)).toBe('3');
        expect(localStorage.getItem(TOMBSTONES_STORAGE_KEY)).toBeNull();
        expect(onUpdated).toHaveBeenCalledTimes(1);
        expect(setStatus).toHaveBeenCalledWith('synced', 'Sincronizado');
    });

    test('initSync mounts widget, wires events, scheduleSync, and preserves patentes on logout', async () => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div id="gati-sso-mount"></div>';
        const patentes = [{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T00:00:00.000Z' }];
        localStorage.setItem(PATENTES_STORAGE_KEY, JSON.stringify(patentes));
        localStorage.setItem(SYNC_VERSION_KEY, '1');

        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ ok: true, version: 2, items: patentes }),
        });

        // Before login/sync, cloud sync is not active
        expect(isCloudSyncActive()).toBe(false);

        const widget = initSync({ onUpdated: jest.fn() });
        expect(widget).not.toBeNull();
        expect(document.querySelector('script[type="module"]')).not.toBeNull();

        widget.getAccessToken = jest.fn().mockResolvedValue('jwt-123');
        widget.getUser = jest.fn().mockReturnValue({ id: 'u1', email: 'a@b.com' });
        widget.setStatus = jest.fn();
        widget.setMenuActions = jest.fn();

        expect(isCloudSyncActive()).toBe(true);

        widget.dispatchEvent(new CustomEvent('gati-auth:ready', { detail: { authenticated: true } }));
        await Promise.resolve();
        await Promise.resolve();

        expect(widget.setMenuActions).toHaveBeenCalled();

        // scheduleSync debounces and triggers sync
        scheduleSync(100);
        jest.advanceTimersByTime(100);
        await Promise.resolve();

        // Online event retries dirty sync
        markSyncDirty();
        window.dispatchEvent(new Event('online'));
        await Promise.resolve();

        // Logout clears sync metadata, updates UI, and NEVER deletes localStorage['patentes']
        widget.getUser.mockReturnValue(null);
        widget.dispatchEvent(new CustomEvent('gati-auth:logout'));
        expect(isCloudSyncActive()).toBe(false);
        expect(localStorage.getItem(SYNC_VERSION_KEY)).toBeNull();
        expect(JSON.parse(localStorage.getItem(PATENTES_STORAGE_KEY))).toEqual(patentes);
    });
});
