import { countries } from './data/countries.js';
import { categories } from './data/categories.js';
import { getFlagForPatente } from './data/flags.js';
import { getCarMakes, getModelsForMake } from './data/cars.js';
import { showError, showInfoDialog, showConfirmDialog, showMap, showAllCapturedMap, setupThemeToggle } from './ui.js';
import { initShare } from './share.js';
import { initScanner } from './scanner.js';
import { initSync, isCloudSyncActive, normalizePatenteItem, recordTombstones, scheduleSync } from './sync.js';

function escapeHtmlAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function populateCarMakesDatalist() {
    const datalist = document.getElementById('car-makes-list');
    if (!datalist) return;
    datalist.innerHTML = '';
    getCarMakes().forEach((make) => {
        const opt = document.createElement('option');
        opt.value = make;
        datalist.appendChild(opt);
    });
}

function populateCarModelsDatalist(make) {
    const datalist = document.getElementById('car-models-list');
    if (!datalist) return;
    datalist.innerHTML = '';
    getModelsForMake(make).forEach((model) => {
        const opt = document.createElement('option');
        opt.value = model;
        datalist.appendChild(opt);
    });
}

function setupCarPromptHandlers() {
    populateCarMakesDatalist();

    const makeInput = document.getElementById('car-make-input');
    const formMakeInput = document.getElementById('form-car-make');
    if (makeInput) {
        const updateModels = () => populateCarModelsDatalist(makeInput.value);
        makeInput.addEventListener('input', updateModels);
        makeInput.addEventListener('change', updateModels);
    }
    if (formMakeInput) {
        const updateModels = () => populateCarModelsDatalist(formMakeInput.value);
        formMakeInput.addEventListener('input', updateModels);
        formMakeInput.addEventListener('change', updateModels);
    }

    const carForm = document.getElementById('car-prompt-form');
    const carDialog = document.getElementById('car-prompt-dialog');
    const skipBtn = document.getElementById('skip-car-prompt');

    if (skipBtn && carDialog) {
        skipBtn.addEventListener('click', () => {
            carDialog.close();
        });
    }

    if (carForm && carDialog) {
        carForm.addEventListener('submit', (event) => {
            event.preventDefault();
            const targetId = carForm.dataset.itemId;
            const carMake = (document.getElementById('car-make-input')?.value || '').trim().slice(0, 80) || null;
            const carModel = (document.getElementById('car-model-input')?.value || '').trim().slice(0, 80) || null;

            if (targetId && (carMake || carModel)) {
                const patentes = JSON.parse(localStorage.getItem('patentes')) || [];
                const idx = patentes.findIndex((item) => item.id === targetId);
                if (idx !== -1) {
                    patentes[idx] = normalizePatenteItem({
                        ...patentes[idx],
                        carMake,
                        carModel,
                        updatedAt: new Date().toISOString()
                    });
                    localStorage.setItem('patentes', JSON.stringify(patentes));
                    scheduleSync();
                    actualizarLista();
                }
            }

            carDialog.close();
        });
    }
}

function openCarPromptDialog(item) {
    const carDialog = document.getElementById('car-prompt-dialog');
    const carForm = document.getElementById('car-prompt-form');
    const subtitle = document.getElementById('car-prompt-subtitle');
    const makeInput = document.getElementById('car-make-input');
    const modelInput = document.getElementById('car-model-input');

    if (!carDialog || !carForm) {
        showInfoDialog("Éxito", "Patente capturada con éxito");
        return;
    }

    carForm.dataset.itemId = item.id || '';
    if (subtitle) {
        subtitle.textContent = `✓ Patente ${item.patente} capturada. ¿Querés sumar marca y modelo del auto?`;
    }
    if (makeInput) makeInput.value = '';
    if (modelInput) modelInput.value = '';
    populateCarModelsDatalist('');

    carDialog.showModal();
}

// State variables
let devMode = false;
let devModeClicks = 0;

/**
 * Initialize the application when DOM is ready
 */
export function initApp() {
    // Setup event listeners
    setupFormHandlers();
    setupDialogHandlers();
    setupCarPromptHandlers();
    setupDevModeHandlers();
    setupThemeToggle();

    // Check for dev mode in URL
    checkDevModeInUrl();

    // Process URL parameters (e.g., pre-filled patente)
    processUrlParams();

    // Update the list of captured plates
    actualizarLista();

    // Add outside click handling to all static dialogs
    setupDialogOutsideClickHandlers();

    // Initialize share with both functions
    initShare({
        showErrorFn: showError,
        showInfoDialogFn: showInfoDialog
    });

    // Initialize on-device camera/photo plate scanner (no-op if DOM absent)
    initScanner({
        onDetected: (plate) => {
            const patenteInput = document.getElementById('patente');
            const form = document.getElementById('form-patente');
            if (patenteInput) patenteInput.value = plate;
            if (form) form.dispatchEvent(new Event('submit'));
        },
        showErrorFn: showError
    });

    // Initialize cloud sync & SSO widget (no-op if #gati-sso-mount is absent)
    initSync({ onUpdated: actualizarLista });
}

/**
 * Setup handlers for form submission and reset
 */
function setupFormHandlers() {
    const form = document.getElementById('form-patente');
    const patenteInput = document.getElementById('patente');
    const capturarButton = document.getElementById('capturar');

    // Form submission handler
    form.addEventListener('submit', (event) => {
        event.preventDefault();

        if (!patenteInput.value) {
            showError('Debe ingresar una patente');
            return;
        }

        const result = sanitizeInput(patenteInput.value);

        if (result.error) {
            showError(result.error);
            return;
        }

        updateDetailsDialog(result);

        // Show the dialog
        document.getElementById('patente-detail-dialog').showModal();
    });

    // Form reset handler
    form.addEventListener('reset', (event) => {
        clearResults();
        clearSearchParams();
    });

    // Capture button handler
    capturarButton.addEventListener('click', () => {
        capturarButton.disabled = true
        handleCapturar()
        setTimeout(() => {
            capturarButton.disabled = false
        }, 2000)
    });
}

/**
 * Setup handlers for all dialogs
 */
function setupDialogHandlers() {
    // Map dialog close button
    document.getElementById('close-map').addEventListener('click', () => {
        document.getElementById('map-dialog').close();
    });

    // Export dialog
    document.getElementById('close-export').addEventListener('click', () => {
        document.getElementById('export-dialog').close();
    });

    document.getElementById('copy-export').addEventListener('click', copyExportHandler);

    // Import dialog
    document.getElementById('close-import').addEventListener('click', () => {
        document.getElementById('import-dialog').close();
    });

    document.getElementById('confirm-import').addEventListener('click', importarPatentes);

    // Error dialog
    document.getElementById('close-error').addEventListener('click', () => {
        document.getElementById('error-dialog').close();
    });

    // Patente detail dialog
    document.getElementById('close-detail').addEventListener('click', () => {
        document.getElementById('patente-detail-dialog').close();
        clearSearchParams(); // Remove patente from URL
    });

    // Patente form dialog
    document.getElementById('patente-form').addEventListener('submit', guardarPatente);
    document.getElementById('cancel-patente-form').addEventListener('click', () => {
        document.getElementById('patente-form-dialog').close();
    });
}

/**
 * Setup handlers for dev mode toggling
 */
function setupDevModeHandlers() {
    // Secret dev mode toggle (5 clicks on title)
    document.getElementById('page-title').addEventListener('click', () => {
        devModeClicks++;
        if (devModeClicks >= 5) {
            toggleDevMode();
            devModeClicks = 0;
        }
    });

    // Visible dev mode toggle (only shown when in dev mode)
    document.getElementById('dev-mode-toggle').addEventListener('click', toggleDevMode);
}

/**
 * Add outside click handling to all static dialogs
 */
function setupDialogOutsideClickHandlers() {
    const dialogs = document.querySelectorAll('dialog');
    dialogs.forEach(dialog => {
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
                dialog.close();
                clearSearchParams();
            }
        });
    });
}

/**
 * Check URL for patente parameter and fill input
 */
function processUrlParams() {
    const urlParams = new URLSearchParams(window.location.search);
    const patente = urlParams.get('patente');
    if (patente) {
        document.getElementById('patente').value = patente;
        document.getElementById('form-patente').dispatchEvent(new Event('submit'));
    }
}

/**
 * Clear any visual elements that need to be reset
 */
export function clearResults() {
    const errorElement = document.getElementById('error');
    if (errorElement) errorElement.innerHTML = "";
}

/**
 * Clean and analyze user input to identify the type of license plate or code
 * @param {string} input - User input to sanitize and analyze
 * @returns {Object} Result object with parsed data
 */
export function sanitizeInput(input) {
    // Clean and standardize input
    const patenteClean = input.toUpperCase().trim();

    // Prepare result object with default values
    const result = {
        input: patenteClean,
        codigo: null,
        pais: null,
        categoria: null,
        categoriaTraduccion: null,
        usoJefe: false,
        esPatenteCompleta: false,
        error: null
    };

    // Check if input is exactly a 2-letter country code
    if (patenteClean.length === 2 && /^[A-Z]{2}$/.test(patenteClean)) {
        result.codigo = patenteClean;
        result.pais = countries[patenteClean];

        if (!result.pais) {
            result.error = "Código de país no encontrado";
        }

        return result;
    }

    // Check if input is a complete diplomatic plate (format: D000XXA)
    const patenteCompletaRegex = /^[A-Z]{1}\d{3}[A-Z]{3}$/;
    if (patenteCompletaRegex.test(patenteClean)) {
        result.esPatenteCompleta = true;

        // Extract parts
        const categoriaChar = patenteClean.charAt(0);
        const paisStr = patenteClean.substring(4, 6);

        // Verify category
        result.categoriaTraduccion = categoriaChar;
        result.categoria = categories[categoriaChar];

        if (!result.categoria) {
            result.error = "Categoría no encontrada";
            return result;
        }

        // Verify country code
        result.codigo = paisStr;
        result.pais = countries[paisStr];

        if (!result.pais) {
            result.error = "Código de país no encontrado";
            return result;
        }

        // Check if it's for chief of diplomatic mission use
        result.usoJefe = patenteClean[patenteClean.length - 1] === 'A';

        return result;
    }

    // If we got here, format is invalid
    result.error = "Formato inválido. Debe ser un código de país de 2 letras o una patente completa en formato letra+3números+2letras+letra";
    return result;
}

/**
 * Update the details dialog with the parsed license plate information
 * @param {Object} result - The parsed license plate data
 */
export function updateDetailsDialog(result) {
    // Update text information
    const traduccionEl = document.getElementById('traduccion-dialog');
    if (traduccionEl) traduccionEl.innerHTML = result.pais;
    const codigoEl = document.getElementById('codigo-dialog');
    if (codigoEl) codigoEl.innerHTML = `${result.codigo}: `;

    if (result.categoria) {
        document.getElementById('categoria-traduccion-dialog').innerHTML = `${result.categoriaTraduccion}: `;
        document.getElementById('categoria-dialog').innerHTML = result.categoria;
        document.getElementById('categoria-container').style.display = 'block';
    } else {
        document.getElementById('categoria-traduccion-dialog').innerHTML = '';
        document.getElementById('categoria-dialog').innerHTML = '';
        document.getElementById('categoria-container').style.display = 'none';
    }

    if (result.usoJefe) {
        document.getElementById('uso-jefe-dialog').innerHTML = '<b>A</b>: Uso exclusivo de jefes de misiones diplomaticas';
    } else {
        document.getElementById('uso-jefe-dialog').innerHTML = '';
    }

    // Generate visual decomposition
    updateVisualDecomposition(result);

    // Only show capture button for complete plates
    if (result.esPatenteCompleta) {
        // Only check for already captured plates if it's a complete plate
        if (window.viewingCapturedPlate) {
            document.getElementById('capturar').style.display = 'none';
            // Reset the flag
            window.viewingCapturedPlate = false;
        } else {
            document.getElementById('capturar').style.display = 'inline';
        }
    } else {
        // Never show capture button for incomplete plates
        document.getElementById('capturar').style.display = 'none';
    }
}

/**
 * Generate and update the visual decomposition of the license plate
 * @param {Object} result - The parsed license plate data
 */
function updateVisualDecomposition(result) {
    const inputValue = result.input;
    const visualContainer = document.getElementById('patente-visual');

    // Clear previous content
    visualContainer.innerHTML = '';

    if (result.esPatenteCompleta) {
        // Complete plate visualization (format: D000XXA)
        const categoriaChar = inputValue.charAt(0);
        const numeroStr = inputValue.substring(1, 4);
        const paisStr = inputValue.substring(4, 6);
        const usoChar = inputValue.charAt(6);

        // Create span elements for each part
        const categoriaSpan = document.createElement('span');
        categoriaSpan.className = 'patente-part part-categoria flex items-center justify-center';
        categoriaSpan.textContent = categoriaChar;
        categoriaSpan.title = result.categoria || 'Categoría';

        const numeroSpan = document.createElement('span');
        numeroSpan.className = 'patente-part part-numero flex items-center justify-center';
        numeroSpan.textContent = numeroStr;
        numeroSpan.title = 'Número asignado';

        const paisSpan = document.createElement('span');
        paisSpan.className = 'patente-part part-pais flex items-center justify-center';
        paisSpan.textContent = paisStr;
        paisSpan.title = result.pais;

        const usoSpan = document.createElement('span');
        usoSpan.className = 'patente-part part-uso flex items-center justify-center';
        usoSpan.textContent = usoChar;
        usoSpan.title = result.usoJefe ? 'Uso exclusivo de jefes de misiones diplomaticas' : 'Uso general';

        // Add all parts to the container
        visualContainer.appendChild(categoriaSpan);
        visualContainer.appendChild(numeroSpan);
        visualContainer.appendChild(paisSpan);
        visualContainer.appendChild(usoSpan);

        document.getElementById('decomposition-container').style.display = 'block';
    } else if (inputValue.length === 2) {
        // Just country code visualization
        const paisSpan = document.createElement('span');
        paisSpan.className = 'patente-part part-pais flex items-center justify-center';
        paisSpan.textContent = result.codigo;
        paisSpan.title = result.pais;

        // Add country code to container
        visualContainer.appendChild(paisSpan);

        document.getElementById('decomposition-container').style.display = 'block';
    } else {
        // Hide the decomposition if not a recognizable pattern
        document.getElementById('decomposition-container').style.display = 'none';
    }
}

/**
 * Remove patente parameter from URL
 */
export function clearSearchParams() {
    const url = new URL(window.location.href);
    url.searchParams.delete('patente');
    window.history.replaceState({}, '', url);
}

/**
 * Handle the capture button click to get user's location
 */
export function handleCapturar() {
    clearSearchParams();
    const patente = document.getElementById('patente').value.toUpperCase();
    navigator.geolocation.getCurrentPosition((position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        addPatente(patente, lat, lon);
        document.getElementById('patente-detail-dialog').close(); // Close dialog after capturing
    }, (error) => {
        if (error.code === 1) {
            showError("Por favor, permita el acceso a la ubicación para poder capturar la patente");
        } else {
            console.error(error);
            showError("Error al obtener la ubicación");
        }
    });
}

/**
 * Add a captured license plate to localStorage
 * @param {string} patente - License plate number
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 */
function addPatente(patente, lat, lon) {
    const patentes = JSON.parse(localStorage.getItem('patentes')) || [];

    const newItem = normalizePatenteItem(
        {
            patente,
            lat,
            lon,
            date: new Date().toISOString()
        },
        { isNew: true }
    );
    patentes.push(newItem);
    localStorage.setItem('patentes', JSON.stringify(patentes));
    scheduleSync();
    actualizarLista();
    openCarPromptDialog(newItem);
    return newItem.id;
}

/**
 * Update the UI list of captured plates
 */
export function actualizarLista() {
    const patentes = JSON.parse(localStorage.getItem('patentes')) || [];
    const list = document.getElementById('patentes-capturadas');

    // Header with general map button, export/import buttons (hidden once cloud sync is active unless devMode), and dev buttons
    let buttonsHtml = '';
    if (patentes.length > 0) {
        buttonsHtml += `<button id='ver-mapa-general-btn' class="px-3 py-1 bg-green-600 dark:bg-green-700 text-white rounded hover:bg-green-700 dark:hover:bg-green-600">🗺️ Ver todas en mapa</button> `;
    }
    if (!isCloudSyncActive() || devMode) {
        if (patentes.length > 0) {
            buttonsHtml += `<button id='exportar-btn' class="px-3 py-1 bg-primary-600 dark:bg-primary-700 text-white rounded hover:bg-primary-700 dark:hover:bg-primary-600">Exportar</button> `;
        }
        buttonsHtml += `<button id='importar-btn' class="px-3 py-1 bg-primary-600 dark:bg-primary-700 text-white rounded hover:bg-primary-700 dark:hover:bg-primary-600 ml-2">Importar</button>`;
    }

    if (devMode) {
        buttonsHtml += ` <button id='crear-btn' class="dev-button px-3 py-1 rounded hover:opacity-80 ml-2" style="background-color: var(--dev-background-color); border: 1px solid var(--dev-border-color); color: var(--dev-text-color);">Crear</button>`;
        if (patentes.length > 0) {
            buttonsHtml += ` <button id='eliminar-todo-btn' class="dev-button px-3 py-1 rounded hover:opacity-80 ml-2" style="background-color: var(--dev-background-color); border: 1px solid var(--dev-border-color); color: var(--dev-text-color);">Eliminar todo</button>`;
        }
    }

    if (patentes.length === 0) {
        list.innerHTML = `
            <div class="border-t border-gray-200 dark:border-gray-700 pt-6">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2">
                    <h2 class="text-xl font-bold text-gray-800 dark:text-gray-200">Patentes capturadas</h2>
                    <div class="flex flex-wrap gap-2">${buttonsHtml}</div>
                </div>
                <p class="text-gray-500 dark:text-gray-400 text-center py-8">No hay patentes capturadas</p>
            </div>
        `;
    } else {
        list.innerHTML = `
            <div class="border-t border-gray-200 dark:border-gray-700 pt-6">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2">
                    <h2 class="text-xl font-bold text-gray-800 dark:text-gray-200">Patentes capturadas (${patentes.length})</h2>
                    <div class="flex flex-wrap gap-2">${buttonsHtml}</div>
                </div>
                <ul class="divide-y divide-gray-200 dark:divide-gray-700" id="patentes-lista"></ul>
            </div>
        `;
    }

    // Add event listeners for buttons
    setTimeout(() => {
        const verMapaGeneralBtn = document.getElementById('ver-mapa-general-btn');
        const exportarBtn = document.getElementById('exportar-btn');
        const importarBtn = document.getElementById('importar-btn');
        const crearBtn = document.getElementById('crear-btn');
        const eliminarTodoBtn = document.getElementById('eliminar-todo-btn');

        if (verMapaGeneralBtn) verMapaGeneralBtn.addEventListener('click', () => showAllCapturedMap(patentes));
        if (exportarBtn) exportarBtn.addEventListener('click', exportarPatentes);
        if (importarBtn) importarBtn.addEventListener('click', mostrarImportarDialog);
        if (crearBtn) crearBtn.addEventListener('click', mostrarCrearPatenteDialog);
        if (eliminarTodoBtn) eliminarTodoBtn.addEventListener('click', confirmarEliminarTodo);
    }, 0);

    if (patentes.length === 0) {
        return;
    }

    const listElement = document.getElementById('patentes-lista');
    listElement.innerHTML = '';

    // Group patentes by their value
    const groupedPatentes = {};
    patentes.forEach((item, globalIndex) => {
        if (!groupedPatentes[item.patente]) {
            groupedPatentes[item.patente] = [];
        }
        // Store the original index in the global array for deletion purposes
        const enhancedItem = { ...item, globalIndex };
        groupedPatentes[item.patente].push(enhancedItem);
    });

    // Create list items for each group
    Object.keys(groupedPatentes).forEach((patenteValue) => {
        const patenteInstances = groupedPatentes[patenteValue];

        const li = document.createElement('li');
        li.classList.add('py-4');

        // Store all coordinates & vehicle data as JSON in data attribute
        const locationData = JSON.stringify(patenteInstances.map(item => ({
            lat: item.lat,
            lon: item.lon,
            date: item.date,
            carMake: item.carMake || null,
            carModel: item.carModel || null
        })));
        const safeLocationData = escapeHtmlAttr(locationData);
        const flag = getFlagForPatente(patenteValue);
        const vehicleLabels = Array.from(new Set(
            patenteInstances
                .map((item) => [item.carMake, item.carModel].filter(Boolean).join(' ').trim())
                .filter(Boolean)
        ));
        const vehicleBadgeHtml = vehicleLabels.length > 0
            ? `<div class="mt-1"><span class="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">🚗 ${escapeHtmlAttr(vehicleLabels.join(' · '))}</span></div>`
            : '';

        // Create date selector - only if there are multiple captures
        let dateSelectHtml = '';
        if (patenteInstances.length > 1) {
            let dateOptions = `<option value="all" selected>Todas las fechas (${patenteInstances.length})</option>`;
            patenteInstances.forEach((instance, index) => {
                const formattedDate = new Date(instance.date).toLocaleString('es-AR', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false
                });
                dateOptions += `<option value="${index}" data-global-index="${instance.globalIndex}">${formattedDate}</option>`;
            });

            dateSelectHtml = `
                <div class="flex items-center mt-2">
                    <label for="date-select-${patenteValue}" class="text-sm text-gray-500 dark:text-gray-400 mr-2">Fecha:</label>
                    <select id="date-select-${patenteValue}" class="text-sm border border-gray-300 dark:border-gray-600 rounded py-1 px-2 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200" data-patente="${patenteValue}" data-locations="${safeLocationData}">
                        ${dateOptions}
                    </select>
                </div>
            `;
        } else if (patenteInstances.length === 1) {
            // If only one instance, show the date as text
            const formattedDate = new Date(patenteInstances[0].date).toLocaleString('es-AR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
            dateSelectHtml = `
                <div class="mt-2">
                    <span class="text-sm text-gray-500 dark:text-gray-400">Fecha: ${formattedDate}</span>
                    <input type="hidden" id="date-select-${patenteValue}" value="${patenteInstances[0].globalIndex}" data-is-single="true">
                </div>
            `;
        }

        // Default buttons for all or one instance
        let buttonsHtml = `
            <div class="flex flex-wrap gap-2 mt-2" id="buttons-container-${patenteValue}">
                <button type="button" id="ver-detalle" data-patente="${patenteValue}" class="px-2 py-1 text-xs bg-primary-100 dark:bg-primary-700/30 text-primary-700 dark:text-primary-300 rounded hover:bg-primary-200 dark:hover:bg-primary-700/50 transition-colors">Ver detalle</button>
                <button type="button" id="ver-mapa" data-locations="${safeLocationData}" data-patente="${patenteValue}" class="px-2 py-1 text-xs bg-green-100 dark:bg-green-800/30 text-green-700 dark:text-green-400 rounded hover:bg-green-200 dark:hover:bg-green-800/50 transition-colors">Ver en mapa</button>
                <button type="button" id="eliminar-grupo" data-patente="${patenteValue}" class="px-2 py-1 text-xs bg-red-100 dark:bg-red-800/30 text-red-700 dark:text-red-400 rounded hover:bg-red-200 dark:hover:bg-red-800/50 transition-colors">${patenteInstances.length > 1 ? 'Eliminar todos' : 'Eliminar'}</button>
                ${devMode && patenteInstances.length === 1 ?
                `<button type="button" id="editar" data-patente="${patenteInstances[0].patente}" data-lat="${patenteInstances[0].lat}" data-lon="${patenteInstances[0].lon}" data-car-make="${escapeHtmlAttr(patenteInstances[0].carMake || '')}" data-car-model="${escapeHtmlAttr(patenteInstances[0].carModel || '')}" class="dev-button px-2 py-1 text-xs rounded hover:opacity-80" style="background-color: var(--dev-background-color); border: 1px solid var(--dev-border-color); color: var(--dev-text-color);">Editar</button>`
                : ''}
            </div>
        `;

        li.innerHTML = `
            <div class="flex flex-col md:flex-row md:items-center justify-between">
                <div>
                    <p class="font-medium text-gray-900 dark:text-gray-100"><span aria-hidden="true">${flag.emoji}</span> ${patenteValue.toUpperCase()}</p>
                    ${vehicleBadgeHtml}
                    ${dateSelectHtml}
                </div>
                <div class="mt-3 md:mt-0">
                    ${buttonsHtml}
                </div>
            </div>
        `;

        listElement.appendChild(li);

        // Add listener for date select change to update displayed data - only if multiple instances
        if (patenteInstances.length > 1) {
            const dateSelect = li.querySelector(`#date-select-${patenteValue}`);
            const buttonsContainer = li.querySelector(`#buttons-container-${patenteValue}`);

            dateSelect.addEventListener('change', function (e) {
                const selectedValue = e.target.value;
                const verMapaBtn = li.querySelector('#ver-mapa');
                const eliminarBtn = li.querySelector('#eliminar-grupo, #eliminar-individual');

                // Look for or create the edit button (only in dev mode)
                let editarBtn = li.querySelector('#editar');

                if (selectedValue !== 'all') {
                    // Get the specific instance data
                    const selectedIndex = parseInt(selectedValue);
                    const selectedInstance = patenteInstances[selectedIndex];

                    // Update map button to show only this location
                    verMapaBtn.dataset.locations = JSON.stringify([{
                        lat: selectedInstance.lat,
                        lon: selectedInstance.lon,
                        date: selectedInstance.date,
                        carMake: selectedInstance.carMake || null,
                        carModel: selectedInstance.carModel || null
                    }]);

                    // Change delete button to delete just this instance
                    eliminarBtn.id = 'eliminar-individual';
                    eliminarBtn.dataset.globalIndex = selectedInstance.globalIndex.toString();
                    eliminarBtn.textContent = 'Eliminar esta';

                    // Add edit button if in dev mode
                    if (devMode) {
                        if (!editarBtn) {
                            editarBtn = document.createElement('button');
                            editarBtn.id = 'editar';
                            editarBtn.className = 'dev-button px-2 py-1 text-xs rounded hover:opacity-80';
                            editarBtn.style.backgroundColor = 'var(--dev-background-color)';
                            editarBtn.style.borderColor = 'var(--dev-border-color)';
                            editarBtn.style.color = 'var(--dev-text-color)';
                            editarBtn.style.border = '1px solid var(--dev-border-color)';
                            editarBtn.dataset.patente = selectedInstance.patente;
                            editarBtn.dataset.lat = selectedInstance.lat;
                            editarBtn.dataset.lon = selectedInstance.lon;
                            editarBtn.dataset.carMake = selectedInstance.carMake || '';
                            editarBtn.dataset.carModel = selectedInstance.carModel || '';
                            editarBtn.textContent = 'Editar';
                            buttonsContainer.appendChild(editarBtn);
                        } else {
                            // Update existing button data
                            editarBtn.dataset.patente = selectedInstance.patente;
                            editarBtn.dataset.lat = selectedInstance.lat;
                            editarBtn.dataset.lon = selectedInstance.lon;
                            editarBtn.dataset.carMake = selectedInstance.carMake || '';
                            editarBtn.dataset.carModel = selectedInstance.carModel || '';
                            editarBtn.style.display = 'block';
                        }
                    }
                } else {
                    // Restore all locations data
                    verMapaBtn.dataset.locations = locationData;

                    // Change delete button back to delete all
                    eliminarBtn.id = 'eliminar-grupo';
                    eliminarBtn.removeAttribute('data-global-index');
                    eliminarBtn.textContent = 'Eliminar todos';

                    // Remove or hide edit button
                    if (editarBtn) {
                        editarBtn.style.display = 'none';
                    }
                }
            });
        }
    });

    // Use event delegation for all buttons
    listElement.removeEventListener('click', handleListClick);
    listElement.addEventListener('click', handleListClick);
}

/**
 * Export captured plates to a Base64 string
 */
export function exportarPatentes() {
    const patentes = JSON.parse(localStorage.getItem('patentes')) || [];
    const patentesString = JSON.stringify(patentes);
    const patentesBase64 = btoa(encodeURIComponent(patentesString));

    // Show dialog with exportable string
    const dialog = document.getElementById('export-dialog');
    const textarea = document.getElementById('export-content');

    textarea.value = patentesBase64;
    dialog.showModal();

    // Select the text for easy copying
    textarea.select();
}

/**
 * Show the import dialog
 */
export function mostrarImportarDialog() {
    const dialog = document.getElementById('import-dialog');
    dialog.showModal();
}

/**
 * Import patentes from a Base64 string
 */
export function importarPatentes() {
    const textarea = document.getElementById('import-content');
    const base64Content = textarea.value.trim();

    if (!base64Content) {
        showError('Por favor ingrese el código de importación');
        return;
    }

    try {
        const patentesString = decodeURIComponent(atob(base64Content));
        const newPatentes = JSON.parse(patentesString);

        if (!Array.isArray(newPatentes)) {
            throw new Error('Formato inválido');
        }

        // Check if user already has patentes saved locally
        const existingPatentes = JSON.parse(localStorage.getItem('patentes')) || [];
        if (existingPatentes.length > 0) {
            // Use our new confirmation dialog instead of confirm()
            showConfirmDialog(
                '¡Atención!',
                'Ya tienes patentes guardadas. Si continúas, todas las patentes existentes serán reemplazadas. ¿Estás seguro de que deseas continuar?',
                () => {
                    performImport(newPatentes);
                },
                () => {
                    // User canceled import
                    return;
                }
            );
            return;
        }

        performImport(newPatentes);

    } catch (error) {
        showError('El código de importación no es válido. Por favor verifique e intente nuevamente.');
        console.error(error);
    }
}

/**
 * Helper function to avoid code duplication in importarPatentes
 * @param {Array} patentes - Array of license plate objects to import
 */
export function performImport(patentes) {
    const normalized = Array.isArray(patentes)
        ? patentes.map((item) => normalizePatenteItem(item))
        : [];
    const existing = JSON.parse(localStorage.getItem('patentes')) || [];
    const nextIds = new Set(normalized.map((item) => item.id));
    const removed = existing
        .map((item) => normalizePatenteItem(item))
        .filter((item) => !nextIds.has(item.id));
    recordTombstones(removed);

    localStorage.setItem('patentes', JSON.stringify(normalized));
    scheduleSync();
    document.getElementById('import-dialog').close();
    actualizarLista();
    showInfoDialog("Éxito", "Patentes importadas con éxito");
}

/**
 * Handle clicks on captured plates list using event delegation
 * @param {Event} event - Click event
 */
function handleListClick(event) {
    const target = event.target;

    if (target.id === 'ver-detalle') {
        const patente = target.dataset.patente;
        document.getElementById('patente').value = patente;
        // Set a flag to indicate we're viewing an already captured plate
        window.viewingCapturedPlate = true;
        document.getElementById('form-patente').dispatchEvent(new Event('submit'));
    } else if (target.id === 'ver-mapa') {
        const patente = target.dataset.patente;
        const locations = JSON.parse(target.dataset.locations);
        showMap(locations, patente);
    } else if (target.id === 'eliminar-grupo') {
        const patente = target.dataset.patente;
        // Show confirmation dialog before deleting
        showConfirmDialog(
            '¿Eliminar patente?',
            `¿Estás seguro que deseas eliminar todas las capturas de la patente ${patente}?`,
            () => {
                const patentes = JSON.parse(localStorage.getItem('patentes')) || [];
                const removed = patentes.filter((item) => item.patente === patente);
                const newPatentes = patentes.filter((item) => item.patente !== patente);
                recordTombstones(removed);
                localStorage.setItem('patentes', JSON.stringify(newPatentes));
                scheduleSync();
                actualizarLista();
            },
            () => {
                // User canceled the deletion - no action needed
            }
        );
    } else if (target.id === 'eliminar-individual') {
        const patente = target.dataset.patente;
        const globalIndex = parseInt(target.dataset.globalIndex);

        // Show confirmation dialog before deleting
        showConfirmDialog(
            '¿Eliminar captura?',
            `¿Estás seguro que deseas eliminar esta captura específica de la patente?`,
            () => {
                const patentes = JSON.parse(localStorage.getItem('patentes')) || [];
                const removed = patentes.filter((_, index) => index === globalIndex);
                // Remove the specific capture by its global index
                const newPatentes = patentes.filter((_, index) => index !== globalIndex);
                recordTombstones(removed);
                localStorage.setItem('patentes', JSON.stringify(newPatentes));
                scheduleSync();
                actualizarLista();
            },
            () => {
                // User canceled the deletion - no action needed
            }
        );
    } else if (target.id === 'editar') {
        const patente = target.dataset.patente;
        const lat = parseFloat(target.dataset.lat);
        const lon = parseFloat(target.dataset.lon);
        const carMake = target.dataset.carMake || '';
        const carModel = target.dataset.carModel || '';
        mostrarEditarPatenteDialog(patente, lat, lon, carMake, carModel);
    }
}


/**
 * Show a confirmation dialog to delete all captured plates
 */
export function confirmarEliminarTodo() {
    showConfirmDialog(
        'Eliminar todas las patentes',
        '¿Estás seguro que deseas eliminar TODAS las patentes? Esta acción no se puede deshacer.',
        () => {
            const existing = JSON.parse(localStorage.getItem('patentes')) || [];
            recordTombstones(existing);
            localStorage.removeItem('patentes');
            scheduleSync();
            actualizarLista();
            showInfoDialog('Operación completada', 'Todas las patentes han sido eliminadas');
        },
        () => {
            // User canceled the operation - no action needed
        }
    );
}

/**
 * Check for dev mode in URL and enable it if present
 */
function checkDevModeInUrl() {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('dev')) {
        devMode = true;
        document.body.classList.add('dev-mode');
    }
    window.devMode = devMode;
}

/**
 * Toggle dev mode on and off
 */
export function toggleDevMode() {
    if (devMode) {
        // Turning off dev mode
        devMode = false;
        document.body.classList.remove('dev-mode');

        // Remove dev parameter from URL
        const url = new URL(window.location.href);
        url.searchParams.delete('dev');
        window.history.replaceState({}, '', url);

        showInfoDialog("Modo desarrollador", "Modo desarrollador desactivado");
    } else {
        // This should not be directly accessible via button
        // but keeping it for completeness
        devMode = true;
        document.body.classList.add('dev-mode');

        // Add dev parameter to URL
        const url = new URL(window.location.href);
        url.searchParams.set('dev', '');
        window.history.replaceState({}, '', url);

        showInfoDialog("Modo desarrollador", "Modo desarrollador activado");
    }

    window.devMode = devMode;

    actualizarLista();
}

/**
 * Show the dialog to create a new license plate
 */
export function mostrarCrearPatenteDialog() {
    const dialog = document.getElementById('patente-form-dialog');
    const form = document.getElementById('patente-form');
    const title = document.getElementById('patente-form-title');

    // Clear form fields
    document.getElementById('form-patente-id').value = '';
    document.getElementById('form-lat').value = '';
    document.getElementById('form-lon').value = '';
    const formCarMake = document.getElementById('form-car-make');
    const formCarModel = document.getElementById('form-car-model');
    if (formCarMake) formCarMake.value = '';
    if (formCarModel) formCarModel.value = '';
    populateCarModelsDatalist('');

    // Set form title and action
    title.textContent = 'Crear Nueva Patente';
    form.dataset.action = 'crear';

    dialog.showModal();
}

/**
 * Show the dialog to edit an existing license plate
 * @param {string} patente - License plate number
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @param {string} [carMake=''] - Optional car make
 * @param {string} [carModel=''] - Optional car model
 */
export function mostrarEditarPatenteDialog(patente, lat, lon, carMake = '', carModel = '') {
    const dialog = document.getElementById('patente-form-dialog');
    const form = document.getElementById('patente-form');
    const title = document.getElementById('patente-form-title');

    // Fill form fields with existing data
    document.getElementById('form-patente-id').value = patente;
    document.getElementById('form-lat').value = lat;
    document.getElementById('form-lon').value = lon;
    const formCarMake = document.getElementById('form-car-make');
    const formCarModel = document.getElementById('form-car-model');
    if (formCarMake) formCarMake.value = carMake;
    if (formCarModel) formCarModel.value = carModel;
    populateCarModelsDatalist(carMake);

    // Set form title and action
    title.textContent = 'Editar Patente';
    form.dataset.action = 'editar';
    form.dataset.originalPatente = patente;

    dialog.showModal();
}

/**
 * Save the license plate from the form
 * @param {Event} event - Form submit event
 */
function guardarPatente(event) {
    event.preventDefault();

    const form = document.getElementById('patente-form');
    const patenteValue = document.getElementById('form-patente-id').value.trim();
    const lat = parseFloat(document.getElementById('form-lat').value);
    const lon = parseFloat(document.getElementById('form-lon').value);
    const formCarMake = document.getElementById('form-car-make');
    const formCarModel = document.getElementById('form-car-model');
    const carMake = formCarMake ? formCarMake.value.trim().slice(0, 80) || null : undefined;
    const carModel = formCarModel ? formCarModel.value.trim().slice(0, 80) || null : undefined;

    if (!patenteValue || isNaN(lat) || isNaN(lon)) {
        showError('Todos los campos son obligatorios');
        return;
    }

    const patentes = JSON.parse(localStorage.getItem('patentes')) || [];

    if (form.dataset.action === 'crear') {
        // Add new patente
        patentes.push(
            normalizePatenteItem(
                {
                    patente: patenteValue,
                    lat,
                    lon,
                    carMake: carMake ?? null,
                    carModel: carModel ?? null,
                    date: new Date().toISOString()
                },
                { isNew: true }
            )
        );
    } else if (form.dataset.action === 'editar') {
        const originalPatente = form.dataset.originalPatente;

        // Update existing patente
        const index = patentes.findIndex(item => item.patente === originalPatente);
        if (index !== -1) {
            const oldPatente = patentes[index];
            patentes[index] = normalizePatenteItem(
                {
                    ...oldPatente,
                    patente: patenteValue,
                    lat,
                    lon,
                    carMake: carMake !== undefined ? carMake : (oldPatente.carMake ?? null),
                    carModel: carModel !== undefined ? carModel : (oldPatente.carModel ?? null),
                    date: oldPatente.date, // Keep original date
                    updatedAt: new Date().toISOString(),
                    country: null
                },
                { isNew: false }
            );
            patentes[index].country = normalizePatenteItem({ patente: patenteValue, lat, lon, date: oldPatente.date }).country;
        }
    }

    localStorage.setItem('patentes', JSON.stringify(patentes));
    scheduleSync();
    document.getElementById('patente-form-dialog').close();
    actualizarLista();
}

// Export these functions for testing
export {
    setupFormHandlers,
    setupDialogHandlers,
    setupDevModeHandlers,
    setupDialogOutsideClickHandlers,
    checkDevModeInUrl,
    addPatente,
    copyExportHandler,
    devMode
};

/**
 * Handler for copy-export button
 */
function copyExportHandler() {
    const textarea = document.getElementById('export-content');
    textarea.select();
    document.execCommand('copy');
    showInfoDialog("Copiado", "Código copiado al portapapeles");
}