/**
 * On-device Argentine diplomatic license plate detector & OCR scanner.
 * Pipeline:
 *   1. Downscale frame & detect celeste (light blue) rectangular plate region in HSV space.
 *   2. Crop, binarize white text on celeste background -> crisp black-on-white image.
 *   3. Clear connected border noise and normalize height (~120px).
 *   4. Run lazy-loaded Tesseract.js (WASM) with strict alphanumeric whitelist.
 *   5. Apply position-aware OCR correction validated against categories.js & countries.js.
 */
import { categories } from './data/categories.js';
import { countries } from './data/countries.js';

const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const VALID_CATEGORIES = new Set(Object.keys(categories));
const VALID_COUNTRIES = new Set(Object.keys(countries));

let tesseractLoadPromise = null;
let cachedWorker = null;

/**
 * Convert an RGB color (0..255) to HSV (h in 0..360, s/v in 0..1).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {{ h: number, s: number, v: number }}
 */
export function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;

    let h = 0;
    if (delta !== 0) {
        if (max === rn) {
            h = 60 * (((gn - bn) / delta) % 6);
        } else if (max === gn) {
            h = 60 * ((bn - rn) / delta + 2);
        } else {
            h = 60 * ((rn - gn) / delta + 4);
        }
    }
    if (h < 0) h += 360;

    const s = max === 0 ? 0 : delta / max;
    const v = max;
    return { h, s, v };
}

/**
 * Check whether an RGB pixel matches Argentine diplomatic plate celeste background.
 */
export function isCelestePixel(r, g, b) {
    const { h, s, v } = rgbToHsv(r, g, b);
    return h >= 180 && h <= 230 && s >= 0.25 && v >= 0.25;
}

/**
 * Find the most likely celeste rectangular diplomatic license plate region in an ImageData buffer.
 * Uses a connected-component search over a downscaled grid for fast on-device execution.
 * @param {{ data: Uint8ClampedArray }} imageData
 * @param {number} width
 * @param {number} height
 * @returns {{ x: number, y: number, w: number, h: number, score: number } | null}
 */
export function findCelestePlateRegion(imageData, width, height) {
    if (!imageData || !imageData.data || width <= 0 || height <= 0) return null;

    const data = imageData.data;
    const targetMaxDim = 240;
    const step = Math.max(1, Math.floor(Math.max(width, height) / targetMaxDim));
    const gw = Math.ceil(width / step);
    const gh = Math.ceil(height / step);

    const mask = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const py = Math.min(height - 1, gy * step);
        for (let gx = 0; gx < gw; gx++) {
            const px = Math.min(width - 1, gx * step);
            const idx = (py * width + px) * 4;
            if (isCelestePixel(data[idx], data[idx + 1], data[idx + 2])) {
                mask[gy * gw + gx] = 1;
            }
        }
    }

    const visited = new Uint8Array(gw * gh);
    const stack = [];
    let best = null;

    for (let gy = 0; gy < gh; gy++) {
        for (let gx = 0; gx < gw; gx++) {
            const start = gy * gw + gx;
            if (!mask[start] || visited[start]) continue;

            // Flood-fill component
            let minX = gx;
            let maxX = gx;
            let minY = gy;
            let maxY = gy;
            let count = 0;

            visited[start] = 1;
            stack.push(start);

            while (stack.length > 0) {
                const curr = stack.pop();
                const cy = Math.floor(curr / gw);
                const cx = curr - cy * gw;
                count++;

                if (cx < minX) minX = cx;
                if (cx > maxX) maxX = cx;
                if (cy < minY) minY = cy;
                if (cy > maxY) maxY = cy;

                const neighbors = [
                    cx > 0 ? curr - 1 : -1,
                    cx + 1 < gw ? curr + 1 : -1,
                    cy > 0 ? curr - gw : -1,
                    cy + 1 < gh ? curr + gw : -1,
                ];
                for (let i = 0; i < 4; i++) {
                    const n = neighbors[i];
                    if (n >= 0 && mask[n] && !visited[n]) {
                        visited[n] = 1;
                        stack.push(n);
                    }
                }
            }

            const bw = maxX - minX + 1;
            const bh = maxY - minY + 1;
            const area = bw * bh;
            if (bw < 12 || bh < 4 || count < 40) continue;

            const ratio = bw / bh;
            if (ratio < 1.4 || ratio > 4.8) continue;

            const density = count / area;
            // White letters sit inside the celeste plate, so fill density is typically 0.30..0.85
            if (density < 0.25 || density > 0.96) continue;

            // Prefer aspect ratios near ~2.9 (typical inner celeste area) and decent size
            const idealRatio = 2.9;
            const ratioPenalty = Math.abs(ratio - idealRatio) / idealRatio;
            const areaFraction = area / (gw * gh);
            const sizeScore = Math.min(1, areaFraction * 18);
            const score = (1 - Math.min(0.85, ratioPenalty * 0.7)) * (0.4 + 0.6 * density) * (0.3 + 0.7 * sizeScore);

            if (!best || score > best.score) {
                const padX = Math.round(bw * step * 0.06);
                const padY = Math.round(bh * step * 0.12);
                const x = Math.max(0, minX * step - padX);
                const y = Math.max(0, minY * step - padY);
                const x2 = Math.min(width, (maxX + 1) * step + padX);
                const y2 = Math.min(height, (maxY + 1) * step + padY);
                best = { x, y, w: x2 - x, h: y2 - y, score };
            }
        }
    }

    return best;
}

/**
 * Clear white foreground pixels touching the border of a binary mask (1 = ink, 0 = background).
 */
function clearBorderPixels(binary, w, h) {
    const queue = [];
    const seen = new Uint8Array(w * h);

    const pushIfInk = (x, y) => {
        const idx = y * w + x;
        if (binary[idx] === 1 && !seen[idx]) {
            seen[idx] = 1;
            queue.push(idx);
        }
    };

    for (let x = 0; x < w; x++) {
        pushIfInk(x, 0);
        pushIfInk(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
        pushIfInk(0, y);
        pushIfInk(w - 1, y);
    }

    while (queue.length > 0) {
        const curr = queue.pop();
        binary[curr] = 0;
        const y = Math.floor(curr / w);
        const x = curr - y * w;
        if (x > 0) pushIfInk(x - 1, y);
        if (x + 1 < w) pushIfInk(x + 1, y);
        if (y > 0) pushIfInk(x, y - 1);
        if (y + 1 < h) pushIfInk(x, y + 1);
    }
}

/**
 * Crop and preprocess a detected plate region into crisp black-on-white text for OCR.
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {{ x: number, y: number, w: number, h: number } | null} region
 * @returns {HTMLCanvasElement}
 */
export function preprocessPlateCanvas(sourceCanvas, region) {
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;

    // Fallback to centered guide box if HSV detector didn't find a strong region
    const crop = region || {
        x: Math.round(srcW * 0.11),
        y: Math.round(srcH * 0.36),
        w: Math.round(srcW * 0.78),
        h: Math.round(srcH * 0.28),
    };

    const targetHeight = 120;
    const scale = targetHeight / Math.max(1, crop.h);
    const outW = Math.max(120, Math.round(crop.w * scale));
    const outH = targetHeight;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, outW, outH);

    const img = ctx.getImageData(0, 0, outW, outH);
    const data = img.data;
    const total = outW * outH;
    const lum = new Float32Array(total);
    let lumSum = 0;

    for (let i = 0; i < total; i++) {
        const p = i * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        // Emphasize white letters vs celeste background (white has high red & low blue dominance)
        const value = 0.45 * r + 0.35 * g + 0.20 * b;
        lum[i] = value;
        lumSum += value;
    }

    const avgLum = lumSum / Math.max(1, total);
    const threshold = Math.min(220, Math.max(115, avgLum * 1.18));

    // binary: 1 = character ink (white on plate), 0 = background
    const binary = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
        const p = i * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const { s, v } = rgbToHsv(r, g, b);
        const isWhiteText = (s < 0.34 && v > 0.56) || lum[i] > threshold;
        binary[i] = isWhiteText ? 1 : 0;
    }

    clearBorderPixels(binary, outW, outH);

    // Paint black text on clean white background (best polarity for Tesseract)
    for (let i = 0; i < total; i++) {
        const p = i * 4;
        const color = binary[i] === 1 ? 0 : 255;
        data[p] = color;
        data[p + 1] = color;
        data[p + 2] = color;
        data[p + 3] = 255;
    }

    ctx.putImageData(img, 0, 0);

    // Add quiet white margin around the text for better Tesseract segmentation
    const padded = document.createElement('canvas');
    const pad = 16;
    padded.width = outW + pad * 2;
    padded.height = outH + pad * 2;
    const pCtx = padded.getContext('2d');
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(0, 0, padded.width, padded.height);
    pCtx.drawImage(canvas, pad, pad);

    return padded;
}

const DIGIT_MAP = {
    '0': '0', O: '0', Q: '0', D: '0', U: '0', C: '0',
    '1': '1', I: '1', L: '1', T: '1', J: '1',
    '2': '2', Z: '2',
    '3': '3',
    '4': '4', A: '4', H: '4',
    '5': '5', S: '5',
    '6': '6', G: '6',
    '7': '7',
    '8': '8', B: '8',
    '9': '9',
};

const LETTER_MAP = {
    '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '8': 'B',
};

const CATEGORY_CORRECTIONS = {
    D: 'D', O: 'D', '0': 'D', Q: 'D', B: 'D',
    I: 'I', '1': 'I', L: 'I',
    C: 'C', G: 'C', '(': 'C',
    A: 'A', '4': 'A',
    M: 'M', N: 'M', W: 'M',
};

/**
 * Extract and correct a 7-character Argentine diplomatic plate string from noisy OCR text.
 * Validates category (pos 0) against categories.js and country code (pos 4..5) against countries.js.
 * @param {string} rawText
 * @returns {{ plate: string, raw: string, corrected: boolean } | null}
 */
export function correctDiplomaticPlateOCR(rawText) {
    const cleaned = String(rawText || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 7) return null;

    // Collect candidate 7-char windows (prefer exact length 7 first)
    const windows = [];
    for (let i = 0; i <= cleaned.length - 7; i++) {
        windows.push(cleaned.slice(i, i + 7));
    }

    // First pass: exact valid match with no edits
    for (const w of windows) {
        if (
            VALID_CATEGORIES.has(w[0]) &&
            /^\d{3}$/.test(w.slice(1, 4)) &&
            VALID_COUNTRIES.has(w.slice(4, 6)) &&
            /^[A-Z]$/.test(w[6])
        ) {
            return { plate: w, raw: cleaned, corrected: false };
        }
    }

    // Second pass: apply position-aware OCR corrections
    for (const w of windows) {
        const cat = VALID_CATEGORIES.has(w[0]) ? w[0] : (CATEGORY_CORRECTIONS[w[0]] || null);
        if (!cat) continue;

        const d1 = DIGIT_MAP[w[1]];
        const d2 = DIGIT_MAP[w[2]];
        const d3 = DIGIT_MAP[w[3]];
        if (!d1 || !d2 || !d3) continue;

        const l1 = /[A-Z]/.test(w[4]) ? w[4] : (LETTER_MAP[w[4]] || null);
        const l2 = /[A-Z]/.test(w[5]) ? w[5] : (LETTER_MAP[w[5]] || null);
        const l3 = /[A-Z]/.test(w[6]) ? w[6] : (LETTER_MAP[w[6]] || null);
        if (!l1 || !l2 || !l3) continue;

        const candidate = `${cat}${d1}${d2}${d3}${l1}${l2}${l3}`;
        if (VALID_COUNTRIES.has(candidate.slice(4, 6))) {
            return { plate: candidate, raw: cleaned, corrected: candidate !== w };
        }
    }

    return null;
}

/**
 * Lazy-load Tesseract.js from jsDelivr CDN on first scanner use.
 */
async function loadTesseract() {
    if (typeof window !== 'undefined' && window.Tesseract) {
        return window.Tesseract;
    }
    if (!tesseractLoadPromise) {
        tesseractLoadPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = TESSERACT_CDN_URL;
            script.async = true;
            script.onload = () => {
                if (window.Tesseract) resolve(window.Tesseract);
                else reject(new Error('Tesseract.js no se cargó correctamente'));
            };
            script.onerror = () => {
                tesseractLoadPromise = null;
                reject(new Error('No se pudo cargar el motor OCR (revisá tu conexión)'));
            };
            document.head.appendChild(script);
        });
    }
    return tesseractLoadPromise;
}

async function getOcrWorker(onStatus) {
    if (cachedWorker) return cachedWorker;
    if (onStatus) onStatus('Cargando motor OCR (solo la primera vez)...');
    const Tesseract = await loadTesseract();
    const worker = await Tesseract.createWorker('eng');
    await worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
        tessedit_pageseg_mode: '7',
    });
    cachedWorker = worker;
    return worker;
}

/**
 * Run the full detection + OCR pipeline on an HTMLCanvasElement.
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {{ previewCanvas?: HTMLCanvasElement | null, onStatus?: (msg: string) => void }} [options]
 */
async function scanCanvas(sourceCanvas, { previewCanvas = null, onStatus = null } = {}) {
    if (onStatus) onStatus('Buscando patente celeste...');
    const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    const imgData = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const region = findCelestePlateRegion(imgData, sourceCanvas.width, sourceCanvas.height);
    const processed = preprocessPlateCanvas(sourceCanvas, region);

    if (previewCanvas) {
        previewCanvas.width = processed.width;
        previewCanvas.height = processed.height;
        const pCtx = previewCanvas.getContext('2d');
        pCtx.drawImage(processed, 0, 0);
        previewCanvas.classList.remove('hidden');
    }

    const worker = await getOcrWorker(onStatus);
    if (onStatus) onStatus('Leyendo caracteres...');
    const { data } = await worker.recognize(processed);
    const match = correctDiplomaticPlateOCR(data?.text || '');

    return {
        match,
        rawText: String(data?.text || '').trim(),
        regionFound: Boolean(region),
    };
}

/**
 * Initialize the diplomatic plate camera/photo scanner UI.
 * Safe no-op if required DOM elements are absent (e.g. in minimal unit test DOMs).
 * @param {{ onDetected: (plate: string) => void, showErrorFn?: (msg: string) => void }} options
 */
export function initScanner({ onDetected, showErrorFn = () => {} }) {
    const openBtn = document.getElementById('open-scanner-btn');
    const dialog = document.getElementById('scanner-dialog');
    if (!openBtn || !dialog) return;

    const closeBtn = document.getElementById('close-scanner');
    const video = document.getElementById('scanner-video');
    const captureBtn = document.getElementById('scanner-capture-btn');
    const fileInput = document.getElementById('scanner-file-input');
    const statusEl = document.getElementById('scanner-status');
    const previewCanvas = document.getElementById('scanner-preview');
    const cameraWrapper = document.getElementById('scanner-camera-wrapper');

    let stream = null;
    let busy = false;

    const setStatus = (msg) => {
        if (statusEl) statusEl.textContent = msg;
    };

    const stopCamera = () => {
        if (stream) {
            stream.getTracks().forEach((track) => track.stop());
            stream = null;
        }
        if (video) {
            video.srcObject = null;
        }
    };

    const startCamera = async () => {
        if (!video || !navigator.mediaDevices?.getUserMedia) {
            if (cameraWrapper) cameraWrapper.classList.add('hidden');
            setStatus('Cámara no disponible en este navegador. Usá "Subir foto".');
            return;
        }
        try {
            if (cameraWrapper) cameraWrapper.classList.remove('hidden');
            setStatus('Apuntá a la patente celeste dentro del recuadro');
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            video.srcObject = stream;
            await video.play().catch(() => {});
        } catch {
            if (cameraWrapper) cameraWrapper.classList.add('hidden');
            setStatus('No se pudo acceder a la cámara. Podés subir o sacar una foto.');
        }
    };

    const runScanOnCanvas = async (canvas) => {
        if (busy) return;
        busy = true;
        if (captureBtn) captureBtn.disabled = true;

        try {
            const { match, rawText, regionFound } = await scanCanvas(canvas, {
                previewCanvas,
                onStatus: setStatus,
            });

            if (match) {
                setStatus(`Detectada: ${match.plate}`);
                stopCamera();
                dialog.close();
                onDetected(match.plate);
            } else {
                const hint = rawText ? ` (leído: "${rawText}")` : '';
                const regionHint = regionFound ? '' : ' No se encontró un rectángulo celeste claro.';
                setStatus(`No se reconoció una patente válida${hint}.${regionHint} Probá acercándote o con mejor luz.`);
            }
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Error al procesar la imagen');
            showErrorFn(err instanceof Error ? err.message : 'Error al procesar la imagen');
        } finally {
            busy = false;
            if (captureBtn) captureBtn.disabled = false;
        }
    };

    openBtn.addEventListener('click', () => {
        if (previewCanvas) previewCanvas.classList.add('hidden');
        dialog.showModal();
        void startCamera();
    });

    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            dialog.close();
        });
    }

    dialog.addEventListener('close', () => {
        stopCamera();
    });

    if (captureBtn) {
        captureBtn.addEventListener('click', () => {
            if (!video || !video.videoWidth || !video.videoHeight) {
                setStatus('Esperando imagen de la cámara...');
                return;
            }
            const canvas = document.createElement('canvas');
            const maxDim = 1280;
            const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            void runScanOnCanvas(canvas);
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const maxDim = 1280;
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                URL.revokeObjectURL(url);
                void runScanOnCanvas(canvas);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                setStatus('No se pudo leer la imagen seleccionada.');
            };
            img.src = url;
            fileInput.value = '';
        });
    }
}
