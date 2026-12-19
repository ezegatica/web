import { getFlagForPatente } from './data/flags.js';
import { showError, showInfoDialog } from './ui.js';

let showErrorFn;
let showInfoDialogFn;

const SHARE_CARD_WIDTH = 540;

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

    // Add handler for WhatsApp sharing button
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
 * Build a self-contained, inline-styled card for html2canvas capture.
 * Avoids off-screen position:fixed issues, scroll offsets, Tailwind sm: breakpoints,
 * fixed-height overflow clipping, and flex baseline shifts inside html2canvas.
 * @param {{ patenteValue: string, isDark: boolean }} options
 * @returns {HTMLDivElement}
 */
export function buildShareCard({ patenteValue, isDark }) {
    const palette = isDark ? PART_COLORS.dark : PART_COLORS.light;
    const bgColor = isDark ? '#1f2937' : '#ffffff';
    const cardBg = isDark ? '#374151' : '#f3f4f6';
    const textPrimary = isDark ? '#f3f4f6' : '#111827';
    const textMuted = isDark ? '#9ca3af' : '#4b5563';
    const accent = isDark ? '#93c5fd' : '#1d4ed8';
    const borderColor = isDark ? '#4b5563' : '#e5e7eb';

    const cleanPlate = String(patenteValue || 'patente_diplomatica').toUpperCase().trim();
    const flag = getFlagForPatente(cleanPlate);

    const card = document.createElement('div');
    Object.assign(card.style, {
        position: 'absolute',
        left: '-9999px',
        top: '0',
        width: `${SHARE_CARD_WIDTH}px`,
        height: 'auto',
        padding: '28px',
        backgroundColor: bgColor,
        color: textPrimary,
        borderRadius: '16px',
        boxSizing: 'border-box',
        overflow: 'visible',
        fontFamily: "Arial, Helvetica, sans-serif",
        lineHeight: '1.4',
    });

    // Header
    const header = document.createElement('div');
    Object.assign(header.style, {
        textAlign: 'center',
        marginBottom: '20px',
    });

    const subtitle = document.createElement('div');
    Object.assign(subtitle.style, {
        fontSize: '13px',
        fontWeight: '600',
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: accent,
        marginBottom: '4px',
    });
    subtitle.textContent = 'Patente Diplomática';

    const title = document.createElement('div');
    Object.assign(title.style, {
        fontSize: '28px',
        fontWeight: '700',
        color: textPrimary,
        letterSpacing: '0.04em',
        lineHeight: '36px',
        wordBreak: 'break-word',
        textAlign: 'center',
    });

    if (flag.iso2) {
        const flagTable = document.createElement('table');
        Object.assign(flagTable.style, {
            margin: '0 auto',
            borderCollapse: 'collapse',
        });
        const flagTr = document.createElement('tr');
        const flagTd = document.createElement('td');
        Object.assign(flagTd.style, {
            padding: '0 10px 0 0',
            verticalAlign: 'middle',
            lineHeight: '0',
        });
        const flagImg = document.createElement('img');
        flagImg.src = `https://flagcdn.com/w40/${flag.iso2}.png`;
        flagImg.alt = flag.shortName;
        flagImg.crossOrigin = 'anonymous';
        Object.assign(flagImg.style, {
            display: 'block',
            width: '32px',
            height: '22px',
            borderRadius: '3px',
            objectFit: 'cover',
        });
        flagTd.appendChild(flagImg);

        const textTd = document.createElement('td');
        Object.assign(textTd.style, {
            padding: '0',
            verticalAlign: 'middle',
            fontSize: '28px',
            fontWeight: '700',
            color: textPrimary,
            letterSpacing: '0.04em',
            lineHeight: '36px',
        });
        textTd.textContent = cleanPlate;
        flagTr.appendChild(flagTd);
        flagTr.appendChild(textTd);
        flagTable.appendChild(flagTr);
        title.appendChild(flagTable);
    } else {
        title.textContent = flag.emoji ? `${flag.emoji} ${cleanPlate}` : cleanPlate;
    }

    header.appendChild(subtitle);
    header.appendChild(title);
    card.appendChild(header);

    // Visual decomposition block (if present in the detail dialog)
    const visualSource = document.getElementById('patente-visual');
    const sourceParts = visualSource ? Array.from(visualSource.querySelectorAll('.patente-part')) : [];

    if (sourceParts.length > 0) {
        const decompBox = document.createElement('div');
        Object.assign(decompBox.style, {
            backgroundColor: cardBg,
            borderRadius: '12px',
            padding: '20px 16px 16px 16px',
            marginBottom: '20px',
            textAlign: 'center',
        });

        // Use a table with height === lineHeight so html2canvas centers text vertically without baseline shift
        const partsTable = document.createElement('table');
        Object.assign(partsTable.style, {
            margin: '0 auto 16px auto',
            borderCollapse: 'separate',
            borderSpacing: '8px 0',
        });
        const partsTr = document.createElement('tr');

        sourceParts.forEach((partEl) => {
            const td = document.createElement('td');
            Object.assign(td.style, {
                backgroundColor: resolvePartColor(partEl, palette),
                color: '#ffffff',
                fontSize: '22px',
                fontWeight: '700',
                lineHeight: '48px',
                height: '48px',
                padding: '0 18px',
                borderRadius: '8px',
                letterSpacing: '0.04em',
                textAlign: 'center',
                verticalAlign: 'middle',
                whiteSpace: 'nowrap',
            });
            td.textContent = String(partEl.textContent || '').trim();
            partsTr.appendChild(td);
        });

        partsTable.appendChild(partsTr);
        decompBox.appendChild(partsTable);

        // Fixed 4-column legend table with nested dot/text cells so html2canvas aligns them exactly
        const legendTable = document.createElement('table');
        Object.assign(legendTable.style, {
            width: '100%',
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
        });
        const tr = document.createElement('tr');
        const legendItems = [
            { label: 'Categoría', color: palette.categoria },
            { label: 'Número', color: palette.numero },
            { label: 'Código País', color: palette.pais },
            { label: 'Uso', color: palette.uso },
        ];
        legendItems.forEach(({ label, color }) => {
            const td = document.createElement('td');
            Object.assign(td.style, {
                textAlign: 'center',
                padding: '2px 2px',
                verticalAlign: 'middle',
            });

            const inner = document.createElement('table');
            Object.assign(inner.style, {
                margin: '0 auto',
                borderCollapse: 'collapse',
            });
            const innerTr = document.createElement('tr');

            const dotTd = document.createElement('td');
            Object.assign(dotTd.style, {
                padding: '0 6px 0 0',
                verticalAlign: 'middle',
                lineHeight: '0',
            });
            const dot = document.createElement('div');
            Object.assign(dot.style, {
                width: '10px',
                height: '10px',
                borderRadius: '3px',
                backgroundColor: color,
            });
            dotTd.appendChild(dot);

            const labelTd = document.createElement('td');
            Object.assign(labelTd.style, {
                padding: '0',
                verticalAlign: 'middle',
                fontSize: '12px',
                lineHeight: '16px',
                height: '16px',
                color: textMuted,
                whiteSpace: 'nowrap',
            });
            labelTd.textContent = label;

            innerTr.appendChild(dotTd);
            innerTr.appendChild(labelTd);
            inner.appendChild(innerTr);
            td.appendChild(inner);
            tr.appendChild(td);
        });
        legendTable.appendChild(tr);
        decompBox.appendChild(legendTable);

        card.appendChild(decompBox);
    }

    // Detail rows
    const detailsBox = document.createElement('div');
    Object.assign(detailsBox.style, {
        marginBottom: '20px',
    });

    const addDetailRow = (label, value, { isSmall = false } = {}) => {
        if (!value) return;
        const row = document.createElement('div');
        Object.assign(row.style, {
            fontSize: isSmall ? '14px' : '16px',
            color: isSmall ? textMuted : textPrimary,
            marginBottom: '10px',
            wordBreak: 'break-word',
            lineHeight: '1.45',
        });
        if (label) {
            const labelSpan = document.createElement('span');
            Object.assign(labelSpan.style, {
                fontWeight: '600',
                color: textMuted,
            });
            labelSpan.textContent = label;
            row.appendChild(labelSpan);
        }
        const valueSpan = document.createElement('span');
        valueSpan.style.fontWeight = isSmall ? '400' : '700';
        valueSpan.textContent = value;
        row.appendChild(valueSpan);
        detailsBox.appendChild(row);
    };

    const catCode = getText('categoria-traduccion-dialog');
    const catValue = getText('categoria-dialog');
    if (catValue) {
        addDetailRow(catCode ? `${catCode} ` : 'Categoría: ', catValue);
    }

    const countryCode = getText('codigo-dialog');
    const countryValue = getText('traduccion-dialog');
    if (countryValue) {
        addDetailRow(countryCode ? `${countryCode} ` : '', countryValue);
    }

    const usoJefe = getText('uso-jefe-dialog');
    if (usoJefe) {
        addDetailRow('', usoJefe, { isSmall: true });
    }

    const vehiculoValue = getText('vehiculo-dialog');
    if (vehiculoValue) {
        addDetailRow('🚗 Vehículo: ', vehiculoValue);
    }

    if (detailsBox.childNodes.length > 0) {
        card.appendChild(detailsBox);
    }

    // Footer credits
    const footer = document.createElement('div');
    Object.assign(footer.style, {
        fontSize: '12px',
        textAlign: 'center',
        color: textMuted,
        paddingTop: '12px',
        borderTop: `1px solid ${borderColor}`,
    });
    footer.textContent = 'Capturado en ezegatica.com/patentes';
    card.appendChild(footer);

    return card;
}

/**
 * Capture dialog content as an image and share via WhatsApp
 */
async function captureAndShareImage() {
    const shareBtn = document.getElementById('compartir-whatsapp');
    const originalBtnText = shareBtn.innerHTML;
    let tempCard = null;

    try {
        // Show loading state
        shareBtn.innerHTML = 'Procesando...';
        shareBtn.disabled = true;

        const isDark = document.documentElement.classList.contains('dark');
        const bgColor = isDark ? '#1f2937' : '#ffffff';

        // Get the patente value
        const patenteInput = document.getElementById('patente');
        const patenteValue = patenteInput && patenteInput.value ? patenteInput.value : 'patente_diplomatica';

        // Build self-contained share card off-screen at top: 0
        tempCard = buildShareCard({ patenteValue, isDark });
        document.body.appendChild(tempCard);

        // Reading scrollHeight/offsetHeight forces synchronous layout reflow
        const measuredHeight = Math.ceil(tempCard.scrollHeight || tempCard.offsetHeight || 0);
        const cardHeight = measuredHeight > 0 ? measuredHeight : 500;

        // Capture with explicit bounds and zero scroll offsets to avoid shifted/clipped output
        const canvas = await html2canvas(tempCard, {
            backgroundColor: bgColor,
            width: SHARE_CARD_WIDTH,
            height: cardHeight,
            windowWidth: SHARE_CARD_WIDTH,
            windowHeight: cardHeight,
            scrollX: 0,
            scrollY: 0,
            x: 0,
            y: 0,
            scale: 2,
            logging: false,
            useCORS: true,
        });

        // Convert the canvas to a data URL and then to a blob
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.92);

        // Create a filename for the image
        const filename = `patente_${patenteValue.replace(/\s+/g, '_')}.jpg`;

        // Message text
        const messageText = `Detalles de la patente diplomática: ${patenteValue}`;

        // Convert data URL to Blob
        const fetchResponse = await fetch(imageDataUrl);
        const blob = await fetchResponse.blob();

        // Create a file from the blob
        const imageFile = new File([blob], filename, { type: 'image/jpeg' });

        if (window.devMode) {
            // Open the image in a new tab
            const imageWindow = window.open('', '_blank');
            imageWindow.document.write(`<img src="${imageDataUrl}" alt="Patente Diplomática" />`);
        } else {
            // Check if Web Share API is supported and can share files
            if (navigator.share && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
                try {
                    await navigator.share({
                        title: 'Patente Diplomática',
                        text: messageText,
                        url: window.location.href,
                        files: [imageFile]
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
        }
    } catch (error) {
        console.error('Error capturing image:', error);
        showErrorFn('Ocurrió un error al generar la imagen para compartir.');
    } finally {
        if (tempCard && tempCard.parentNode) {
            tempCard.parentNode.removeChild(tempCard);
        }
        shareBtn.innerHTML = originalBtnText;
        shareBtn.disabled = false;
    }
}

/**
 * Fallback sharing method when Web Share API is not available or fails
 * @param {string} imageDataUrl - Data URL of the image
 * @param {string} messageText - Message text to share
 * @param {string} filename - Filename for downloading
 */
function fallbackShare(imageDataUrl, messageText, filename) {
    const tempLink = document.createElement('a');
    tempLink.href = imageDataUrl;
    tempLink.download = filename;

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    if (isMobile) {
        tempLink.click();

        const encodedMessage = encodeURIComponent(messageText);
        window.open(`https://wa.me/?text=${encodedMessage}`, '_blank');

        showInfoDialogFn("Compartir en WhatsApp",
            "1. La imagen se ha descargado a tu dispositivo.<br>" +
            "2. WhatsApp se abrirá en una nueva ventana con el mensaje.<br>" +
            "3. En WhatsApp, toca el botón de adjuntar (clip) y selecciona la imagen descargada.<br><br>" +
            "La imagen se guardó como: " + filename);
    } else {
        tempLink.click();

        showInfoDialogFn("Imagen generada",
            "La imagen se ha descargado como: " + filename + "<br><br>" +
            "Para compartirla en WhatsApp:<br>" +
            "1. Abre WhatsApp Web o la aplicación de WhatsApp<br>" +
            "2. Selecciona un chat<br>" +
            "3. Adjunta la imagen descargada");
    }
}

/**
 * Build a self-contained "Wrapped" summary card for html2canvas capture.
 * @param {Object} stats - Output of computeStats()
 * @param {Array} achievements - Output of computeAchievements()
 * @param {{ isDark?: boolean }} [options]
 * @returns {HTMLDivElement}
 */
export function buildWrappedShareCard(stats, achievements = [], { isDark = false } = {}) {
    const bgColor = isDark ? '#0f172a' : '#f0f9ff';
    const cardBg = isDark ? '#1e293b' : '#ffffff';
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? '#38bdf8' : '#0284c7';
    const borderColor = isDark ? '#334155' : '#bae6fd';

    const card = document.createElement('div');
    Object.assign(card.style, {
        position: 'absolute',
        left: '-9999px',
        top: '0',
        width: `${SHARE_CARD_WIDTH}px`,
        height: 'auto',
        padding: '32px',
        backgroundColor: bgColor,
        color: textPrimary,
        borderRadius: '18px',
        boxSizing: 'border-box',
        overflow: 'visible',
        fontFamily: "Arial, Helvetica, sans-serif",
        lineHeight: '1.4',
    });

    const header = document.createElement('div');
    Object.assign(header.style, { textAlign: 'center', marginBottom: '22px' });

    const kicker = document.createElement('div');
    Object.assign(kicker.style, {
        fontSize: '12px',
        fontWeight: '700',
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        color: accent,
        marginBottom: '6px',
    });
    kicker.textContent = 'Resumen Diplomático';

    const heading = document.createElement('div');
    Object.assign(heading.style, {
        fontSize: '28px',
        fontWeight: '800',
        color: textPrimary,
    });
    heading.textContent = 'Mis Patentes Capturadas';

    header.appendChild(kicker);
    header.appendChild(heading);
    card.appendChild(header);

    // 2x2 KPI table (aligned reliably in html2canvas)
    const kpiTable = document.createElement('table');
    Object.assign(kpiTable.style, {
        width: '100%',
        borderCollapse: 'separate',
        borderSpacing: '10px',
        marginBottom: '16px',
        tableLayout: 'fixed',
    });
    const kpis = [
        [
            { value: String(stats.totalCaptures || 0), label: 'Capturas', color: accent },
            { value: `${stats.uniqueCountries || 0}/${stats.totalCountriesAvailable || 0}`, label: 'Países', color: '#10b981' },
        ],
        [
            { value: String(stats.chiefCount || 0), label: 'Jefes de Misión', color: '#8b5cf6' },
            { value: `${stats.continentsCovered?.length || 0}/5`, label: 'Continentes', color: '#f59e0b' },
        ],
    ];
    kpis.forEach((rowItems) => {
        const tr = document.createElement('tr');
        rowItems.forEach(({ value, label, color }) => {
            const td = document.createElement('td');
            Object.assign(td.style, {
                backgroundColor: cardBg,
                border: `1px solid ${borderColor}`,
                borderRadius: '12px',
                padding: '14px',
                textAlign: 'center',
            });
            const v = document.createElement('div');
            Object.assign(v.style, { fontSize: '26px', fontWeight: '800', color });
            v.textContent = value;
            const l = document.createElement('div');
            Object.assign(l.style, { fontSize: '12px', color: textMuted, marginTop: '2px' });
            l.textContent = label;
            td.appendChild(v);
            td.appendChild(l);
            tr.appendChild(td);
        });
        kpiTable.appendChild(tr);
    });
    card.appendChild(kpiTable);

    // Highlights box
    const highlights = document.createElement('div');
    Object.assign(highlights.style, {
        backgroundColor: cardBg,
        border: `1px solid ${borderColor}`,
        borderRadius: '12px',
        padding: '16px',
        marginBottom: '18px',
        fontSize: '14px',
    });

    const addLine = (prefix, label, value, flagIso2 = null) => {
        const row = document.createElement('div');
        Object.assign(row.style, { marginBottom: '8px', wordBreak: 'break-word', lineHeight: '20px' });
        if (flagIso2) {
            const img = document.createElement('img');
            img.src = `https://flagcdn.com/w40/${flagIso2}.png`;
            img.alt = value;
            img.crossOrigin = 'anonymous';
            Object.assign(img.style, {
                display: 'inline-block',
                width: '20px',
                height: '14px',
                borderRadius: '2px',
                objectFit: 'cover',
                marginRight: '6px',
                verticalAlign: '-2px',
            });
            row.appendChild(img);
        }
        const lbl = document.createElement('span');
        lbl.style.color = textMuted;
        lbl.textContent = flagIso2 ? `${label}: ` : `${prefix} ${label}: `;
        const val = document.createElement('span');
        val.style.fontWeight = '700';
        val.textContent = value;
        row.appendChild(lbl);
        row.appendChild(val);
        highlights.appendChild(row);
    };

    if (stats.topCountries && stats.topCountries.length > 0) {
        const top = stats.topCountries[0];
        const topFlag = getFlagForPatente(top.code);
        addLine(top.emoji, 'País #1', `${top.shortName} (${top.count})`, topFlag.iso2);
    }
    if (stats.topMakes && stats.topMakes.length > 0) {
        const topMake = stats.topMakes[0];
        addLine('🚗', 'Marca #1', `${topMake.make} (${topMake.count})`);
    }
    if (stats.maxDistanceKm > 0) {
        addLine('📍', 'Distancia máxima', `${stats.maxDistanceKm} km`);
    }
    const unlockedCount = achievements.filter((a) => a.unlocked).length;
    addLine('🏆', 'Logros', `${unlockedCount} / ${achievements.length}`);

    card.appendChild(highlights);

    const footer = document.createElement('div');
    Object.assign(footer.style, {
        fontSize: '12px',
        textAlign: 'center',
        color: textMuted,
        paddingTop: '12px',
        borderTop: `1px solid ${borderColor}`,
    });
    footer.textContent = 'ezegatica.com/patentes';
    card.appendChild(footer);

    return card;
}

/**
 * Render and share the diplomatic Wrapped summary card as a JPEG image.
 * @param {Object} stats
 * @param {Array} achievements
 */
export async function shareWrappedSummary(stats, achievements = []) {
    const notifyError = showErrorFn || showError;
    let tempCard = null;
    try {
        const isDark = document.documentElement.classList.contains('dark');
        const bgColor = isDark ? '#0f172a' : '#f0f9ff';

        tempCard = buildWrappedShareCard(stats, achievements, { isDark });
        document.body.appendChild(tempCard);

        const measuredHeight = Math.ceil(tempCard.scrollHeight || tempCard.offsetHeight || 0);
        const cardHeight = measuredHeight > 0 ? measuredHeight : 520;

        const canvas = await html2canvas(tempCard, {
            backgroundColor: bgColor,
            width: SHARE_CARD_WIDTH,
            height: cardHeight,
            windowWidth: SHARE_CARD_WIDTH,
            windowHeight: cardHeight,
            scrollX: 0,
            scrollY: 0,
            x: 0,
            y: 0,
            scale: 2,
            logging: false,
            useCORS: true,
        });

        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const filename = 'resumen_patentes_diplomaticas.jpg';
        const messageText = `Mis patentes diplomáticas: ${stats.uniqueCountries} países · ${stats.totalCaptures} capturas · ${stats.chiefCount} Jefes de Misión`;

        const fetchResponse = await fetch(imageDataUrl);
        const blob = await fetchResponse.blob();
        const imageFile = new File([blob], filename, { type: 'image/jpeg' });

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
    } finally {
        if (tempCard && tempCard.parentNode) {
            tempCard.parentNode.removeChild(tempCard);
        }
    }
}
