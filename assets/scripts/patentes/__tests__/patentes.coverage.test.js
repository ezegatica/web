import {
    actualizarLista,
    clearResults,
    clearSearchParams,
    confirmarEliminarTodo,
    copyExportHandler,
    exportarPatentes,
    handleCapturar,
    importarPatentes,
    initApp,
    mostrarCrearPatenteDialog,
    mostrarEditarPatenteDialog,
    mostrarImportarDialog,
    performImport,
    toggleDevMode,
} from '../patentes.js';
import * as ui from '../ui.js';
import * as syncModule from '../sync.js';

jest.mock('../ui.js', () => ({
    showError: jest.fn(),
    showInfoDialog: jest.fn(),
    showConfirmDialog: jest.fn(),
    showMap: jest.fn(),
    setupThemeToggle: jest.fn(),
}));

function setupFullDom() {
    document.body.innerHTML = `
        <h1 id="page-title">Traductor de Patentes Diplomáticas</h1>
        <button id="theme-toggle"></button>
        <form id="form-patente">
            <input type="text" id="patente" value="" />
            <button type="submit">Traducir</button>
        </form>
        <div id="error"></div>
        <div id="patentes-capturadas"></div>
        <dialog id="error-dialog"><p id="error-message"></p><button id="close-error"></button></dialog>
        <dialog id="patente-detail-dialog">
            <div id="decomposition-container"><div id="patente-visual"></div></div>
            <div id="categoria-container">
                <span id="categoria-traduccion-dialog"></span>
                <span id="categoria-dialog"></span>
            </div>
            <span id="codigo-dialog"></span>
            <span id="traduccion-dialog"></span>
            <span id="uso-jefe-dialog"></span>
            <button id="capturar" type="button"></button>
            <button id="compartir-whatsapp" type="button"></button>
            <button id="close-detail" type="button"></button>
        </dialog>
        <dialog id="map-dialog"><h1 id="map-title"></h1><div id="map-container"></div><button id="close-map"></button></dialog>
        <dialog id="export-dialog"><textarea id="export-content"></textarea><button id="copy-export"></button><button id="close-export"></button></dialog>
        <dialog id="import-dialog"><textarea id="import-content"></textarea><button id="confirm-import"></button><button id="close-import"></button></dialog>
        <dialog id="patente-form-dialog">
            <h2 id="patente-form-title"></h2>
            <form id="patente-form">
                <input type="text" id="form-patente-id" />
                <input type="number" id="form-lat" />
                <input type="number" id="form-lon" />
                <button type="submit">Guardar</button>
                <button type="button" id="cancel-patente-form"></button>
            </form>
        </dialog>
        <button id="dev-mode-toggle"></button>
    `;

    document.querySelectorAll('dialog').forEach((d) => {
        d.showModal = jest.fn();
        d.close = jest.fn();
    });
}

describe('patentes.js full flow coverage', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
        window.history.replaceState({}, '', '/patentes.html');
        setupFullDom();
    });

    test('form submit, reset, dialog close buttons, and outside click', () => {
        initApp();

        // Empty submit shows error
        document.getElementById('form-patente').dispatchEvent(new Event('submit'));
        expect(ui.showError).toHaveBeenCalledWith('Debe ingresar una patente');

        // Invalid plate shows error
        document.getElementById('patente').value = 'INVALID';
        document.getElementById('form-patente').dispatchEvent(new Event('submit'));
        expect(ui.showError).toHaveBeenCalled();

        // Valid plate opens detail dialog
        document.getElementById('patente').value = 'D001BGA';
        document.getElementById('form-patente').dispatchEvent(new Event('submit'));
        expect(document.getElementById('patente-detail-dialog').showModal).toHaveBeenCalled();

        // Reset clears error
        document.getElementById('error').innerHTML = 'old error';
        document.getElementById('form-patente').dispatchEvent(new Event('reset'));
        expect(document.getElementById('error').innerHTML).toBe('');

        // Close buttons
        document.getElementById('close-map').click();
        document.getElementById('close-export').click();
        document.getElementById('close-import').click();
        document.getElementById('close-error').click();
        document.getElementById('close-detail').click();
        document.getElementById('cancel-patente-form').click();

        // Outside click closes dialog
        const errDialog = document.getElementById('error-dialog');
        errDialog.dispatchEvent(new MouseEvent('click', { bubbles: false }));
        expect(errDialog.close).toHaveBeenCalled();
    });

    test('handleCapturar handles geolocation success and errors', () => {
        initApp();
        document.getElementById('patente').value = 'D001BGA';

        navigator.geolocation = {
            getCurrentPosition: jest.fn((success) => {
                success({ coords: { latitude: -34.6, longitude: -58.3 } });
            }),
        };
        handleCapturar();
        const stored = JSON.parse(localStorage.getItem('patentes'));
        expect(stored).toHaveLength(1);
        expect(stored[0].patente).toBe('D001BGA');
        expect(stored[0].country).toBe('REINO DE ESPAÑA');

        // Permission denied error
        navigator.geolocation.getCurrentPosition = jest.fn((_, err) => err({ code: 1 }));
        handleCapturar();
        expect(ui.showError).toHaveBeenCalledWith(
            'Por favor, permita el acceso a la ubicación para poder capturar la patente'
        );

        // Generic geolocation error
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        navigator.geolocation.getCurrentPosition = jest.fn((_, err) => err({ code: 2 }));
        handleCapturar();
        expect(ui.showError).toHaveBeenCalledWith('Error al obtener la ubicación');
        errSpy.mockRestore();
    });

    test('actualizarLista renders single and grouped captures, handles date select and list actions', () => {
        const items = [
            { patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T10:00:00.000Z' },
            { patente: 'D001BGA', lat: -34.7, lon: -58.4, date: '2026-01-02T10:00:00.000Z' },
            { patente: 'D002AAA', lat: -34.5, lon: -58.2, date: '2026-01-03T10:00:00.000Z' },
        ];
        localStorage.setItem('patentes', JSON.stringify(items));

        initApp();

        // Enable dev mode via URL or toggle
        if (!window.devMode) {
            toggleDevMode();
        }

        // Date selector change on grouped plate D001BGA
        const select = document.getElementById('date-select-D001BGA');
        expect(select).not.toBeNull();
        select.value = '0';
        select.dispatchEvent(new Event('change'));

        // Switch back to all
        select.value = 'all';
        select.dispatchEvent(new Event('change'));

        // Switch to single capture and click eliminar-individual
        select.value = '0';
        select.dispatchEvent(new Event('change'));

        ui.showConfirmDialog.mockImplementation((_t, _m, onConfirm) => onConfirm());

        // Click ver-detalle
        document.querySelector('#ver-detalle[data-patente="D002AAA"]').click();
        expect(document.getElementById('patente').value).toBe('D002AAA');

        // Click ver-mapa
        document.querySelector('#ver-mapa[data-patente="D002AAA"]').click();
        expect(ui.showMap).toHaveBeenCalled();

        // Click editar
        document.querySelector('#editar[data-patente="D002AAA"]').click();
        expect(document.getElementById('patente-form-dialog').showModal).toHaveBeenCalled();

        // Save edited patente
        document.getElementById('form-patente-id').value = 'D003BGA';
        document.getElementById('form-lat').value = '-34.9';
        document.getElementById('form-lon').value = '-58.9';
        document.getElementById('patente-form').dispatchEvent(new Event('submit'));
        expect(JSON.parse(localStorage.getItem('patentes')).some((p) => p.patente === 'D003BGA')).toBe(true);

        // Create new patente via dev form
        mostrarCrearPatenteDialog();
        document.getElementById('form-patente-id').value = 'D004BGA';
        document.getElementById('form-lat').value = '-34.1';
        document.getElementById('form-lon').value = '-58.1';
        document.getElementById('patente-form').dispatchEvent(new Event('submit'));
        expect(JSON.parse(localStorage.getItem('patentes')).some((p) => p.patente === 'D004BGA')).toBe(true);

        // Delete individual capture
        const selectAfter = document.getElementById('date-select-D001BGA');
        selectAfter.value = '0';
        selectAfter.dispatchEvent(new Event('change'));
        document.getElementById('eliminar-individual').click();

        // Delete group
        document.querySelector('#eliminar-grupo[data-patente="D003BGA"]').click();

        // Delete all
        confirmarEliminarTodo();
        expect(localStorage.getItem('patentes')).toBeNull();
    });

    test('exportarPatentes, copyExportHandler, mostrarImportarDialog, importarPatentes', () => {
        const items = [{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T10:00:00.000Z' }];
        localStorage.setItem('patentes', JSON.stringify(items));

        exportarPatentes();
        const exported = document.getElementById('export-content').value;
        expect(exported).toBeTruthy();

        document.execCommand = jest.fn();
        copyExportHandler();
        expect(document.execCommand).toHaveBeenCalledWith('copy');

        mostrarImportarDialog();

        // Empty import
        document.getElementById('import-content').value = '';
        importarPatentes();
        expect(ui.showError).toHaveBeenCalledWith('Por favor ingrese el código de importación');

        // Invalid base64 import
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        document.getElementById('import-content').value = 'not-valid-base64!!!';
        importarPatentes();
        expect(ui.showError).toHaveBeenCalled();
        errSpy.mockRestore();

        // Valid import over existing data triggers confirm
        ui.showConfirmDialog.mockImplementation((_t, _m, onConfirm) => onConfirm());
        document.getElementById('import-content').value = exported;
        importarPatentes();
        expect(ui.showInfoDialog).toHaveBeenCalledWith('Éxito', 'Patentes importadas con éxito');

        // Direct performImport on empty storage
        localStorage.clear();
        performImport(items);
        expect(JSON.parse(localStorage.getItem('patentes'))).toHaveLength(1);
    });

    test('guardarPatente validates required fields and mostrarEditarPatenteDialog populates form', () => {
        initApp();
        mostrarEditarPatenteDialog('D001BGA', -34.6, -58.3);
        expect(document.getElementById('form-patente-id').value).toBe('D001BGA');

        document.getElementById('form-patente-id').value = '';
        document.getElementById('patente-form').dispatchEvent(new Event('submit'));
        expect(ui.showError).toHaveBeenCalledWith('Todos los campos son obligatorios');

        clearResults();
        clearSearchParams();
    });

    test('hides Exportar and Importar when cloud sync is active, unless devMode is enabled', () => {
        localStorage.setItem(
            'patentes',
            JSON.stringify([{ patente: 'D001BGA', lat: -34.6, lon: -58.3, date: '2026-01-01T10:00:00.000Z' }])
        );
        const spy = jest.spyOn(syncModule, 'isCloudSyncActive').mockReturnValue(true);

        if (window.devMode) {
            toggleDevMode();
        }
        actualizarLista();
        expect(document.getElementById('exportar-btn')).toBeNull();
        expect(document.getElementById('importar-btn')).toBeNull();

        toggleDevMode();
        expect(document.getElementById('exportar-btn')).not.toBeNull();
        expect(document.getElementById('importar-btn')).not.toBeNull();

        toggleDevMode();
        spy.mockRestore();
    });
});
