/**
 * UI utility functions for the patentes application
 */
import { categories } from './data/categories.js';
import {
    extractCountryCodeFromPatente,
    getFlagForCode,
    getFlagForPatente,
    getFlagIconHtml
} from './data/flags.js';
import { haversineDistanceKm } from './stats.js';

const CARTO_API_KEY = 'cb1_5stf_1_699e8ca9ce780c3fc0887a45';

/**
 * Create a CARTO Basemaps tile layer respecting the current light/dark theme.
 * Uses the domain-restricted public API key (ezegatica.com / eze.net.ar).
 */
function getCartoTileLayer() {
    const isDark = document.documentElement.classList.contains('dark');
    const stylePath = isDark ? 'dark_all' : 'rastertiles/voyager';
    const url = `https://basemaps.cartocdn.com/${stylePath}/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`;

    return L.tileLayer(url, {
        maxZoom: 20,
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
    });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatMessageHtml(message) {
    return escapeHtml(message).replace(/\r?\n/g, '<br>');
}

function formatCaptureDate(dateValue) {
    if (!dateValue) return 'Fecha desconocida';
    return new Date(dateValue).toLocaleString('es-AR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });
}

function computeDynamicMaxZoom(bounds, count) {
    if (count <= 1) return 16;
    const distance = bounds.getSouthWest().distanceTo(bounds.getNorthEast());
    if (distance < 500) return 16;
    if (distance < 1000) return 15;
    if (distance < 3000) return 15;
    if (distance < 10000) return 14;
    if (distance < 50000) return 12;
    if (distance < 200000) return 8;
    if (distance < 1000000) return 5;
    if (distance < 5000000) return 4;
    if (distance < 10000000) return 2;
    return 1;
}

function buildVehicleText(item) {
    const parts = [item?.carMake, item?.carModel].filter(Boolean).map((p) => String(p).trim()).filter(Boolean);
    return parts.join(' ');
}

/**
 * Shows an error dialog with the specified message
 * @param {string} message - Error message to display
 */
function showError(message) {
    const errorDialog = document.getElementById('error-dialog');
    const errorMessage = document.getElementById('error-message');

    if (errorDialog && errorMessage) {
        errorMessage.textContent = message;
        errorDialog.showModal();

        // Add close on outside click if not already added
        if (!errorDialog.dataset.outsideClickHandled) {
            errorDialog.addEventListener('click', (event) => {
                if (event.target === errorDialog) {
                    errorDialog.close();
                }
            });
            errorDialog.dataset.outsideClickHandled = 'true';
        }
    } else {
        // Create a dynamic error dialog if the static one isn't found
        const dialog = document.createElement('dialog');
        dialog.className = 'bg-white dark:bg-gray-800 rounded-lg shadow-xl p-6 max-w-md mx-auto';

        dialog.innerHTML = `
            <h2 class="text-xl font-bold text-red-600 dark:text-red-400 mb-4">Error</h2>
            <p class="text-gray-700 dark:text-gray-300 mb-6">${escapeHtml(message)}</p>
            <div class="flex justify-end">
                <button id="close-error" class="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-md hover:bg-gray-300 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-400">Cerrar</button>
            </div>
        `;

        document.body.appendChild(dialog);
        dialog.showModal();

        dialog.querySelector('#close-error').addEventListener('click', () => {
            dialog.close();
            dialog.remove();
        });

        // Close on click outside
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
                dialog.close();
            }
        });

        // Clean up on close
        dialog.addEventListener('close', () => {
            dialog.remove();
        });
    }
}

/**
 * Shows an information dialog with the specified title and message
 * @param {string} title - Title of the dialog
 * @param {string} message - Message to display
 */
function showInfoDialog(title, message) {
    const dialog = document.createElement('dialog');
    dialog.className = 'bg-white dark:bg-gray-800 rounded-lg shadow-xl p-6 max-w-md mx-auto';

    dialog.innerHTML = `
        <h2 class="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">${escapeHtml(title)}</h2>
        <p class="text-gray-700 dark:text-gray-300 mb-6">${formatMessageHtml(message)}</p>
        <div class="flex justify-end">
            <button id="close-info" class="px-4 py-2 bg-primary-600 dark:bg-primary-700 text-white rounded-md hover:bg-primary-700 dark:hover:bg-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-500">Aceptar</button>
        </div>
    `;

    document.body.appendChild(dialog);
    dialog.showModal();

    dialog.querySelector('#close-info').addEventListener('click', () => {
        dialog.close();
    });

    // Close on click outside
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
            dialog.close();
        }
    });

    // Clean up on close
    dialog.addEventListener('close', () => {
        dialog.remove();
    });
}

/**
 * Shows a confirmation dialog with the specified title and message
 * @param {string} title - Title of the dialog
 * @param {string} message - Message to display
 * @param {Function} onConfirm - Callback function to execute on confirmation
 * @param {Function} [onCancel=null] - Callback function to execute on cancellation
 */
function showConfirmDialog(title, message, onConfirm, onCancel = null) {
    const dialog = document.createElement('dialog');
    dialog.className = 'bg-white dark:bg-gray-800 rounded-lg shadow-xl p-6 max-w-md mx-auto';

    dialog.innerHTML = `
        <h2 class="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">${escapeHtml(title)}</h2>
        <p class="text-gray-700 dark:text-gray-300 mb-6">${formatMessageHtml(message)}</p>
        <div class="flex justify-end gap-2">
            <button id="confirm-action" class="px-4 py-2 bg-red-600 dark:bg-red-700 text-white rounded-md hover:bg-red-700 dark:hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-red-500">Confirmar</button>
            <button id="cancel-action" class="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-md hover:bg-gray-300 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-500">Cancelar</button>
        </div>
    `;

    document.body.appendChild(dialog);
    dialog.showModal();

    dialog.querySelector('#confirm-action').addEventListener('click', () => {
        onConfirm();
        dialog.close();
    });

    dialog.querySelector('#cancel-action').addEventListener('click', () => {
        if (onCancel) onCancel();
        dialog.close();
    });

    // Close on click outside
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
            if (onCancel) onCancel();
            dialog.close();
        }
    });

    // Clean up on close
    dialog.addEventListener('close', () => {
        dialog.remove();
    });
}

/**
 * Shows a map dialog with the location(s) of a license plate
 * @param {Array} locations - Array of location objects with lat, lon and date properties 
 * @param {string} patente - License plate number
 */
function showMap(locations, patente) {
    const dialog = document.getElementById('map-dialog');
    const container = document.getElementById('map-container');
    const title = document.getElementById('map-title');

    // Update title with location count
    title.textContent = `${patente} - ${locations.length} ubicación(es)`;

    // Clear previous contents and create a new map container
    container.innerHTML = '';
    const mapDiv = document.createElement('div');
    mapDiv.id = 'leaflet-map';
    mapDiv.style.width = '100%';
    mapDiv.style.height = '100%';
    container.appendChild(mapDiv);

    // Initialize Leaflet map
    const map = L.map('leaflet-map');

    // Use CARTO Basemaps (light/dark aware) to avoid OSM 403 blocks
    getCartoTileLayer().addTo(map);

    // Create bounds to fit all markers
    const bounds = L.latLngBounds();
    const flag = getFlagForPatente(patente);

    // Add markers to the map
    locations.forEach((loc, index) => {
        const latlng = L.latLng(loc.lat, loc.lon);
        bounds.extend(latlng);
        const captureDate = formatCaptureDate(loc.date);
        const vehicle = buildVehicleText(loc);
        const vehicleLine = vehicle ? `<br>🚗 ${escapeHtml(vehicle)}` : '';

        L.marker([loc.lat, loc.lon])
            .addTo(map)
            .bindPopup(`${escapeHtml(flag.emoji)} #${index + 1} - Capturado: ${escapeHtml(captureDate)}${vehicleLine}`);
    });

    // If the same plate was seen multiple times, draw a dashed trajectory line & show total distance
    if (locations.length > 1) {
        const sorted = [...locations].sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));
        let totalKm = 0;
        for (let i = 1; i < sorted.length; i++) {
            const d = haversineDistanceKm(sorted[i - 1].lat, sorted[i - 1].lon, sorted[i].lat, sorted[i].lon);
            if (d !== null) totalKm += d;
        }
        if (typeof L.polyline === 'function') {
            L.polyline(
                sorted.map((loc) => [loc.lat, loc.lon]),
                { color: '#2563eb', weight: 3, dashArray: '6, 8', opacity: 0.75 }
            ).addTo(map);
        }
        if (totalKm >= 0.05) {
            title.textContent = `${patente} - ${locations.length} ubicaciones (${totalKm.toFixed(1)} km)`;
        }
    }

    // Calculate dynamic maxZoom based on the distance between points
    const dynamicMaxZoom = computeDynamicMaxZoom(bounds, locations.length);

    // Fit the map to the computed bounds with padding
    map.fitBounds(bounds, { padding: [100, 100], maxZoom: dynamicMaxZoom });

    // Ensure proper rendering after dialog opens
    setTimeout(() => {
        map.invalidateSize();
    }, 100);

    // Show dialog and clean up map on dialog close
    dialog.showModal();
    const closeHandler = () => {
        map.remove();
        dialog.removeEventListener('close', closeHandler);
    };
    dialog.addEventListener('close', closeHandler);
}

/**
 * Shows a map dialog displaying ALL captured license plates with country flag markers.
 * @param {Array} patentes - Captured plate objects
 */
function showAllCapturedMap(patentes) {
    const valid = (Array.isArray(patentes) ? patentes : []).filter(
        (item) => Number.isFinite(Number(item?.lat)) && Number.isFinite(Number(item?.lon))
    );

    if (valid.length === 0) {
        showInfoDialog('Sin ubicaciones', 'No hay patentes capturadas con coordenadas válidas para mostrar en el mapa.');
        return;
    }

    const dialog = document.getElementById('map-dialog');
    const container = document.getElementById('map-container');
    const title = document.getElementById('map-title');

    title.textContent = `Mapa de patentes capturadas (${valid.length})`;

    container.innerHTML = '';
    const mapDiv = document.createElement('div');
    mapDiv.id = 'leaflet-map';
    mapDiv.style.width = '100%';
    mapDiv.style.height = '100%';
    if (typeof mapDiv.addEventListener === 'function') {
        mapDiv.addEventListener('error', (event) => {
            const target = event.target;
            if (target && target.tagName === 'IMG' && target.dataset?.fallbackEmoji) {
                const fallback = document.createElement('span');
                fallback.className = 'flag-marker-emoji';
                fallback.textContent = target.dataset.fallbackEmoji;
                target.replaceWith(fallback);
            }
        }, true);
    }
    container.appendChild(mapDiv);

    const map = L.map('leaflet-map');
    getCartoTileLayer().addTo(map);

    const bounds = L.latLngBounds();

    valid.forEach((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        const latlng = L.latLng(lat, lon);
        bounds.extend(latlng);

        const patenteCode = String(item.patente || '').toUpperCase();
        const countryCode = extractCountryCodeFromPatente(patenteCode);
        const flag = getFlagForCode(countryCode);
        const flagHtml = getFlagIconHtml(countryCode);
        const categoryChar = patenteCode.length === 7 ? patenteCode.charAt(0) : null;
        const categoryName = categoryChar ? categories[categoryChar] : null;
        const captureDate = formatCaptureDate(item.date);
        const vehicle = buildVehicleText(item);

        const markerOptions = typeof L.divIcon === 'function'
            ? {
                icon: L.divIcon({
                    className: 'flag-map-marker-wrapper',
                    html: `<div class="flag-map-marker" title="${escapeHtml(patenteCode)} - ${escapeHtml(flag.shortName)}">${flagHtml}</div>`,
                    iconSize: [34, 34],
                    iconAnchor: [17, 17],
                    popupAnchor: [0, -18]
                })
            }
            : undefined;

        const popupLines = [
            `<div style="min-width:160px;line-height:1.4">`,
            `<strong>${escapeHtml(flag.emoji)} ${escapeHtml(flag.shortName)}</strong><br>`,
            `<span style="font-family:monospace;font-weight:700">${escapeHtml(patenteCode)}</span>`,
            categoryName ? `<br><span style="font-size:12px;opacity:0.85">${escapeHtml(categoryName)}</span>` : '',
            `<br><span style="font-size:12px">📅 ${escapeHtml(captureDate)}</span>`,
            vehicle ? `<br><span style="font-size:12px">🚗 ${escapeHtml(vehicle)}</span>` : '',
            `</div>`
        ].join('');

        L.marker([lat, lon], markerOptions)
            .addTo(map)
            .bindPopup(popupLines);
    });

    const dynamicMaxZoom = computeDynamicMaxZoom(bounds, valid.length);
    map.fitBounds(bounds, { padding: [60, 60], maxZoom: dynamicMaxZoom });

    setTimeout(() => {
        map.invalidateSize();
    }, 100);

    dialog.showModal();
    const closeHandler = () => {
        map.remove();
        dialog.removeEventListener('close', closeHandler);
    };
    dialog.addEventListener('close', closeHandler);
}

/**
 * Updates the UI to reflect the current theme
 */
function setupThemeToggle() {
    const themeToggleBtn = document.getElementById('theme-toggle');

    // Check for saved theme preference
    const savedTheme = localStorage.getItem('theme');

    if (savedTheme === 'dark') {
        document.documentElement.classList.add('dark');
    } else if (savedTheme === 'light') {
        document.documentElement.classList.remove('dark');
    } else {
        // If no theme is saved, default to light
        document.documentElement.classList.remove('dark');
        localStorage.setItem('theme', 'light');
    }

    // Toggle theme when button is clicked
    themeToggleBtn.addEventListener('click', function () {
        const isDarkMode = document.documentElement.classList.contains('dark');
        if (isDarkMode) {
            document.documentElement.classList.remove('dark');
            localStorage.setItem('theme', 'light');
        } else {
            document.documentElement.classList.add('dark');
            localStorage.setItem('theme', 'dark');
        }
    });
}

/**
 * Show a non-blocking toast notification at the bottom of the screen.
 * @param {string} message
 * @param {number} [durationMs=3800]
 */
function showToast(message, durationMs = 3800) {
    if (!document.body) return;
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[92vw] max-w-sm pointer-events-none';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = 'bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-sm font-medium px-4 py-2.5 rounded-lg shadow-lg text-center transition-opacity duration-300 pointer-events-auto';
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 300);
    }, durationMs);
}

export { setupThemeToggle, showError, showInfoDialog, showConfirmDialog, showMap, showAllCapturedMap, getCartoTileLayer, showToast };
