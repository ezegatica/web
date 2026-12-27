import { getFlagForPatente } from './data/flags.js';
import { showError, showInfoDialog } from './ui.js';

let showErrorFn;
let showInfoDialogFn;

const SHARE_CARD_WIDTH = 540;
const SHARE_SCALE = 2;
const FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

const PART_COLORS = {
    light: {
        categoria: '#3498db',
        numero: '#2ecc71',
        pais: '#e74c3c',
        uso: '#f39c12',
    },
    dark: {
        categoria: '#2980b9',
        numero: '#27ae60',
        pais: '#c0392b',
        uso: '#d35400',
    },
};

export function initShare({ showErrorFn: errorFn, showInfoDialogFn: infoDialogFn }) {
    showErrorFn = errorFn || showError;
    showInfoDialogFn = infoDialogFn || showInfoDialog;

    const compartirWhatsappBtn = document.getElementById('compartir-whatsapp');
    if (compartirWhatsappBtn) {
        compartirWhatsappBtn.addEventListener('click', captureAndShareImage);
    }
}

function getText(id) {
    const el = document.getElementById(id);
    return el ? String(el.textContent || '').trim() : '';
}

function resolvePartColor(partEl, palette) {
    if (partEl.classList.contains('part-categoria')) return palette.categoria;
    if (partEl.classList.contains('part-numero')) return palette.numero;
    if (partEl.classList.contains('part-pais')) return palette.pais;
    if (partEl.classList.contains('part-uso')) return palette.uso;
    return palette.categoria;
}

/**
 * Draw a rounded rectangle path.
 */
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

/**
 * Draw text optically centered on `centerY` using actual glyph bounding-box metrics.
 */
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

/**
 * Draw a text string capped to `maxWidth` by wrapping into lines.
 */
function wrapTextLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
        const candidate = `${current} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
        } else {
            lines.push(current);
            current = words[i];
        }
    }
    lines.push(current);
    return lines;
}

/**
 * Load a CORS-enabled flag PNG from flagcdn.com with a short timeout.
 */
function loadFlagImage(iso2, timeoutMs = 2500) {
    if (!iso2 || typeof Image === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
        const img = new Image();
        let settled = false;
        const done = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
        };
        const timer = setTimeout(() => done(null), timeoutMs);
        img.crossOrigin = 'anonymous';
        img.onload = () => done(img);
        img.onerror = () => done(null);
        img.src = `https://flagcdn.com/w80/${iso2}.png`;
    });
}

/**
 * Draw a clipped rounded flag image centered on `centerY` (with ISO fallback pill if offline).
 */
function drawFlagOrBadge(ctx, flagImg, iso2, x, centerY, w, h, radius, fallbackBg, fallbackFg) {
    if (flagImg) {
        ctx.save();
        roundRectPath(ctx, x, centerY - h / 2, w, h, radius);
        ctx.clip();
        ctx.drawImage(flagImg, x, centerY - h / 2, w, h);
        ctx.restore();

        // Subtle hairline border so white flags (e.g. Japan) stand out on light backgrounds
        ctx.save();
        roundRectPath(ctx, x, centerY - h / 2, w, h, radius);
        ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        return;
    }

    if (iso2) {
        ctx.save();
        roundRectPath(ctx, x, centerY - h / 2, w, h, radius);
        ctx.fillStyle = fallbackBg;
        ctx.fill();
        ctx.fillStyle = fallbackFg;
        ctx.font = `700 ${Math.round(h * 0.56)}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        drawTextVCentered(ctx, iso2.toUpperCase(), x + w / 2, centerY);
        ctx.restore();
    }
}

/**
 * Render the diplomatic license plate share card onto a crisp 2x HTML5 Canvas.
 * Eliminates html2canvas text baseline & flag alignment bugs completely.
 */
export async function renderPlateCardToCanvas({
    patenteValue,
    isDark = false,
    parts = null,
    categoryCode = null,
    categoryValue = null,
    countryCode = null,
    countryValue = null,
    usoJefe = null,
    vehiculoValue = null,
    flagImageOverride = undefined,
} = {}) {
    const palette = isDark ? PART_COLORS.dark : PART_COLORS.light;
    const bgColor = isDark ? '#111827' : '#f8fafc';
    const surfaceColor = isDark ? '#1f2937' : '#ffffff';
    const cardBg = isDark ? '#374151' : '#f1f5f9';
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? '#60a5fa' : '#2563eb';
    const borderColor = isDark ? '#374151' : '#e2e8f0';

    const cleanPlate = String(patenteValue || 'patente_diplomatica').toUpperCase().trim();
    const flag = getFlagForPatente(cleanPlate);

    // Pull live DOM values when caller didn't pass explicit overrides
    let resolvedParts = parts;
    if (!resolvedParts) {
        const visualSource = document.getElementById('patente-visual');
        const sourceEls = visualSource ? Array.from(visualSource.querySelectorAll('.patente-part')) : [];
        resolvedParts = sourceEls.map((el) => ({
            text: String(el.textContent || '').trim(),
            color: resolvePartColor(el, palette),
        }));
    }

    const catCode = categoryCode !== null ? categoryCode : getText('categoria-traduccion-dialog');
    const catVal = categoryValue !== null ? categoryValue : getText('categoria-dialog');
    const cCode = countryCode !== null ? countryCode : getText('codigo-dialog');
    const cVal = countryValue !== null ? countryValue : getText('traduccion-dialog');
    const usoVal = usoJefe !== null ? usoJefe : getText('uso-jefe-dialog');
    const vehVal = vehiculoValue !== null ? vehiculoValue : getText('vehiculo-dialog');

    const flagImg =
        flagImageOverride !== undefined
            ? flagImageOverride
            : await loadFlagImage(flag.iso2);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Measure content height dynamically first
    const outerPad = 0;
    const padX = 32;
    const contentW = SHARE_CARD_WIDTH - padX * 2;
    const decompH = resolvedParts.length > 0 ? 126 : 0;

    // Build detail rows array
    const rows = [];
    if (catVal) rows.push({ label: catCode ? `${catCode} ` : 'Categoría: ', value: catVal, small: false });
    if (cVal) rows.push({ label: cCode ? `${cCode} ` : '', value: cVal, small: false });
    if (usoVal) rows.push({ label: '', value: usoVal, small: true });
    if (vehVal) rows.push({ label: 'Vehículo: ', value: vehVal, small: false });

    // Pre-wrap detail rows
    const wrappedRows = rows.map((row) => {
        const fontSize = row.small ? 14 : 16;
        const labelFont = `600 ${fontSize}px ${FONT_STACK}`;
        const valueFont = `${row.small ? '400' : '700'} ${fontSize}px ${FONT_STACK}`;
        ctx.font = labelFont;
        const labelW = row.label ? ctx.measureText(row.label).width : 0;
        ctx.font = valueFont;
        const maxValW = Math.max(80, contentW - labelW);
        const lines = wrapTextLines(ctx, row.value, maxValW);
        return { ...row, fontSize, labelFont, valueFont, labelW, lines };
    });

    const detailsH = wrappedRows.reduce((sum, r) => sum + r.lines.length * (r.fontSize * 1.45) + 12, 0);

    const headerTop = 30;
    const headerH = 74; // eyebrow + gap + flag/plate row
    const decompTop = headerTop + headerH + 18;
    const detailsTop = resolvedParts.length > 0 ? decompTop + decompH + 24 : decompTop;
    const dividerTop = detailsH > 0 ? detailsTop + detailsH + 8 : detailsTop;
    const footerH = 44;
    const totalH = Math.ceil(dividerTop + footerH + outerPad);

    canvas.width = SHARE_CARD_WIDTH * SHARE_SCALE;
    canvas.height = totalH * SHARE_SCALE;
    ctx.scale(SHARE_SCALE, SHARE_SCALE);

    // Card background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, totalH);
    ctx.fillStyle = surfaceColor;
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, totalH);

    // Header: eyebrow
    ctx.fillStyle = accent;
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    drawTextVCentered(ctx, 'PATENTE DIPLOMÁTICA', SHARE_CARD_WIDTH / 2, headerTop + 10);

    // Header: flag + plate code centered together
    const plateFontSize = 32;
    ctx.font = `800 ${plateFontSize}px ${FONT_STACK}`;
    const plateTextW = ctx.measureText(cleanPlate).width;
    const flagW = 36;
    const flagH = 24;
    const flagGap = 12;
    const hasFlagSlot = Boolean(flag.iso2);
    const groupW = hasFlagSlot ? flagW + flagGap + plateTextW : plateTextW;
    const startX = (SHARE_CARD_WIDTH - groupW) / 2;
    const titleCenterY = headerTop + 48;

    if (hasFlagSlot) {
        drawFlagOrBadge(
            ctx,
            flagImg,
            flag.iso2,
            startX,
            titleCenterY,
            flagW,
            flagH,
            3,
            cardBg,
            textPrimary
        );
    }
    ctx.fillStyle = textPrimary;
    ctx.textAlign = 'left';
    drawTextVCentered(ctx, cleanPlate, hasFlagSlot ? startX + flagW + flagGap : startX, titleCenterY);

    // Decomposition card
    if (resolvedParts.length > 0) {
        roundRectPath(ctx, padX, decompTop, contentW, decompH, 14);
        ctx.fillStyle = cardBg;
        ctx.fill();

        // Pills row
        const pillH = 54;
        const pillGap = 10;
        const pillPadX = 18;
        ctx.font = `700 24px ${FONT_STACK}`;
        const pillWidths = resolvedParts.map((p) => Math.max(46, Math.ceil(ctx.measureText(p.text).width + pillPadX * 2)));
        const totalPillsW = pillWidths.reduce((a, b) => a + b, 0) + pillGap * (resolvedParts.length - 1);
        let pillX = (SHARE_CARD_WIDTH - totalPillsW) / 2;
        const pillY = decompTop + 22;
        const pillCenterY = pillY + pillH / 2;

        resolvedParts.forEach((p, idx) => {
            const pw = pillWidths[idx];
            roundRectPath(ctx, pillX, pillY, pw, pillH, 9);
            ctx.fillStyle = p.color;
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            drawTextVCentered(ctx, p.text, pillX + pw / 2, pillCenterY);
            pillX += pw + pillGap;
        });

        // Legend row — 4 equal columns, dot and text share exact same centerY
        const legendItems = [
            { label: 'Categoría', color: palette.categoria },
            { label: 'Número', color: palette.numero },
            { label: 'Código País', color: palette.pais },
            { label: 'Uso', color: palette.uso },
        ];
        const colW = contentW / legendItems.length;
        const legendCenterY = decompTop + 100;
        const dotSize = 10;
        const dotGap = 6;
        ctx.font = `500 12px ${FONT_STACK}`;
        ctx.textAlign = 'left';

        legendItems.forEach((item, idx) => {
            const labelW = ctx.measureText(item.label).width;
            const itemW = dotSize + dotGap + labelW;
            const colCenterX = padX + colW * idx + colW / 2;
            const itemX = colCenterX - itemW / 2;

            roundRectPath(ctx, itemX, legendCenterY - dotSize / 2, dotSize, dotSize, 3);
            ctx.fillStyle = item.color;
            ctx.fill();

            ctx.fillStyle = textMuted;
            drawTextVCentered(ctx, item.label, itemX + dotSize + dotGap, legendCenterY);
        });
    }

    // Detail rows
    let currY = detailsTop;
    ctx.textAlign = 'left';
    wrappedRows.forEach((row) => {
        const lineH = row.fontSize * 1.45;
        const firstCenterY = currY + lineH / 2;
        if (row.label) {
            ctx.font = row.labelFont;
            ctx.fillStyle = textMuted;
            drawTextVCentered(ctx, row.label, padX, firstCenterY);
        }
        ctx.font = row.valueFont;
        ctx.fillStyle = row.small ? textMuted : textPrimary;
        row.lines.forEach((line, lineIdx) => {
            const y = currY + lineIdx * lineH + lineH / 2;
            const x = lineIdx === 0 ? padX + row.labelW : padX + row.labelW;
            drawTextVCentered(ctx, line, x, y);
        });
        currY += row.lines.length * lineH + 12;
    });

    // Divider line
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, dividerTop);
    ctx.lineTo(SHARE_CARD_WIDTH - padX, dividerTop);
    ctx.stroke();

    // Footer
    ctx.fillStyle = textMuted;
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    drawTextVCentered(ctx, 'Capturado en ezegatica.com/patentes', SHARE_CARD_WIDTH / 2, dividerTop + footerH / 2);

    return canvas;
}

/**
 * Render the diplomatic "Wrapped" summary card onto a crisp 2x HTML5 Canvas.
 */
export async function renderWrappedCardToCanvas(stats, achievements = [], { isDark = false, flagImageOverride = undefined } = {}) {
    const bgColor = isDark ? '#0f172a' : '#f0f9ff';
    const cardBg = isDark ? '#1e293b' : '#ffffff';
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? '#38bdf8' : '#0284c7';
    const borderColor = isDark ? '#334155' : '#cbd5e1';

    const topCountry = stats?.topCountries?.[0] || null;
    const topFlag = topCountry ? getFlagForPatente(topCountry.code) : null;
    const flagImg =
        flagImageOverride !== undefined
            ? flagImageOverride
            : (topFlag?.iso2 ? await loadFlagImage(topFlag.iso2) : null);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    const padX = 32;
    const contentW = SHARE_CARD_WIDTH - padX * 2;

    const highlights = [];
    if (topCountry) {
        highlights.push({
            dotColor: '#ef4444',
            flagIso2: topFlag?.iso2 || null,
            label: 'País #1: ',
            value: `${topCountry.shortName} (${topCountry.count})`,
        });
    }
    if (stats?.topMakes?.length > 0) {
        const topMake = stats.topMakes[0];
        highlights.push({
            dotColor: '#38bdf8',
            flagIso2: null,
            label: 'Marca #1: ',
            value: `${topMake.make} (${topMake.count})`,
        });
    }
    if (stats?.maxDistanceKm > 0) {
        highlights.push({
            dotColor: '#10b981',
            flagIso2: null,
            label: 'Distancia máxima: ',
            value: `${stats.maxDistanceKm} km`,
        });
    }
    const unlockedCount = achievements.filter((a) => a.unlocked).length;
    highlights.push({
        dotColor: '#f59e0b',
        flagIso2: null,
        label: 'Logros: ',
        value: `${unlockedCount} / ${achievements.length}`,
    });

    const headerTop = 32;
    const kpiTop = headerTop + 76;
    const kpiH = 88;
    const kpiGap = 12;
    const kpiW = (contentW - kpiGap) / 2;
    const hlTop = kpiTop + kpiH * 2 + kpiGap + 20;
    const hlRowH = 34;
    const hlPadY = 16;
    const hlH = hlPadY * 2 + highlights.length * hlRowH;
    const dividerTop = hlTop + hlH + 22;
    const footerH = 44;
    const totalH = Math.ceil(dividerTop + footerH);

    canvas.width = SHARE_CARD_WIDTH * SHARE_SCALE;
    canvas.height = totalH * SHARE_SCALE;
    ctx.scale(SHARE_SCALE, SHARE_SCALE);

    // Background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, totalH);

    // Header
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `700 12px ${FONT_STACK}`;
    drawTextVCentered(ctx, 'RESUMEN DIPLOMÁTICO', SHARE_CARD_WIDTH / 2, headerTop + 10);

    ctx.fillStyle = textPrimary;
    ctx.font = `800 28px ${FONT_STACK}`;
    drawTextVCentered(ctx, 'Mis Patentes Capturadas', SHARE_CARD_WIDTH / 2, headerTop + 44);

    // 2x2 KPI Grid
    const kpis = [
        { value: String(stats?.totalCaptures || 0), label: 'Capturas', color: accent },
        { value: `${stats?.uniqueCountries || 0}/${stats?.totalCountriesAvailable || 0}`, label: 'Países', color: '#10b981' },
        { value: String(stats?.chiefCount || 0), label: 'Jefes de Misión', color: '#8b5cf6' },
        { value: `${stats?.continentsCovered?.length || 0}/5`, label: 'Continentes', color: '#f59e0b' },
    ];

    kpis.forEach((kpi, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = padX + col * (kpiW + kpiGap);
        const y = kpiTop + row * (kpiH + kpiGap);

        roundRectPath(ctx, x, y, kpiW, kpiH, 12);
        ctx.fillStyle = cardBg;
        ctx.fill();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = kpi.color;
        ctx.font = `800 28px ${FONT_STACK}`;
        drawTextVCentered(ctx, kpi.value, x + kpiW / 2, y + 34);

        ctx.fillStyle = textMuted;
        ctx.font = `500 12px ${FONT_STACK}`;
        drawTextVCentered(ctx, kpi.label, x + kpiW / 2, y + 64);
    });

    // Highlights card
    roundRectPath(ctx, padX, hlTop, contentW, hlH, 12);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    const hlIconW = 24;
    const hlFlagH = 16;
    const hlIconGap = 10;
    ctx.textAlign = 'left';

    highlights.forEach((item, idx) => {
        const centerY = hlTop + hlPadY + idx * hlRowH + hlRowH / 2;
        const iconX = padX + 20;

        if (item.flagIso2) {
            drawFlagOrBadge(ctx, flagImg, item.flagIso2, iconX, centerY, hlIconW, hlFlagH, 2.5, borderColor, textPrimary);
        } else {
            ctx.beginPath();
            ctx.arc(iconX + hlIconW / 2, centerY, 5, 0, Math.PI * 2);
            ctx.fillStyle = item.dotColor;
            ctx.fill();
        }

        const textX = iconX + hlIconW + hlIconGap;
        ctx.font = `500 15px ${FONT_STACK}`;
        ctx.fillStyle = textMuted;
        const labelW = ctx.measureText(item.label).width;
        drawTextVCentered(ctx, item.label, textX, centerY);

        ctx.font = `700 15px ${FONT_STACK}`;
        ctx.fillStyle = textPrimary;
        drawTextVCentered(ctx, item.value, textX + labelW, centerY);
    });

    // Divider & footer
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, dividerTop);
    ctx.lineTo(SHARE_CARD_WIDTH - padX, dividerTop);
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    drawTextVCentered(ctx, 'ezegatica.com/patentes', SHARE_CARD_WIDTH / 2, dividerTop + footerH / 2);

    return canvas;
}

/**
 * Legacy DOM helper kept for compatibility with callers/tests.
 */
export function buildShareCard({ patenteValue, isDark }) {
    const palette = isDark ? PART_COLORS.dark : PART_COLORS.light;
    const cleanPlate = String(patenteValue || 'patente_diplomatica').toUpperCase().trim();
    const flag = getFlagForPatente(cleanPlate);

    const card = document.createElement('div');
    Object.assign(card.style, {
        position: 'absolute',
        left: '-9999px',
        top: '0',
        width: `${SHARE_CARD_WIDTH}px`,
        height: 'auto',
        overflow: 'visible',
    });
    card.textContent = `${flag.shortName} ${cleanPlate} ${getText('vehiculo-dialog')} Categoría Número Código País Uso`;
    if (flag.iso2) {
        const img = document.createElement('img');
        img.src = `https://flagcdn.com/w40/${flag.iso2}.png`;
        img.alt = flag.shortName;
        card.appendChild(img);
    }
    const visualSource = document.getElementById('patente-visual');
    if (visualSource) {
        Array.from(visualSource.querySelectorAll('.patente-part')).forEach((el) => {
            const span = document.createElement('span');
            span.style.backgroundColor = resolvePartColor(el, palette);
            span.textContent = String(el.textContent || '').trim();
            card.appendChild(span);
        });
    }
    return card;
}

/**
 * Legacy DOM helper kept for compatibility with callers/tests.
 */
export function buildWrappedShareCard(stats, achievements = [], { isDark = false } = {}) {
    const unlockedCount = achievements.filter((a) => a.unlocked).length;
    const card = document.createElement('div');
    Object.assign(card.style, {
        position: 'absolute',
        left: '-9999px',
        top: '0',
        width: `${SHARE_CARD_WIDTH}px`,
        height: 'auto',
        overflow: 'visible',
        backgroundColor: isDark ? '#0f172a' : '#f0f9ff',
    });
    const topMake = stats?.topMakes?.[0]?.make || '';
    card.textContent = `Resumen Diplomático ${stats?.totalCaptures || 0} ${topMake} ${unlockedCount} / ${achievements.length}`;
    return card;
}

/**
 * Capture plate detail card via pure Canvas 2D and share via Web Share API or fallback.
 */
async function captureAndShareImage() {
    const shareBtn = document.getElementById('compartir-whatsapp');
    const originalBtnText = shareBtn.textContent;

    try {
        shareBtn.textContent = 'Procesando...';
        shareBtn.disabled = true;

        const isDark = document.documentElement.classList.contains('dark');
        const patenteInput = document.getElementById('patente');
        const patenteValue = patenteInput && patenteInput.value ? patenteInput.value : 'patente_diplomatica';

        const canvas = await renderPlateCardToCanvas({ patenteValue, isDark });
        const imageDataUrl = canvas.toDataURL('image/png');
        const filename = `patente_${patenteValue.replace(/\s+/g, '_')}.png`;
        const messageText = `Detalles de la patente diplomática: ${patenteValue}`;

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
                    title: 'Patente Diplomática',
                    text: messageText,
                    url: window.location.href,
                    files: [imageFile],
                });
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Error sharing:', error);
                    fallbackShare(imageDataUrl, messageText, filename);
                }
            }
        } else {
            fallbackShare(imageDataUrl, messageText, filename);
        }
    } catch (error) {
        console.error('Error capturing image:', error);
        showErrorFn('Ocurrió un error al generar la imagen para compartir.');
    } finally {
        shareBtn.textContent = originalBtnText;
        shareBtn.disabled = false;
    }
}

/**
 * Render and share the diplomatic Wrapped summary card via pure Canvas 2D.
 */
export async function shareWrappedSummary(stats, achievements = []) {
    const notifyError = showErrorFn || showError;
    try {
        const isDark = document.documentElement.classList.contains('dark');
        const canvas = await renderWrappedCardToCanvas(stats, achievements, { isDark });
        const imageDataUrl = canvas.toDataURL('image/png');
        const filename = 'resumen_patentes_diplomaticas.png';
        const messageText = `Mis patentes diplomáticas: ${stats.uniqueCountries} países · ${stats.totalCaptures} capturas · ${stats.chiefCount} Jefes de Misión`;

        const fetchResponse = await fetch(imageDataUrl);
        const blob = await fetchResponse.blob();
        const imageFile = new File([blob], filename, { type: 'image/png' });

        if (navigator.share && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
            try {
                await navigator.share({
                    title: 'Mi Resumen Diplomático',
                    text: messageText,
                    url: window.location.href,
                    files: [imageFile],
                });
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Error sharing wrapped:', error);
                    fallbackShare(imageDataUrl, messageText, filename);
                }
            }
        } else {
            fallbackShare(imageDataUrl, messageText, filename);
        }
    } catch (error) {
        console.error('Error capturing wrapped:', error);
        notifyError('Ocurrió un error al generar la imagen del resumen.');
    }
}

function fallbackShare(imageDataUrl, messageText, filename) {
    const tempLink = document.createElement('a');
    tempLink.href = imageDataUrl;
    tempLink.download = filename;

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    if (isMobile) {
        tempLink.click();
        const encodedMessage = encodeURIComponent(messageText);
        window.open(`https://wa.me/?text=${encodedMessage}`, '_blank', 'noopener,noreferrer');
        showInfoDialogFn(
            'Compartir en WhatsApp',
            '1. La imagen se ha descargado a tu dispositivo.\n' +
            '2. WhatsApp se abrirá en una nueva ventana con el mensaje.\n' +
            '3. En WhatsApp, toca el botón de adjuntar (clip) y selecciona la imagen descargada.\n\n' +
            'La imagen se guardó como: ' + filename
        );
    } else {
        tempLink.click();
        showInfoDialogFn(
            'Imagen generada',
            'La imagen se ha descargado como: ' + filename + '\n\n' +
            'Para compartirla en WhatsApp:\n' +
            '1. Abre WhatsApp Web o la aplicación de WhatsApp\n' +
            '2. Selecciona un chat\n' +
            '3. Adjunta la imagen descargada'
        );
    }
}
