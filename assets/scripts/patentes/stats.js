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
 * Compute unlock state and progress text for all 6 diplomatic achievements.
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

    return [
        {
            id: 'embajador',
            icon: '🎩',
            title: 'El Embajador',
            description: 'Capturá una patente terminada en A (Jefe de Misión)',
            unlocked: stats.chiefCount > 0,
            progressText: stats.chiefCount > 0 ? `${stats.chiefCount} capturada(s)` : '0 / 1',
        },
        {
            id: 'reliquia',
            icon: '🇻🇦',
            title: 'Reliquia',
            description: 'Cazá Santa Sede (AA) u Orden de Malta (CC)',
            unlocked: hasReliquia,
            progressText: hasReliquia ? '¡Conseguida!' : '0 / 1',
        },
        {
            id: 'vuelta',
            icon: '🌍',
            title: 'Vuelta al Mundo',
            description: 'Al menos un país de los 5 continentes',
            unlocked: stats.continentsCovered.length >= ALL_CONTINENTS.length,
            progressText: `${stats.continentsCovered.length} / ${ALL_CONTINENTS.length} continentes`,
        },
        {
            id: 'dejavu',
            icon: '🔁',
            title: 'Déjà Vu',
            description: 'Cruzá exactamente la misma patente 2 o más veces',
            unlocked: stats.repeatedPlates.length > 0,
            progressText: stats.repeatedPlates.length > 0 ? `${stats.repeatedPlates.length} repetida(s)` : '0 / 1',
        },
        {
            id: 'multilateral',
            icon: '🏛️',
            title: 'Multilateral',
            description: 'Cazá un organismo internacional (ONU, BID, FMI, etc.)',
            unlocked: hasMultilateral,
            progressText: hasMultilateral ? `${stats.uniqueOrgs} org(s)` : '0 / 1',
        },
        {
            id: 'patriota',
            icon: '🚗',
            title: 'Patriota',
            description: 'País manejando un auto de su propia nacionalidad',
            unlocked: stats.patriotMatches.length > 0,
            progressText: stats.patriotMatches.length > 0 ? `${stats.patriotMatches.length} coincidencia(s)` : '0 / 1',
        },
    ];
}
