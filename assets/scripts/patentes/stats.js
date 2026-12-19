/**
 * Pure statistics, geo distance, repeat-sighting, and achievements engine
 * for Patentes Diplomáticas. Zero DOM dependencies.
 */
import { categories } from './data/categories.js';
import { getBrandOriginIso2 } from './data/cars.js';
import { countryFlags, extractCountryCodeFromPatente, getFlagForCode } from './data/flags.js';

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const HOUR_BUCKETS = [
    { key: 'madrugada', label: 'Madrugada (0–6h)', match: (h) => h >= 0 && h < 6 },
    { key: 'manana', label: 'Mañana (6–12h)', match: (h) => h >= 6 && h < 12 },
    { key: 'tarde', label: 'Tarde (12–18h)', match: (h) => h >= 12 && h < 18 },
    { key: 'noche', label: 'Noche (18–24h)', match: (h) => h >= 18 && h < 24 },
];
const ALL_CONTINENTS = ['América', 'Europa', 'Asia', 'África', 'Oceanía'];
const ALL_CATEGORIES = ['D', 'C', 'I', 'A', 'M'];
export const MERCOSUR_CODES = ['AM', 'CM', 'DD', 'AL'];
export const ARGENTINE_MADE_MODELS = new Set([
    'cruze',
    'cronos',
    'hilux',
    'sw4',
    'amarok',
    'taos',
    'ranger',
    '208',
    'partner',
    'berlingo',
    'kangoo',
    'sandero',
    'sandero stepway',
    'logan',
    'alaskan',
    'frontier',
    'tracker',
    'hiace',
    'sprinter',
    'vito',
    'tito',
    'tita',
    'siena',
    'grand siena',
    'palio',
    'focus',
    'suran',
    'fluence',
]);

function getArgentinaDateParts(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return null;
    // Argentina is UTC-3 year-round (no DST)
    const ar = new Date(ms - 3 * 3600 * 1000);
    const y = ar.getUTCFullYear();
    const m = String(ar.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ar.getUTCDate()).padStart(2, '0');
    return { dateKey: `${y}-${m}-${d}`, hour: ar.getUTCHours() };
}

/**
 * Check whether a diplomatic 2-letter code represents an international organization/foundation.
 * @param {string} code
 * @returns {boolean}
 */
export function isOrgCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    return clean === 'DH' || clean.startsWith('R') || clean.startsWith('S') || clean.startsWith('X');
}

/**
 * Compute Haversine distance in kilometers between two coordinates.
 * @returns {number | null}
 */
export function haversineDistanceKm(lat1, lon1, lat2, lon2) {
    const a1 = Number(lat1);
    const o1 = Number(lon1);
    const a2 = Number(lat2);
    const o2 = Number(lon2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) return null;

    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(a2 - a1);
    const dLon = toRad(o2 - o1);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h = sinLat * sinLat + Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * sinLon * sinLon;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Find repeat-sighting metadata for a newly captured plate against existing captures.
 * @param {Array} existingPatentes
 * @param {Object} newItem
 * @returns {{ previousCount: number, daysSinceLast: number | null, distanceKm: number | null } | null}
 */
export function findRepeatSightingInfo(existingPatentes, newItem) {
    if (!Array.isArray(existingPatentes) || !newItem?.patente) return null;
    const targetPlate = String(newItem.patente).trim().toUpperCase();
    const priors = existingPatentes
        .filter((item) => {
            if (!item || String(item.patente || '').trim().toUpperCase() !== targetPlate) return false;
            if (newItem.id && item.id && item.id === newItem.id) return false;
            return true;
        })
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));

    if (priors.length === 0) return null;

    const latest = priors[0];
    const lastMs = Date.parse(latest.date);
    const newMs = Date.parse(newItem.date || new Date().toISOString());
    const daysSinceLast = Number.isFinite(lastMs) && Number.isFinite(newMs)
        ? Math.max(0, Math.floor((newMs - lastMs) / 86400000))
        : null;

    const rawDist = haversineDistanceKm(latest.lat, latest.lon, newItem.lat, newItem.lon);
    const distanceKm = rawDist !== null ? Math.round(rawDist * 10) / 10 : null;

    return {
        previousCount: priors.length,
        daysSinceLast,
        distanceKm,
    };
}

/**
 * Compute comprehensive stats for all captured license plates.
 * @param {Array} patentes
 */
export function computeStats(patentes) {
    const items = Array.isArray(patentes) ? patentes : [];
    const allCodes = Object.keys(countryFlags);
    const totalCountriesAvailable = allCodes.filter((c) => !isOrgCode(c)).length;
    const totalOrgsAvailable = allCodes.filter((c) => isOrgCode(c)).length;

    const plateGroups = new Map();
    const countryCounts = {};
    const categoryCounts = {};
    const makeCounts = {};
    const modelCounts = {};
    const patriotMatches = [];
    const patriotSeen = new Set();
    const continentsSet = new Set();
    const validPoints = [];
    const weekdayCounts = WEEKDAYS.map((label) => ({ label, count: 0 }));
    const hourCounts = HOUR_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0 }));

    let chiefCount = 0;

    items.forEach((item) => {
        const plate = String(item?.patente || '').trim().toUpperCase();
        if (!plate) return;

        if (!plateGroups.has(plate)) plateGroups.set(plate, []);
        plateGroups.get(plate).push(item);

        if (/^[A-Z]\d{3}[A-Z]{2}A$/.test(plate)) {
            chiefCount++;
        }

        const code = extractCountryCodeFromPatente(plate);
        if (code && countryFlags[code]) {
            countryCounts[code] = (countryCounts[code] || 0) + 1;
            const flag = countryFlags[code];
            if (flag.continent) {
                continentsSet.add(flag.continent);
            }
        }

        if (plate.length === 7) {
            const cat = plate.charAt(0);
            if (categories[cat]) {
                categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
            }
        }

        const carMake = typeof item?.carMake === 'string' ? item.carMake.trim() : '';
        const carModel = typeof item?.carModel === 'string' ? item.carModel.trim() : '';

        if (carMake) {
            makeCounts[carMake] = (makeCounts[carMake] || 0) + 1;
            if (carModel) {
                const label = `${carMake} ${carModel}`;
                modelCounts[label] = (modelCounts[label] || 0) + 1;
            }

            if (code && countryFlags[code]) {
                const flag = countryFlags[code];
                const brandIso2 = getBrandOriginIso2(carMake);
                if (flag.iso2 && brandIso2 && flag.iso2 === brandIso2) {
                    const key = `${plate}|${carMake}|${carModel}`;
                    if (!patriotSeen.has(key)) {
                        patriotSeen.add(key);
                        patriotMatches.push({
                            patente: plate,
                            countryName: flag.shortName,
                            emoji: flag.emoji,
                            carMake,
                            carModel,
                        });
                    }
                }
            }
        }

        if (item?.date) {
            const d = new Date(item.date);
            if (Number.isFinite(d.getTime())) {
                weekdayCounts[d.getDay()].count++;
                const hour = d.getHours();
                const bucketIdx = HOUR_BUCKETS.findIndex((b) => b.match(hour));
                if (bucketIdx >= 0) hourCounts[bucketIdx].count++;
            }
        }

        const lat = Number(item?.lat);
        const lon = Number(item?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
            validPoints.push({ lat, lon });
        }
    });

    const capturedCodes = Object.keys(countryCounts);
    const uniqueCountries = capturedCodes.filter((c) => !isOrgCode(c)).length;
    const uniqueOrgs = capturedCodes.filter((c) => isOrgCode(c)).length;

    const topCountries = capturedCodes
        .map((code) => {
            const flag = getFlagForCode(code);
            return {
                code,
                shortName: flag.shortName,
                emoji: flag.emoji,
                count: countryCounts[code],
            };
        })
        .sort((a, b) => b.count - a.count || a.shortName.localeCompare(b.shortName, 'es'))
        .slice(0, 8);

    const categoryBreakdown = Object.keys(categoryCounts)
        .map((code) => ({
            code,
            name: categories[code] || code,
            count: categoryCounts[code],
        }))
        .sort((a, b) => b.count - a.count);

    const topMakes = Object.entries(makeCounts)
        .map(([make, count]) => ({ make, count }))
        .sort((a, b) => b.count - a.count || a.make.localeCompare(b.make, 'es'))
        .slice(0, 6);

    const topModels = Object.entries(modelCounts)
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'es'))
        .slice(0, 6);

    let maxDistanceKm = 0;
    for (let i = 0; i < validPoints.length; i++) {
        for (let j = i + 1; j < validPoints.length; j++) {
            const d = haversineDistanceKm(
                validPoints[i].lat,
                validPoints[i].lon,
                validPoints[j].lat,
                validPoints[j].lon
            );
            if (d !== null && d > maxDistanceKm) {
                maxDistanceKm = d;
            }
        }
    }
    maxDistanceKm = Math.round(maxDistanceKm * 10) / 10;

    const repeatedPlates = Array.from(plateGroups.entries())
        .filter(([, group]) => group.length >= 2)
        .map(([patente, group]) => {
            const sorted = [...group].sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));
            let totalDistanceKm = 0;
            for (let i = 1; i < sorted.length; i++) {
                const d = haversineDistanceKm(sorted[i - 1].lat, sorted[i - 1].lon, sorted[i].lat, sorted[i].lon);
                if (d !== null) totalDistanceKm += d;
            }
            return {
                patente,
                count: group.length,
                totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
            };
        })
        .sort((a, b) => b.count - a.count || a.patente.localeCompare(b.patente));

    const peakWeekdayEntry = [...weekdayCounts].sort((a, b) => b.count - a.count)[0];
    const peakWeekday = peakWeekdayEntry && peakWeekdayEntry.count > 0 ? peakWeekdayEntry : null;

    const peakHourEntry = [...hourCounts].sort((a, b) => b.count - a.count)[0];
    const peakHourBucket = peakHourEntry && peakHourEntry.count > 0 ? peakHourEntry : null;

    return {
        totalCaptures: items.length,
        uniquePlates: plateGroups.size,
        uniqueCountries,
        totalCountriesAvailable,
        uniqueOrgs,
        totalOrgsAvailable,
        chiefCount,
        countryCounts,
        topCountries,
        categoryBreakdown,
        topMakes,
        topModels,
        patriotMatches,
        byWeekday: weekdayCounts,
        peakWeekday,
        byHourBucket: hourCounts,
        peakHourBucket,
        maxDistanceKm,
        repeatedPlates,
        continentsCovered: Array.from(continentsSet),
    };
}

/**
 * Compute unlock state and progress text for all 15 diplomatic achievements.
 * @param {Array} patentes
 * @param {ReturnType<typeof computeStats>} [precomputedStats]
 */
export function computeAchievements(patentes, precomputedStats) {
    const items = Array.isArray(patentes) ? patentes : [];
    const stats = precomputedStats || computeStats(items);

    const hasReliquia = Boolean(stats.countryCounts.AA || stats.countryCounts.CC);
    const hasMultilateral = items.some((item) => {
        const plate = String(item?.patente || '').trim().toUpperCase();
        const code = extractCountryCodeFromPatente(plate);
        return plate.startsWith('I') || (code ? isOrgCode(code) : false);
    });

    const mercosurCaptured = MERCOSUR_CODES.filter((c) => stats.countryCounts[c] > 0).length;
    const euroCaptured = Object.keys(stats.countryCounts).filter(
        (c) => !isOrgCode(c) && countryFlags[c]?.continent === 'Europa'
    ).length;

    const seenCategories = new Set();
    const dayCounts = new Map();
    let hasBuho = false;
    let maxSameDay = 0;
    let hasIndustriaNacional = false;

    for (const item of items) {
        const plate = String(item?.patente || '').trim().toUpperCase();
        if (plate.length === 7 && ALL_CATEGORIES.includes(plate.charAt(0))) {
            seenCategories.add(plate.charAt(0));
        }
        const modelClean = typeof item?.carModel === 'string' ? item.carModel.trim().toLowerCase() : '';
        if (modelClean && ARGENTINE_MADE_MODELS.has(modelClean)) {
            hasIndustriaNacional = true;
        }
        const arParts = getArgentinaDateParts(item?.date);
        if (arParts) {
            if (arParts.hour >= 0 && arParts.hour < 6) hasBuho = true;
            const c = (dayCounts.get(arParts.dateKey) || 0) + 1;
            dayCounts.set(arParts.dateKey, c);
            if (c > maxSameDay) maxSameDay = c;
        }
    }

    return [
        {
            id: 'embajador',
            icon: '🎩',
            title: 'El Embajador',
            description: 'Patente terminada en A (Jefe de Misión)',
            unlocked: stats.chiefCount > 0,
            progressText: stats.chiefCount > 0 ? `${stats.chiefCount}` : '0 / 1',
        },
        {
            id: 'reliquia',
            icon: '🇻🇦',
            title: 'Reliquia',
            description: 'Santa Sede (AA) u Orden de Malta (CC)',
            unlocked: hasReliquia,
            progressText: hasReliquia ? 'Listo' : '0 / 1',
        },
        {
            id: 'mercosur',
            icon: '🧉',
            title: 'Mercosur',
            description: 'Brasil, Paraguay, Uruguay y Bolivia',
            unlocked: mercosurCaptured >= MERCOSUR_CODES.length,
            progressText: `${mercosurCaptured} / ${MERCOSUR_CODES.length}`,
        },
        {
            id: 'eurotrip',
            icon: '🇪🇺',
            title: 'Eurotrip',
            description: '10 países distintos de Europa',
            unlocked: euroCaptured >= 10,
            progressText: `${Math.min(euroCaptured, 10)} / 10`,
        },
        {
            id: 'vuelta',
            icon: '🌍',
            title: 'Vuelta al Mundo',
            description: 'Un país de los 5 continentes',
            unlocked: stats.continentsCovered.length >= ALL_CONTINENTS.length,
            progressText: `${stats.continentsCovered.length} / ${ALL_CONTINENTS.length}`,
        },
        {
            id: 'fullhouse',
            icon: '🃏',
            title: 'Full House',
            description: 'Las 5 categorías (D, C, I, A, M)',
            unlocked: seenCategories.size >= ALL_CATEGORIES.length,
            progressText: `${seenCategories.size} / ${ALL_CATEGORIES.length}`,
        },
        {
            id: 'dejavu',
            icon: '🔁',
            title: 'Déjà Vu',
            description: 'La misma patente 2 o más veces',
            unlocked: stats.repeatedPlates.length > 0,
            progressText: stats.repeatedPlates.length > 0 ? `${stats.repeatedPlates.length}` : '0 / 1',
        },
        {
            id: 'multilateral',
            icon: '🏛️',
            title: 'Multilateral',
            description: 'Un organismo internacional',
            unlocked: hasMultilateral,
            progressText: hasMultilateral ? `${stats.uniqueOrgs}` : '0 / 1',
        },
        {
            id: 'buho',
            icon: '🦉',
            title: 'Búho Diplomático',
            description: 'Captura entre 00:00 y 05:59',
            unlocked: hasBuho,
            progressText: hasBuho ? 'Listo' : '0 / 1',
        },
        {
            id: 'cumbre_express',
            icon: '⚡',
            title: 'Cumbre Express',
            description: '3 o más capturas el mismo día',
            unlocked: maxSameDay >= 3,
            progressText: `${Math.min(maxSameDay, 3)} / 3`,
        },
        {
            id: 'patriota',
            icon: '🚗',
            title: 'Patriota',
            description: 'Auto de la marca de su propio país',
            unlocked: stats.patriotMatches.length > 0,
            progressText: stats.patriotMatches.length > 0 ? `${stats.patriotMatches.length}` : '0 / 1',
        },
        {
            id: 'industria_nacional',
            icon: '🇦🇷',
            title: 'Industria Nacional',
            description: 'Auto fabricado en Argentina',
            unlocked: hasIndustriaNacional,
            progressText: hasIndustriaNacional ? 'Listo' : '0 / 1',
        },
        {
            id: 'hito_turista',
            icon: '🥉',
            title: 'Turista',
            description: '10 países distintos',
            unlocked: stats.uniqueCountries >= 10,
            progressText: `${Math.min(stats.uniqueCountries, 10)} / 10`,
        },
        {
            id: 'hito_consul',
            icon: '🥈',
            title: 'Cónsul',
            description: '25 países distintos',
            unlocked: stats.uniqueCountries >= 25,
            progressText: `${Math.min(stats.uniqueCountries, 25)} / 25`,
        },
        {
            id: 'hito_canciller',
            icon: '🥇',
            title: 'Canciller',
            description: '50 países distintos',
            unlocked: stats.uniqueCountries >= 50,
            progressText: `${Math.min(stats.uniqueCountries, 50)} / 50`,
        },
    ];
}
