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
};

const NUMERIC_TO_ISO2 = Object.fromEntries(
    Object.entries(ISO2_TO_NUMERIC).map(([iso2, num]) => [num, iso2])
);

// Microstates too small to appear as polygons in 110m resolution -> drawn as pin dots if captured
const MICROSTATE_COORDS = {
    va: [12.45, 41.90], // Santa Sede
    mt: [14.51, 35.89], // Orden de Malta
};

let cachedTopo = null;
let cachedFeatures = null;

/**
 * Determine capture tier per ISO-2 country from captured license plates.
 * 'ambassador' if ANY plate for that country ends in 'A' (Jefe de Misión),
 * 'diplomatic' if captured without Chief of Mission plate.
 * Also marks European Union (DG) as an optional stat (doesn't paint EU individually).
 * @param {Array} patentes
 */
export function computeCountryCaptureTiers(patentes) {
    const items = Array.isArray(patentes) ? patentes : [];
    const tiers = {}; // { [iso2]: 'ambassador' | 'diplomatic' }
    const diplomaticCodesSeen = new Set();

    for (const item of items) {
        const plate = String(item?.patente || '').trim().toUpperCase();
        const code = extractCountryCodeFromPatente(plate);
        if (!code || !countryFlags[code] || isOrgCode(code)) continue;
        // Skip EU ('eu') for country polygons — only sovereign/territory codes
        const flag = countryFlags[code];
        if (!flag.iso2 || flag.iso2 === 'eu') continue;

        diplomaticCodesSeen.add(code);
        const isAmbassador = /^[A-Z]\d{3}[A-Z]{2}A$/.test(plate);
        if (isAmbassador) {
            tiers[flag.iso2] = 'ambassador';
        } else if (!tiers[flag.iso2]) {
            tiers[flag.iso2] = 'diplomatic';
        }
    }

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

        features.push({
            id,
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
 * Draw just the map polygons onto an existing canvas region (reusable for inline preview & share card).
 */
function paintMapIntoRect(ctx, features, tiers, { x, y, w, h, isDark }) {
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

    const colors = isDark
        ? {
              ambassador: '#f59e0b',
              diplomatic: '#38bdf8',
              uncaptured: '#334155',
              stroke: '#0f172a',
          }
        : {
              ambassador: '#d97706',
              diplomatic: '#0284c7',
              uncaptured: '#cbd5e1',
              stroke: '#f8fafc',
          };

    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.5, mapScale * 0.004);
    ctx.strokeStyle = colors.stroke;

    for (const feat of features) {
        const tier = feat.iso2 ? tiers[feat.iso2] : null;
        ctx.fillStyle =
            tier === 'ambassador'
                ? colors.ambassador
                : tier === 'diplomatic'
                ? colors.diplomatic
                : colors.uncaptured;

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
        const tier = tiers[iso2];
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

    paintMapIntoRect(ctx, features, summary.tiers, { x: 10, y: 10, w: w - 20, h: h - 20, isDark });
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

    const bg = isDark ? '#0f172a' : '#f8fafc';
    const mapBg = isDark ? '#162032' : '#eef2f6';
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? '#38bdf8' : '#0284c7';
    const border = isDark ? '#334155' : '#cbd5e1';
    const gold = isDark ? '#f59e0b' : '#d97706';
    const blue = isDark ? '#38bdf8' : '#0284c7';
    const gray = isDark ? '#334155' : '#cbd5e1';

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

    paintMapIntoRect(ctx, features, summary.tiers, {
        x: mapX + 16,
        y: mapY + 12,
        w: mapW - 32,
        h: mapH - 24,
        isDark,
    });

    // Legend row (optically centered dots + labels)
    const legendItems = [
        { color: gold, label: `Embajador (${summary.ambassadorCount})` },
        { color: blue, label: `Cuerpo diplomático (${summary.diplomaticOnlyCount})` },
        { color: gray, label: `Sin capturar (${summary.remainingCount})` },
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

        if (window.devMode) {
            const imageWindow = window.open('', '_blank');
            imageWindow.document.write(`<img src="${imageDataUrl}" alt="Planisferio Diplomático" style="max-width:100%;" />`);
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
