/**
 * Painted World Map ("Planisferio Diplomático") renderer & sharer using pure Canvas 2D.
 * Decodes local TopoJSON (world-countries-110m.json, zero external deps, works offline).
 * Colors countries distinctly when an Ambassador / Chief of Mission (plate ending in A)
 * was captured vs regular diplomatic/consular/other captures.
 */
import { countryFlags, extractCountryCodeFromPatente } from './data/flags.js';
import { isOrgCode } from './stats.js';
import { showError, showInfoDialog } from './ui.js';

const WORLD_TOPO_URL = './assets/scripts/patentes/data/world-countries-110m.json';
const FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

// ISO-3166-1 alpha-2 (lowercase) -> ISO-3166-1 numeric string matching world-countries-110m.json
export const ISO2_TO_NUMERIC = {
    va: '336', de: '276', ao: '024', sa: '682', dz: '012', am: '051', au: '036', at: '040',
    by: '112', be: '056', bo: '068', br: '076', bg: '100', ca: '124', cz: '203', cl: '152',
    cn: '156', co: '170', cd: '180', kr: '410', cr: '188', hr: '191', cu: '192', dk: '208',
    do: '214', ec: '218', eg: '818', sv: '222', ae: '784', sk: '703', si: '705', es: '724',
    us: '840', ph: '608', fi: '246', fr: '250', gr: '300', gt: '320', ht: '332', hn: '340',
    hu: '348', in: '356', id: '360', ir: '364', ie: '372', il: '376', it: '380', jp: '392',
    kw: '414', lb: '422', ly: '434', my: '458', mt: '470', ma: '504', mx: '484', ni: '558',
    ng: '566', no: '578', nz: '554', nl: '528', pk: '586', pa: '591', py: '600', pe: '604',
    pl: '616', pt: '620', gb: '826', ro: '642', ru: '643', rs: '688', sy: '760', za: '710',
    se: '752', ch: '756', th: '764', tn: '788', tr: '792', ua: '804', uy: '858', ve: '862',
    vn: '704', ps: '275', az: '031', ge: '268', qa: '634', me: '499',
    // Special map-only entries
    ar: '032', // Host country (Argentina)
    lu: '442', // Shared embassy via Belgium
};

const NUMERIC_TO_ISO2 = {
    ...Object.fromEntries(Object.entries(ISO2_TO_NUMERIC).map(([iso2, num]) => [num, iso2])),
    '238': 'ar', // Islas Malvinas (Argentina)
};

// Display names for countries referenced in shared embassies / host overrides
const EXTRA_COUNTRY_NAMES = {
    ar: 'Argentina',
    lu: 'Luxemburgo',
    li: 'Liechtenstein',
};

// Host ISO-2 -> list of ISO-2 countries represented by that embassy in Buenos Aires
export const SHARED_EMBASSIES = {
    be: ['lu'], // Bélgica representa consularmente a Luxemburgo
    ch: ['li'], // Suiza representa a Liechtenstein (tratado bilateral)
};

export const SHARED_HOST_BY_ISO2 = Object.fromEntries(
    Object.entries(SHARED_EMBASSIES).flatMap(([host, guests]) =>
        guests.map((guest) => [guest, host])
    )
);

const ISO2_TO_DIPLOMATIC_CODE = Object.fromEntries(
    Object.entries(countryFlags)
        .filter(([code, flag]) => !isOrgCode(code) && flag.iso2 && flag.iso2 !== 'eu')
        .map(([code, flag]) => [flag.iso2, code])
);

function getCountryLabel(iso2, fallback = 'Territorio') {
    const code = iso2 ? ISO2_TO_DIPLOMATIC_CODE[iso2] : null;
    if (code && countryFlags[code]?.shortName) return countryFlags[code].shortName;
    if (iso2 && EXTRA_COUNTRY_NAMES[iso2]) return EXTRA_COUNTRY_NAMES[iso2];
    return fallback;
}

// Microstates too small to appear as polygons in 110m resolution -> drawn as pin dots if captured
const MICROSTATE_COORDS = {
    va: [12.45, 41.90], // Santa Sede
    mt: [14.51, 35.89], // Orden de Malta
};

let cachedTopo = null;
let cachedFeatures = null;

/**
 * Determine capture tier and counts per ISO-2 country from captured license plates.
 * 'ambassador' if ANY plate for that country ends in 'A' (Jefe de Misión),
 * 'diplomatic' if captured without Chief of Mission plate.
 * Countries sharing an embassy inherit their host's visual tier (`sharedTiers`)
 * without inflating the official count of sovereign diplomatic codes.
 * @param {Array} patentes
 */
export function computeCountryCaptureTiers(patentes) {
    const items = Array.isArray(patentes) ? patentes : [];
    const tiers = {}; // { [iso2]: 'ambassador' | 'diplomatic' }
    const counts = {}; // { [iso2]: number }

    for (const item of items) {
        const plate = String(item?.patente || '').trim().toUpperCase();
        const code = extractCountryCodeFromPatente(plate);
        if (!code || !countryFlags[code] || isOrgCode(code)) continue;
        // Skip EU ('eu') for country polygons — only sovereign/territory codes
        const flag = countryFlags[code];
        if (!flag.iso2 || flag.iso2 === 'eu') continue;

        counts[flag.iso2] = (counts[flag.iso2] || 0) + 1;
        const isAmbassador = /^[A-Z]\d{3}[A-Z]{2}A$/.test(plate);
        if (isAmbassador) {
            tiers[flag.iso2] = 'ambassador';
        } else if (!tiers[flag.iso2]) {
            tiers[flag.iso2] = 'diplomatic';
        }
    }

    // Visual tiers include countries represented via a shared embassy
    const visualTiers = { ...tiers };
    Object.entries(SHARED_EMBASSIES).forEach(([hostIso2, guestIso2List]) => {
        if (tiers[hostIso2]) {
            guestIso2List.forEach((guestIso2) => {
                visualTiers[guestIso2] = tiers[hostIso2];
            });
        }
    });

    let ambassadorCount = 0;
    let diplomaticOnlyCount = 0;
    Object.values(tiers).forEach((t) => {
        if (t === 'ambassador') ambassadorCount++;
        else diplomaticOnlyCount++;
    });

    const totalCountries = Object.keys(countryFlags).filter(
        (c) => !isOrgCode(c) && countryFlags[c].iso2 && countryFlags[c].iso2 !== 'eu'
    ).length;

    return {
        tiers,
        visualTiers,
        counts,
        ambassadorCount,
        diplomaticOnlyCount,
        capturedCount: ambassadorCount + diplomaticOnlyCount,
        remainingCount: Math.max(0, totalCountries - (ambassadorCount + diplomaticOnlyCount)),
        totalCountries,
    };
}

/**
 * Decode a quantized TopoJSON countries object into plain GeoJSON-like ring arrays.
 */
export function decodeTopoCountries(topo) {
    const [sx, sy] = topo.transform.scale;
    const [tx, ty] = topo.transform.translate;

    const decodedArcs = topo.arcs.map((arc) => {
        let x = 0;
        let y = 0;
        return arc.map(([dx, dy]) => {
            x += dx;
            y += dy;
            return [x * sx + tx, y * sy + ty];
        });
    });

    const stitchRing = (arcIndexes) => {
        const coords = [];
        for (const idx of arcIndexes) {
            const pts = idx >= 0 ? decodedArcs[idx] : [...decodedArcs[~idx]].reverse();
            for (let i = 0; i < pts.length; i++) {
                // Skip duplicate joining vertex
                if (i === 0 && coords.length > 0) continue;
                coords.push(pts[i]);
            }
        }
        return coords;
    };

    const features = [];
    for (const geom of topo.objects.countries.geometries) {
        const id = String(geom.id || '');
        if (id === '010') continue; // Skip Antarctica for cleaner inhabited world framing

        const polys =
            geom.type === 'Polygon'
                ? [geom.arcs]
                : geom.type === 'MultiPolygon'
                ? geom.arcs
                : [];

        const rings = [];
        for (const poly of polys) {
            for (const ringArcs of poly) {
                const raw = stitchRing(ringArcs);
                if (raw.length < 3) continue;

                // Keep antimeridian-touching rings (Russia, Fiji) on one side so no horizontal line streaks
                let posCount = 0;
                let negCount = 0;
                for (let i = 0; i < raw.length; i++) {
                    if (raw[i][0] > 0) posCount++;
                    else if (raw[i][0] < 0) negCount++;
                }
                const preferPositive = posCount >= negCount;
                const cleaned = raw.map(([lon, lat]) => {
                    if (lon === -180 && preferPositive) return [180, lat];
                    if (lon === 180 && !preferPositive) return [-180, lat];
                    return [lon, lat];
                });

                // Only skip individual tiny antimeridian-split artifact segments if any jump remains
                let hasBigJump = false;
                for (let i = 1; i < cleaned.length; i++) {
                    if (Math.abs(cleaned[i][0] - cleaned[i - 1][0]) > 180) {
                        hasBigJump = true;
                        break;
                    }
                }
                if (hasBigJump) {
                    // Split into safe sub-runs per hemisphere
                    const east = cleaned.map(([lon, lat]) => [lon < 0 ? 180 : lon, lat]);
                    const west = cleaned.map(([lon, lat]) => [lon > 0 ? -180 : lon, lat]);
                    rings.push(preferPositive ? east : west);
                } else {
                    rings.push(cleaned);
                }
            }
        }

        const isMalvinas = id === '238';
        features.push({
            id,
            name: isMalvinas ? 'Islas Malvinas (Argentina)' : (geom.properties?.name || null),
            iso2: NUMERIC_TO_ISO2[id] || null,
            rings,
        });
    }

    return features;
}

/**
 * Natural Earth projection polynomial (returns normalized x, y roughly in [-2.7..2.7], [-1.4..1.4]).
 */
function projectNaturalEarth(lonDeg, latDeg) {
    const lon = (lonDeg * Math.PI) / 180;
    const lat = (latDeg * Math.PI) / 180;
    const lat2 = lat * lat;
    const lat4 = lat2 * lat2;
    const x =
        lon *
        (0.8707 -
            0.131979 * lat2 +
            lat4 * (-0.013791 + lat2 * (0.003971 * lat2 - 0.001529 * lat4)));
    const y =
        lat *
        (1.007226 +
            lat2 * (0.015085 + lat4 * (-0.044475 + 0.028874 * lat2 - 0.005916 * lat4)));
    return [x, -y];
}

function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
}

function drawTextVCentered(ctx, text, x, centerY) {
    const metrics = ctx.measureText(text);
    const hasBox =
        typeof metrics.actualBoundingBoxAscent === 'number' &&
        typeof metrics.actualBoundingBoxDescent === 'number' &&
        metrics.actualBoundingBoxAscent > 0;
    if (hasBox) {
        ctx.textBaseline = 'alphabetic';
        const baselineY = centerY + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
        ctx.fillText(text, x, baselineY);
    } else {
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x, centerY);
    }
}

async function loadWorldFeatures(topoDataOverride = null) {
    if (topoDataOverride) {
        return decodeTopoCountries(topoDataOverride);
    }
    if (cachedFeatures) return cachedFeatures;
    const res = await fetch(WORLD_TOPO_URL);
    if (!res.ok) throw new Error('No se pudo cargar el mapa mundial');
    cachedTopo = await res.json();
    cachedFeatures = decodeTopoCountries(cachedTopo);
    return cachedFeatures;
}

/**
 * Shared color palette for both Canvas 2D and SVG world maps.
 */
function getMapColors(isDark) {
    return isDark
        ? {
              bg: '#0f172a',
              host: '#f1f5f9',       // Argentina + Malvinas: pastel white
              ambassador: '#f59e0b', // Captured chief of mission (A)
              diplomatic: '#38bdf8', // Captured diplomatic/consular/other
              uncaptured: '#475569', // Has embassy in Argentina, not yet captured
              noEmbassy: '#1e293b',  // No diplomatic plate code / no resident embassy
              stroke: '#0f172a',
              hostStroke: '#94a3b8',
          }
        : {
              bg: '#f1f5f9',
              host: '#fef9e7',       // Argentina + Malvinas: warm pastel white
              ambassador: '#d97706',
              diplomatic: '#0284c7',
              uncaptured: '#cbd5e1',
              noEmbassy: '#94a3b8',
              stroke: '#f8fafc',
              hostStroke: '#64748b',
          };
}

function getFeatureFill(feat, visualTiers, colors) {
    if (feat.iso2 === 'ar') return colors.host;
    const tier = feat.iso2 ? visualTiers[feat.iso2] : null;
    if (tier === 'ambassador') return colors.ambassador;
    if (tier === 'diplomatic') return colors.diplomatic;
    const hasEmbassy = Boolean(
        feat.iso2 && (ISO2_TO_DIPLOMATIC_CODE[feat.iso2] || SHARED_HOST_BY_ISO2[feat.iso2])
    );
    return hasEmbassy ? colors.uncaptured : colors.noEmbassy;
}

/**
 * Draw just the map polygons onto an existing canvas region (reusable for inline preview & share card).
 */
function paintMapIntoRect(ctx, features, visualTiers, { x, y, w, h, isDark }) {
    // Bounds of Natural Earth projection for lat [-56..83], lon [-180..180]
    const minX = -2.74;
    const maxX = 2.74;
    const minY = -1.42; // North (~83°N)
    const maxY = 1.00;  // South (~56°S)

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const mapScale = Math.min(w / spanX, h / spanY);
    const offsetX = x + (w - spanX * mapScale) / 2 - minX * mapScale;
    const offsetY = y + (h - spanY * mapScale) / 2 - minY * mapScale;

    const toPx = (lon, lat) => {
        const [px, py] = projectNaturalEarth(lon, lat);
        return [offsetX + px * mapScale, offsetY + py * mapScale];
    };

    const colors = getMapColors(isDark);

    ctx.lineJoin = 'round';

    for (const feat of features) {
        const isHost = feat.iso2 === 'ar';
        ctx.fillStyle = getFeatureFill(feat, visualTiers, colors);
        ctx.strokeStyle = isHost ? colors.hostStroke : colors.stroke;
        ctx.lineWidth = Math.max(isHost ? 0.8 : 0.5, mapScale * (isHost ? 0.005 : 0.004));

        ctx.beginPath();
        for (const ring of feat.rings) {
            for (let i = 0; i < ring.length; i++) {
                const [px, py] = toPx(ring[i][0], ring[i][1]);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
        }
        ctx.fill('evenodd');
        ctx.stroke();
    }

    // Draw microstate dots (Santa Sede & Orden de Malta) only when captured (so they stand out)
    Object.entries(MICROSTATE_COORDS).forEach(([iso2, [lon, lat]]) => {
        const tier = visualTiers[iso2];
        if (!tier) return;
        const [px, py] = toPx(lon, lat);
        const r = Math.max(3.5, mapScale * 0.025);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = tier === 'ambassador' ? colors.ambassador : colors.diplomatic;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = colors.stroke;
        ctx.stroke();
    });
}

/**
 * Render the compact inline preview of the painted world map onto an existing <canvas>.
 */
export async function renderInlineWorldMap(canvas, patentes, { isDark = false, topoDataOverride = null } = {}) {
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const features = await loadWorldFeatures(topoDataOverride);
    const summary = computeCountryCaptureTiers(patentes);

    const w = 640;
    const h = 300;
    const scale = 2;
    canvas.width = w * scale;
    canvas.height = h * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    ctx.fillStyle = isDark ? '#0f172a' : '#f1f5f9';
    roundRectPath(ctx, 0, 0, w, h, 10);
    ctx.fill();

    paintMapIntoRect(ctx, features, summary.visualTiers, { x: 10, y: 10, w: w - 20, h: h - 20, isDark });
    return summary;
}

/**
 * Render the full shareable Planisferio card onto a crisp 2x Canvas (1920x1120).
 */
export async function renderWorldMapCardToCanvas(patentes, { isDark = false, topoDataOverride = null } = {}) {
    const features = await loadWorldFeatures(topoDataOverride);
    const summary = computeCountryCaptureTiers(patentes);

    const W = 960;
    const H = 560;
    const scale = 2;

    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(scale, scale);

    const colors = getMapColors(isDark);
    const bg = colors.bg;
    const mapBg = isDark ? '#162032' : '#eef2f6';
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? '#38bdf8' : '#0284c7';
    const border = isDark ? '#334155' : '#cbd5e1';

    // Card surface
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `700 12px ${FONT_STACK}`;
    drawTextVCentered(ctx, 'PLANISFERIO DIPLOMÁTICO', W / 2, 32);

    ctx.fillStyle = textPrimary;
    ctx.font = `800 28px ${FONT_STACK}`;
    drawTextVCentered(
        ctx,
        `${summary.capturedCount} de ${summary.totalCountries} países capturados`,
        W / 2,
        64
    );

    // Map frame
    const mapX = 32;
    const mapY = 92;
    const mapW = W - 64;
    const mapH = 376;
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 14);
    ctx.fillStyle = mapBg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();

    paintMapIntoRect(ctx, features, summary.visualTiers, {
        x: mapX + 16,
        y: mapY + 12,
        w: mapW - 32,
        h: mapH - 24,
        isDark,
    });

    // Legend row (minimalist 3-item legend on exported PNG; full 5-item legend stays on the web UI)
    const legendItems = [
        { color: colors.ambassador, label: `Embajador (${summary.ambassadorCount})` },
        { color: colors.diplomatic, label: `Cuerpo diplomático (${summary.diplomaticOnlyCount})` },
        { color: colors.uncaptured, label: `Sin capturar (${summary.remainingCount})` },
    ];
    const legendCenterY = 496;
    const dotSize = 12;
    const dotGap = 8;
    const itemGap = 32;
    ctx.font = `600 14px ${FONT_STACK}`;
    ctx.textAlign = 'left';

    const widths = legendItems.map((it) => dotSize + dotGap + ctx.measureText(it.label).width);
    const totalLegendW = widths.reduce((a, b) => a + b, 0) + itemGap * (legendItems.length - 1);
    let lx = (W - totalLegendW) / 2;

    legendItems.forEach((it, idx) => {
        roundRectPath(ctx, lx, legendCenterY - dotSize / 2, dotSize, dotSize, 3);
        ctx.fillStyle = it.color;
        ctx.fill();
        ctx.fillStyle = textPrimary;
        drawTextVCentered(ctx, it.label, lx + dotSize + dotGap, legendCenterY);
        lx += widths[idx] + itemGap;
    });

    // Footer divider & credit
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(32, 520);
    ctx.lineTo(W - 32, 520);
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    drawTextVCentered(ctx, 'ezegatica.com/patentes', W / 2, 540);

    return { canvas, summary };
}

/**
 * Render and share the painted Planisferio card via Web Share API or download fallback.
 */
export async function shareWorldMap(patentes, { showErrorFn = showError, showInfoDialogFn = showInfoDialog } = {}) {
    try {
        const isDark = document.documentElement.classList.contains('dark');
        const { canvas, summary } = await renderWorldMapCardToCanvas(patentes, { isDark });
        const imageDataUrl = canvas.toDataURL('image/png');
        const filename = 'planisferio_patentes_diplomaticas.png';
        const messageText = `Mi planisferio diplomático: ${summary.capturedCount} países (${summary.ambassadorCount} embajadores)`;

        const fetchResponse = await fetch(imageDataUrl);
        const blob = await fetchResponse.blob();
        const imageFile = new File([blob], filename, { type: 'image/png' });

        if (window.devMode && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            const previewUrl = URL.createObjectURL(blob);
            window.open(previewUrl, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(previewUrl), 60000);
        } else if (navigator.share && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
            try {
                await navigator.share({
                    title: 'Planisferio Diplomático',
                    text: messageText,
                    url: window.location.href,
                    files: [imageFile],
                });
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Error sharing world map:', error);
                    triggerDownloadFallback(imageDataUrl, filename, showInfoDialogFn);
                }
            }
        } else {
            triggerDownloadFallback(imageDataUrl, filename, showInfoDialogFn);
        }
    } catch (error) {
        console.error('Error generating world map:', error);
        showErrorFn('Ocurrió un error al generar el planisferio.');
    }
}

function triggerDownloadFallback(imageDataUrl, filename, showInfoDialogFn) {
    const link = document.createElement('a');
    link.href = imageDataUrl;
    link.download = filename;
    link.click();
    showInfoDialogFn(
        'Planisferio generado',
        `La imagen se descargó como: ${filename}`
    );
}

/**
 * Build an SVG path string in normalized Natural Earth viewBox coordinates.
 */
const SVG_BASE_W = 900;
const SVG_BASE_H = 420;
const MAP_BOUNDS = { minX: -2.74, maxX: 2.74, minY: -1.42, maxY: 1.00 };

function createSvgProjector(width = SVG_BASE_W, height = SVG_BASE_H) {
    const spanX = MAP_BOUNDS.maxX - MAP_BOUNDS.minX;
    const spanY = MAP_BOUNDS.maxY - MAP_BOUNDS.minY;
    const s = Math.min((width - 16) / spanX, (height - 16) / spanY);
    const offsetX = (width - spanX * s) / 2 - MAP_BOUNDS.minX * s;
    const offsetY = (height - spanY * s) / 2 - MAP_BOUNDS.minY * s;
    return (lon, lat) => {
        const [px, py] = projectNaturalEarth(lon, lat);
        return [offsetX + px * s, offsetY + py * s];
    };
}

function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Build a crisp interactive SVG world map with zoom/pan controls, hover/tap tooltip,
 * and optional click-to-filter on captured countries.
 */
export async function renderInteractiveWorldMap(
    container,
    patentes,
    { isDark = false, onSelectCountry = null, topoDataOverride = null, expanded = false } = {}
) {
    if (!container) return null;

    const features = await loadWorldFeatures(topoDataOverride);
    const summary = computeCountryCaptureTiers(patentes);
    const toSvg = createSvgProjector(SVG_BASE_W, SVG_BASE_H);

    const colors = getMapColors(isDark);

    const pathsHtml = features
        .map((feat) => {
            const dParts = [];
            for (const ring of feat.rings) {
                for (let i = 0; i < ring.length; i++) {
                    const [px, py] = toSvg(ring[i][0], ring[i][1]);
                    dParts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
                }
                dParts.push('Z');
            }
            const isHost = feat.iso2 === 'ar';
            const fill = getFeatureFill(feat, summary.visualTiers, colors);
            const stroke = isHost ? colors.hostStroke : colors.stroke;
            const strokeWidth = isHost ? '0.9' : '0.6';

            const dipCode = feat.iso2 ? ISO2_TO_DIPLOMATIC_CODE[feat.iso2] || '' : '';
            const count = feat.iso2 ? summary.counts[feat.iso2] || 0 : 0;
            const tier = feat.iso2 ? summary.visualTiers[feat.iso2] || '' : '';
            const flag = dipCode ? countryFlags[dipCode] : null;
            const displayName =
                feat.id === '238'
                    ? 'Islas Malvinas (Argentina)'
                    : isHost
                    ? 'Argentina'
                    : getCountryLabel(feat.iso2, feat.name || 'Territorio');
            const emoji = isHost ? '🇦🇷' : (flag?.emoji || '');

            // Shared embassy notes (mutual host <-> guest)
            const sharedGuests = feat.iso2 && SHARED_EMBASSIES[feat.iso2]
                ? SHARED_EMBASSIES[feat.iso2].map((g) => getCountryLabel(g, g.toUpperCase())).join(', ')
                : '';
            const sharedHostIso2 = feat.iso2 ? SHARED_HOST_BY_ISO2[feat.iso2] || '' : '';
            const sharedHostName = sharedHostIso2 ? getCountryLabel(sharedHostIso2, sharedHostIso2.toUpperCase()) : '';
            const hasEmbassy = Boolean(dipCode || sharedHostIso2);
            const sharedHostDipCode = sharedHostIso2 ? ISO2_TO_DIPLOMATIC_CODE[sharedHostIso2] || '' : '';
            const effectiveCount = count || (sharedHostIso2 ? summary.counts[sharedHostIso2] || 0 : 0);
            const clickCode = count > 0 ? dipCode : (effectiveCount > 0 ? sharedHostDipCode : '');

            return `<path d="${dParts.join('')}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${strokeWidth}" vector-effect="non-scaling-stroke" data-iso2="${escapeAttr(feat.iso2 || '')}" data-code="${escapeAttr(dipCode)}" data-click-code="${escapeAttr(clickCode)}" data-name="${escapeAttr(displayName)}" data-emoji="${escapeAttr(emoji)}" data-count="${count}" data-tier="${escapeAttr(tier)}" data-host="${isHost ? '1' : '0'}" data-has-embassy="${hasEmbassy ? '1' : '0'}" data-shared-guests="${escapeAttr(sharedGuests)}" data-shared-host="${escapeAttr(sharedHostName)}" class="transition-opacity duration-100 hover:opacity-80 ${clickCode ? 'cursor-pointer' : ''}"></path>`;
        })
        .join('');

    const dotsHtml = Object.entries(MICROSTATE_COORDS)
        .filter(([iso2]) => Boolean(summary.visualTiers[iso2]))
        .map(([iso2, [lon, lat]]) => {
            const [px, py] = toSvg(lon, lat);
            const tier = summary.visualTiers[iso2];
            const dipCode = ISO2_TO_DIPLOMATIC_CODE[iso2] || '';
            const flag = dipCode ? countryFlags[dipCode] : null;
            const count = summary.counts[iso2] || 0;
            const fill = tier === 'ambassador' ? colors.ambassador : colors.diplomatic;
            return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${fill}" stroke="${colors.stroke}" stroke-width="1" vector-effect="non-scaling-stroke" data-iso2="${escapeAttr(iso2)}" data-code="${escapeAttr(dipCode)}" data-click-code="${escapeAttr(count > 0 ? dipCode : '')}" data-name="${escapeAttr(flag?.shortName || iso2)}" data-emoji="${escapeAttr(flag?.emoji || '')}" data-count="${count}" data-tier="${escapeAttr(tier)}" data-has-embassy="1" class="cursor-pointer hover:opacity-85"></circle>`;
        })
        .join('');

    const heightClass = expanded ? 'h-[60vh] min-h-[300px]' : 'h-52 sm:h-64';

    container.innerHTML = `
        <div class="relative rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 select-none" style="background:${colors.bg};" data-world-map-root>
            <svg viewBox="0 0 ${SVG_BASE_W} ${SVG_BASE_H}" class="w-full ${heightClass} block cursor-grab active:cursor-grabbing" style="touch-action:none;" role="img" aria-label="Planisferio interactivo de patentes capturadas">
                ${pathsHtml}
                ${dotsHtml}
            </svg>
            <div class="absolute top-2 right-2 flex flex-col gap-1 z-10">
                <button type="button" data-map-zoom="in" aria-label="Acercar" class="w-7 h-7 rounded bg-white/90 dark:bg-gray-800/90 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-semibold leading-none shadow-sm hover:bg-white dark:hover:bg-gray-700">+</button>
                <button type="button" data-map-zoom="out" aria-label="Alejar" class="w-7 h-7 rounded bg-white/90 dark:bg-gray-800/90 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-semibold leading-none shadow-sm hover:bg-white dark:hover:bg-gray-700">−</button>
                <button type="button" data-map-zoom="reset" aria-label="Restablecer vista" class="w-7 h-7 rounded bg-white/90 dark:bg-gray-800/90 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-xs font-semibold leading-none shadow-sm hover:bg-white dark:hover:bg-gray-700">↺</button>
            </div>
            <div data-map-tooltip class="hidden pointer-events-none absolute z-20 px-2.5 py-1.5 rounded-md bg-gray-900/95 dark:bg-gray-100/95 text-white dark:text-gray-900 text-xs shadow-md whitespace-nowrap"></div>
        </div>
    `;

    const root = container.querySelector('[data-world-map-root]');
    const svg = root.querySelector('svg');
    const tooltip = root.querySelector('[data-map-tooltip]');

    // ViewBox pan & zoom state
    let vb = { x: 0, y: 0, w: SVG_BASE_W, h: SVG_BASE_H };
    const applyViewBox = () => {
        const maxX = Math.max(0, SVG_BASE_W - vb.w);
        const maxY = Math.max(0, SVG_BASE_H - vb.h);
        vb.x = Math.min(maxX, Math.max(0, vb.x));
        vb.y = Math.min(maxY, Math.max(0, vb.y));
        svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
    };

    const zoomAt = (factor, normX = 0.5, normY = 0.5) => {
        const newW = Math.min(SVG_BASE_W, Math.max(SVG_BASE_W / 8, vb.w * factor));
        const newH = (newW / SVG_BASE_W) * SVG_BASE_H;
        const focusX = vb.x + vb.w * normX;
        const focusY = vb.y + vb.h * normY;
        vb.w = newW;
        vb.h = newH;
        vb.x = focusX - newW * normX;
        vb.y = focusY - newH * normY;
        applyViewBox();
    };

    const resetView = () => {
        vb = { x: 0, y: 0, w: SVG_BASE_W, h: SVG_BASE_H };
        applyViewBox();
    };

    root.querySelector('[data-map-zoom="in"]')?.addEventListener('click', () => zoomAt(0.65));
    root.querySelector('[data-map-zoom="out"]')?.addEventListener('click', () => zoomAt(1 / 0.65));
    root.querySelector('[data-map-zoom="reset"]')?.addEventListener('click', resetView);

    svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = svg.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const normX = (e.clientX - rect.left) / rect.width;
        const normY = (e.clientY - rect.top) / rect.height;
        zoomAt(e.deltaY > 0 ? 1.25 : 0.8, normX, normY);
    }, { passive: false });

    // Drag to pan (mouse & touch via pointer events)
    let dragging = false;
    let moved = false;
    let activePointerId = null;
    let startClient = { x: 0, y: 0 };
    let startVb = { x: 0, y: 0 };

    svg.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        dragging = true;
        moved = false;
        activePointerId = e.pointerId;
        startClient = { x: e.clientX, y: e.clientY };
        startVb = { x: vb.x, y: vb.y };
    });

    svg.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startClient.x;
        const dy = e.clientY - startClient.y;
        if (!moved && Math.hypot(dx, dy) > 8) {
            moved = true;
            // Capture pointer only once dragging starts so normal clicks keep their path/circle target
            if (svg.setPointerCapture && activePointerId != null) {
                try { svg.setPointerCapture(activePointerId); } catch { /* ignore */ }
            }
        }
        if (!moved) return;
        const rect = svg.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        vb.x = startVb.x - dx * (vb.w / rect.width);
        vb.y = startVb.y - dy * (vb.h / rect.height);
        applyViewBox();
    });

    const endDrag = () => {
        dragging = false;
        activePointerId = null;
    };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);

    // Tooltip on hover / tap
    const showTooltipForTarget = (target, clientX, clientY) => {
        if (!target || !target.dataset || !target.dataset.name) {
            tooltip.classList.add('hidden');
            return;
        }
        const { name, emoji, code, count, tier, host, hasEmbassy, sharedGuests, sharedHost } = target.dataset;
        const n = Number(count || 0);
        const prefix = emoji ? `${emoji} ` : '';
        const lines = [];

        if (host === '1') {
            lines.push('País anfitrión');
        } else if (n > 0) {
            const role = tier === 'ambassador' ? 'Embajador' : 'Cuerpo diplomático';
            lines.push(`${n} captura${n === 1 ? '' : 's'}, ${role}`);
        } else if (sharedHost) {
            if (tier) {
                const role = tier === 'ambassador' ? 'Embajador' : 'Cuerpo diplomático';
                lines.push(`Capturado vía ${sharedHost} (${role})`);
            }
            lines.push(`Comparte embajada con ${sharedHost}`);
        } else if (code) {
            lines.push(`Sin capturar (${code})`);
        } else if (hasEmbassy === '0') {
            lines.push('Sin embajada en Argentina');
        }

        if (sharedGuests) {
            lines.push(`Representa a: ${sharedGuests}`);
        }

        const subHtml = lines
            .map((line) => `<div class="text-[11px] opacity-85">${escapeAttr(line)}</div>`)
            .join('');
        tooltip.innerHTML = `<div class="font-semibold">${escapeAttr(prefix + name)}</div>${subHtml}`;
        tooltip.classList.remove('hidden');

        const rect = root.getBoundingClientRect();
        if (rect.width && rect.height) {
            const relX = clientX - rect.left;
            const relY = clientY - rect.top;
            const left = Math.min(rect.width - 150, Math.max(8, relX + 12));
            const top = Math.max(8, relY - 44);
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
        }
    };

    svg.addEventListener('pointermove', (e) => {
        if (dragging && moved) {
            tooltip.classList.add('hidden');
            return;
        }
        const target = e.target;
        if (target && (target.tagName === 'path' || target.tagName === 'circle')) {
            showTooltipForTarget(target, e.clientX, e.clientY);
        } else {
            tooltip.classList.add('hidden');
        }
    });

    svg.addEventListener('pointerleave', () => {
        tooltip.classList.add('hidden');
    });

    svg.addEventListener('click', (e) => {
        if (moved) return;
        const target = e.target;
        if (!target || (target.tagName !== 'path' && target.tagName !== 'circle')) return;
        const clickCode = target.dataset.clickCode || target.dataset.code;
        const hasCaptures = Boolean(target.dataset.clickCode) || Number(target.dataset.count || 0) > 0;
        if (hasCaptures && clickCode && typeof onSelectCountry === 'function') {
            onSelectCountry(clickCode);
        } else {
            showTooltipForTarget(target, e.clientX, e.clientY);
        }
    });

    return summary;
}

/**
 * Open a large modal dialog with an expanded interactive SVG world map.
 */
export function openWorldMapModal(patentes, { isDark = false, onSelectCountry = null } = {}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'bg-white dark:bg-gray-800 rounded-lg shadow-xl p-4 sm:p-5 w-[96vw] max-w-5xl mx-auto';
    dialog.innerHTML = `
        <div class="flex items-center justify-between gap-2 mb-3">
            <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">Planisferio</h2>
            <button type="button" data-close-map-modal class="px-3 py-1 text-sm rounded-md bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600">Cerrar</button>
        </div>
        <div data-modal-map-mount></div>
    `;
    document.body.appendChild(dialog);
    dialog.showModal();

    const mount = dialog.querySelector('[data-modal-map-mount]');
    void renderInteractiveWorldMap(mount, patentes, {
        isDark,
        expanded: true,
        onSelectCountry: onSelectCountry
            ? (code) => {
                  dialog.close();
                  onSelectCountry(code);
              }
            : null,
    }).catch(() => {});

    dialog.querySelector('[data-close-map-modal]')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
}
