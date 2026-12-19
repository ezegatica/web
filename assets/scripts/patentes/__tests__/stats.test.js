import { countryFlags } from '../data/flags.js';
import { getBrandOriginIso2 } from '../data/cars.js';
import {
    computeAchievements,
    computeStats,
    findRepeatSightingInfo,
    haversineDistanceKm,
    isOrgCode,
} from '../stats.js';
import { renderAlbum } from '../album.js';
import { renderStatsView } from '../stats-view.js';
import { buildWrappedShareCard } from '../share.js';
import { buildInviteShareText, getAchievementLabel } from '../groups.js';

const SAMPLE_PATENTES = [
    // Alemania driving Mercedes-Benz (Patriota + Jefe de Misión A + Europa)
    { id: '1', patente: 'D001ACA', lat: -34.5800, lon: -58.4200, date: '2026-06-01T14:30:00.000Z', carMake: 'Mercedes-Benz', carModel: 'Clase E' },
    // Alemania same plate repeated 10 days later (Déjà Vu)
    { id: '2', patente: 'D001ACA', lat: -34.6000, lon: -58.3800, date: '2026-06-11T15:00:00.000Z', carMake: 'Mercedes-Benz', carModel: 'Clase E' },
    // Santa Sede (Reliquia + Europa)
    { id: '3', patente: 'D002AAX', lat: -34.5850, lon: -58.4050, date: '2026-06-02T10:00:00.000Z', carMake: 'Toyota', carModel: 'Corolla' },
    // USA (América)
    { id: '4', patente: 'D003BHX', lat: -34.5780, lon: -58.4150, date: '2026-06-03T16:00:00.000Z', carMake: 'Chevrolet', carModel: 'Cruze' },
    // Japón (Asia)
    { id: '5', patente: 'C010BWX', lat: -34.5900, lon: -58.4000, date: '2026-06-04T19:30:00.000Z', carMake: 'Toyota', carModel: 'RAV4' },
    // Egipto (África)
    { id: '6', patente: 'D004BBX', lat: -34.5820, lon: -58.4100, date: '2026-06-05T11:00:00.000Z' },
    // Australia (Oceanía)
    { id: '7', patente: 'D005AHX', lat: -34.5810, lon: -58.4120, date: '2026-06-06T12:00:00.000Z' },
    // ONU (Multilateral)
    { id: '8', patente: 'I001RWX', lat: -34.5950, lon: -58.3950, date: '2026-06-07T09:00:00.000Z' },
];

describe('metadata enrichments', () => {
    test('every country code has continent field and cars map to ISO-2 origins', () => {
        const countries = Object.keys(countryFlags).filter((c) => !isOrgCode(c));
        countries.forEach((code) => {
            expect(countryFlags[code].continent).toBeTruthy();
        });
        expect(getBrandOriginIso2('Mercedes-Benz')).toBe('de');
        expect(getBrandOriginIso2('toyota')).toBe('jp');
        expect(getBrandOriginIso2('UnknownBrand')).toBeNull();
    });
});

describe('stats.js pure helpers', () => {
    test('haversineDistanceKm computes accurate distance and rejects invalid coords', () => {
        const dist = haversineDistanceKm(-34.6037, -58.3816, -34.5875, -58.4153);
        expect(dist).toBeGreaterThan(3);
        expect(dist).toBeLessThan(4.5);
        expect(haversineDistanceKm(NaN, 0, 1, 1)).toBeNull();
    });

    test('findRepeatSightingInfo detects repeated plates with elapsed days and distance', () => {
        const existing = [
            { id: 'a', patente: 'D001ACA', lat: -34.58, lon: -58.42, date: '2026-06-01T10:00:00.000Z' },
        ];
        const info = findRepeatSightingInfo(existing, {
            id: 'b',
            patente: 'd001aca',
            lat: -34.60,
            lon: -58.38,
            date: '2026-06-11T10:00:00.000Z',
        });
        expect(info).not.toBeNull();
        expect(info.previousCount).toBe(1);
        expect(info.daysSinceLast).toBe(10);
        expect(info.distanceKm).toBeGreaterThan(3);

        expect(findRepeatSightingInfo(existing, { id: 'c', patente: 'D999BGA', lat: 0, lon: 0 })).toBeNull();
    });

    test('computeStats and computeAchievements unlock all 6 badges cleanly', () => {
        const stats = computeStats(SAMPLE_PATENTES);
        expect(stats.totalCaptures).toBe(8);
        expect(stats.uniquePlates).toBe(7);
        expect(stats.uniqueCountries).toBe(6);
        expect(stats.uniqueOrgs).toBe(1);
        expect(stats.chiefCount).toBe(2);
        expect(stats.continentsCovered).toHaveLength(5);
        expect(stats.repeatedPlates).toHaveLength(1);
        expect(stats.repeatedPlates[0].patente).toBe('D001ACA');
        expect(stats.patriotMatches.length).toBeGreaterThanOrEqual(3); // DE/Mercedes, US/Chevrolet, JP/Toyota
        expect(stats.topMakes[0].make).toBe('Mercedes-Benz');
        expect(stats.maxDistanceKm).toBeGreaterThan(3);

        const achievements = computeAchievements(SAMPLE_PATENTES, stats);
        expect(achievements).toHaveLength(15);
        const byId = Object.fromEntries(achievements.map((a) => [a.id, a.unlocked]));
        expect(byId.embajador).toBe(true);
        expect(byId.reliquia).toBe(true);
        expect(byId.vuelta).toBe(true);
        expect(byId.dejavu).toBe(true);
        expect(byId.multilateral).toBe(true);
        expect(byId.patriota).toBe(true);
        expect(byId.industria_nacional).toBe(true);
        expect(byId.mercosur).toBe(false);

        const emptyAchievements = computeAchievements([]);
        expect(emptyAchievements).toHaveLength(15);
        emptyAchievements.forEach((a) => {
            expect(a.unlocked).toBe(false);
        });
    });

    test('computeAchievements unlocks mercosur, eurotrip, fullhouse, buho, cumbre_express, industria_nacional, and milestones', () => {
        const euroCodes = ['AC', 'AI', 'AK', 'AN', 'AP', 'AW', 'AY', 'BE', 'BF', 'BG'];
        const items = [
            ...euroCodes.map((c, idx) => ({
                id: `e-${idx}`,
                patente: `${['D', 'C', 'I', 'A', 'M'][idx % 5]}00${idx}${c}X`,
                date: idx < 3 ? `2026-07-01T0${4 + idx}:00:00.000Z` : `2026-07-0${idx}T15:00:00.000Z`,
                ...(idx === 0 ? { carMake: 'Chevrolet', carModel: 'Cruze' } : {}),
            })),
            { id: 'm1', patente: 'D011AMX', date: '2026-08-01T15:00:00.000Z' },
            { id: 'm2', patente: 'D012CMX', date: '2026-08-02T15:00:00.000Z' },
            { id: 'm3', patente: 'D013DDX', date: '2026-08-03T15:00:00.000Z' },
            { id: 'm4', patente: 'D014ALX', date: '2026-08-04T15:00:00.000Z' },
        ];
        const byId = Object.fromEntries(computeAchievements(items).map((a) => [a.id, a.unlocked]));
        expect(byId.mercosur).toBe(true);
        expect(byId.eurotrip).toBe(true);
        expect(byId.fullhouse).toBe(true);
        expect(byId.buho).toBe(true);
        expect(byId.cumbre_express).toBe(true);
        expect(byId.industria_nacional).toBe(true);
        expect(byId.hito_turista).toBe(true);
        expect(byId.hito_consul).toBe(false);
        expect(byId.hito_canciller).toBe(false);
    });
});

describe('album.js, stats-view.js, and wrapped share card', () => {
    test('renderAlbum renders progress bars, achievements, flag grid, and supports country click', () => {
        const container = document.createElement('div');
        const onSelectCountry = jest.fn();
        renderAlbum(container, SAMPLE_PATENTES, { onSelectCountry });

        expect(container.textContent).toContain('Progreso del Álbum');
        expect(container.textContent).toContain('Logros (7 / 15)');
        const acTile = container.querySelector('[data-album-code="AC"]');
        expect(acTile).not.toBeNull();
        acTile.click();
        expect(onSelectCountry).toHaveBeenCalledWith('AC');

        // Toggle to Organismos
        container.querySelector('[data-album-filter="orgs"]').click();
        expect(container.querySelector('[data-album-code="RW"]')).not.toBeNull();
    });

    test('renderStatsView renders empty state and populated KPIs + share callback', () => {
        const container = document.createElement('div');
        renderStatsView(container, []);
        expect(container.textContent).toContain('Todavía no hay estadísticas');

        const onShareWrapped = jest.fn();
        renderStatsView(container, SAMPLE_PATENTES, { onShareWrapped });
        expect(container.textContent).toContain('Patriotismo automotriz');
        expect(container.textContent).toContain('Mercedes-Benz');
        container.querySelector('#share-wrapped-btn').click();
        expect(onShareWrapped).toHaveBeenCalledTimes(1);
    });

    test('buildWrappedShareCard builds unclipped summary card', () => {
        const stats = computeStats(SAMPLE_PATENTES);
        const achievements = computeAchievements(SAMPLE_PATENTES, stats);
        const card = buildWrappedShareCard(stats, achievements, { isDark: true });
        expect(card.style.position).toBe('absolute');
        expect(card.style.overflow).toBe('visible');
        expect(card.textContent).toContain('Resumen Diplomático');
        expect(card.textContent).toContain('7 / 15');
        expect(card.textContent).toContain('Mercedes-Benz');
    });

    test('renderAlbum displays server unlock timestamp when provided', () => {
        const container = document.createElement('div');
        renderAlbum(container, SAMPLE_PATENTES, {
            serverAchievements: { embajador: '2026-06-01T14:30:00.000Z' },
        });
        expect(container.textContent).toContain('Desbloqueado:');
    });

    test('buildInviteShareText builds direct join link with optional email mention', () => {
        const msg = buildInviteShareText({
            groupName: 'Palermo',
            inviteCode: 'palermo-a3f9k2',
            email: 'amigo@test.com',
            origin: 'https://ezegatica.com',
        });
        expect(msg).toContain('amigo@test.com');
        expect(msg).toContain('https://ezegatica.com/patentes?join=palermo-a3f9k2');
        expect(msg).toContain('palermo-a3f9k2');
        expect(getAchievementLabel('embajador')).toContain('El Embajador');
    });
});
