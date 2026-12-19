import { countries } from '../data/countries.js';
import {
    countryFlags,
    extractCountryCodeFromPatente,
    getFlagForCode,
    getFlagForPatente,
    getFlagIconHtml,
} from '../data/flags.js';
import { getCarMakes, getModelsForMake } from '../data/cars.js';
import {
    correctDiplomaticPlateOCR,
    findCelestePlateRegion,
    rgbToHsv,
} from '../scanner.js';
import { normalizePatenteItem } from '../sync.js';
import { getCartoTileLayer, showAllCapturedMap } from '../ui.js';
import { sanitizeInput, updateDetailsDialog } from '../patentes.js';
import { buildShareCard, initShare } from '../share.js';

beforeAll(() => {
    global.HTMLDialogElement.prototype.showModal = jest.fn();
    global.HTMLDialogElement.prototype.close = jest.fn();
});

describe('flags.js', () => {
    test('every country/org code in countries.js has a matching entry in countryFlags', () => {
        const missing = Object.keys(countries).filter((code) => !countryFlags[code]);
        expect(missing).toEqual([]);
    });

    test('resolves flags from 2-letter codes and complete diplomatic plates', () => {
        expect(extractCountryCodeFromPatente('C013CYA')).toBe('CY');
        expect(extractCountryCodeFromPatente('bg')).toBe('BG');
        expect(extractCountryCodeFromPatente('invalid')).toBeNull();

        expect(getFlagForCode('BG').iso2).toBe('es');
        expect(getFlagForPatente('C013CYA').shortName).toBe('Suiza');
        expect(getFlagForCode('ZZ').emoji).toBe('🌐');

        expect(getFlagIconHtml('BG')).toContain('flagcdn.com/w40/es.png');
        expect(getFlagIconHtml('RW')).toContain('🇺🇳');
    });
});

describe('cars.js', () => {
    test('returns sorted car makes and case-insensitive models including Mercosur models', () => {
        const makes = getCarMakes();
        expect(makes.length).toBeGreaterThanOrEqual(60);
        expect(makes).toContain('Chevrolet');
        expect(makes).toContain('Toyota');
        expect(makes).toContain('Mercedes-Benz');

        expect(getModelsForMake('chevrolet')).toContain('Cruze');
        expect(getModelsForMake('TOYOTA')).toContain('Corolla');
        expect(getModelsForMake('NonExistentMake')).toEqual([]);
    });
});

describe('scanner.js pure helpers', () => {
    test('rgbToHsv converts celeste blue accurately', () => {
        const celeste = rgbToHsv(40, 165, 225);
        expect(celeste.h).toBeGreaterThanOrEqual(180);
        expect(celeste.h).toBeLessThanOrEqual(220);
        expect(celeste.s).toBeGreaterThan(0.5);
        expect(celeste.v).toBeGreaterThan(0.5);

        const white = rgbToHsv(255, 255, 255);
        expect(white.s).toBe(0);
        expect(white.v).toBe(1);
    });

    test('findCelestePlateRegion detects a synthetic celeste plate rectangle', () => {
        const width = 200;
        const height = 120;
        const data = new Uint8ClampedArray(width * height * 4);
        // Fill dark background
        for (let i = 0; i < data.length; i += 4) {
            data[i] = 30;
            data[i + 1] = 30;
            data[i + 2] = 35;
            data[i + 3] = 255;
        }
        // Draw celeste rectangle (90x30 -> aspect ratio 3.0) with some white "text" pixels
        for (let y = 45; y < 75; y++) {
            for (let x = 55; x < 145; x++) {
                const idx = (y * width + x) * 4;
                const isLetter = x % 12 >= 4 && x % 12 <= 7 && y >= 52 && y <= 68;
                if (isLetter) {
                    data[idx] = 245;
                    data[idx + 1] = 245;
                    data[idx + 2] = 245;
                } else {
                    data[idx] = 45;
                    data[idx + 1] = 170;
                    data[idx + 2] = 230;
                }
            }
        }

        const region = findCelestePlateRegion({ data }, width, height);
        expect(region).not.toBeNull();
        expect(region.w).toBeGreaterThan(70);
        expect(region.h).toBeGreaterThan(20);
        expect(region.w / region.h).toBeGreaterThan(1.8);
        expect(region.w / region.h).toBeLessThan(4.2);
    });

    test('correctDiplomaticPlateOCR handles exact reads and position-aware confusions', () => {
        expect(correctDiplomaticPlateOCR('C013CYA')).toEqual({
            plate: 'C013CYA',
            raw: 'C013CYA',
            corrected: false,
        });
        expect(correctDiplomaticPlateOCR('CO13CYA')).toEqual({
            plate: 'C013CYA',
            raw: 'CO13CYA',
            corrected: true,
        });
        expect(correctDiplomaticPlateOCR('D00IBGA')).toEqual({
            plate: 'D001BGA',
            raw: 'D00IBGA',
            corrected: true,
        });
        expect(correctDiplomaticPlateOCR('0013CY4')).toEqual({
            plate: 'D013CYA',
            raw: '0013CY4',
            corrected: true,
        });
        // Unknown country code ZZ should be rejected
        expect(correctDiplomaticPlateOCR('D001ZZA')).toBeNull();
        expect(correctDiplomaticPlateOCR('ABC')).toBeNull();
    });
});

describe('sync.js carMake/carModel normalization', () => {
    test('preserves and trims optional carMake and carModel', () => {
        const item = normalizePatenteItem({
            patente: 'c013cya',
            lat: -34.6,
            lon: -58.4,
            date: '2026-01-01T10:00:00.000Z',
            carMake: '  Chevrolet  ',
            carModel: '  Cruze  ',
        });
        expect(item.carMake).toBe('Chevrolet');
        expect(item.carModel).toBe('Cruze');

        const empty = normalizePatenteItem({
            patente: 'D001BGA',
            lat: -34.6,
            lon: -58.4,
            date: '2026-01-01T10:00:00.000Z',
            carMake: '   ',
        });
        expect(empty.carMake).toBeNull();
        expect(empty.carModel).toBeNull();
    });
});

describe('ui.js CARTO tiles & showAllCapturedMap', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        document.documentElement.classList.remove('dark');
        document.body.innerHTML = `
            <dialog id="map-dialog">
                <h1 id="map-title"></h1>
                <div id="map-container"></div>
            </dialog>
        `;
        const mockPopup = { bindPopup: jest.fn().mockReturnThis() };
        const mockMarker = { addTo: jest.fn(() => mockPopup) };
        global.L = {
            map: jest.fn(() => ({
                fitBounds: jest.fn(),
                invalidateSize: jest.fn(),
                remove: jest.fn(),
            })),
            tileLayer: jest.fn(() => ({ addTo: jest.fn() })),
            latLng: jest.fn((lat, lon) => ({ lat, lon })),
            latLngBounds: jest.fn(() => ({
                extend: jest.fn(),
                getSouthWest: jest.fn(() => ({ distanceTo: jest.fn(() => 2000) })),
                getNorthEast: jest.fn(() => ({})),
            })),
            divIcon: jest.fn((opts) => opts),
            marker: jest.fn(() => mockMarker),
        };
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('getCartoTileLayer switches between voyager (light) and dark_all (dark)', () => {
        getCartoTileLayer();
        expect(L.tileLayer).toHaveBeenLastCalledWith(
            'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_5stf_1_699e8ca9ce780c3fc0887a45',
            expect.objectContaining({ maxZoom: 20 })
        );

        document.documentElement.classList.add('dark');
        getCartoTileLayer();
        expect(L.tileLayer).toHaveBeenLastCalledWith(
            'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_5stf_1_699e8ca9ce780c3fc0887a45',
            expect.objectContaining({ maxZoom: 20 })
        );
    });

    test('showAllCapturedMap plots flag markers with country, date, and vehicle info', () => {
        showAllCapturedMap([
            {
                patente: 'C013CYA',
                lat: -34.58,
                lon: -58.42,
                date: '2026-06-01T14:30:00.000Z',
                carMake: 'Chevrolet',
                carModel: 'Cruze',
            },
            {
                patente: 'D001BGA',
                lat: -34.59,
                lon: -58.40,
                date: '2026-06-02T10:00:00.000Z',
            },
        ]);

        expect(document.getElementById('map-title').textContent).toBe('Mapa de patentes capturadas (2)');
        expect(L.divIcon).toHaveBeenCalledTimes(2);
        expect(L.marker).toHaveBeenCalledTimes(2);
        const firstPopupCall = L.marker.mock.results[0].value.addTo.mock.results[0].value.bindPopup.mock.calls[0][0];
        expect(firstPopupCall).toContain('Suiza');
        expect(firstPopupCall).toContain('C013CYA');
        expect(firstPopupCall).toContain('Chevrolet Cruze');
        jest.runAllTimers();
    });
});

describe('detail dialog vehicle row & share card', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
            <input id="patente" value="C013CYA" />
            <div id="detail-container">
                <div id="decomposition-container">
                    <div id="patente-visual"></div>
                </div>
                <div id="categoria-container">
                    <span id="categoria-traduccion-dialog"></span>
                    <span id="categoria-dialog"></span>
                </div>
                <div>
                    <span id="codigo-dialog"></span>
                    <span id="traduccion-dialog"></span>
                </div>
                <div>
                    <span id="uso-jefe-dialog"></span>
                </div>
                <div id="vehiculo-container" style="display: none;">
                    <span id="vehiculo-dialog"></span>
                </div>
            </div>
            <button id="capturar"></button>
            <button id="compartir-whatsapp">Compartir</button>
        `;
    });

    test('updateDetailsDialog shows saved carMake/carModel and hides row when absent', () => {
        localStorage.setItem('patentes', JSON.stringify([
            {
                id: '1',
                patente: 'C013CYA',
                lat: -34.6,
                lon: -58.4,
                date: '2026-06-01T14:30:00.000Z',
                carMake: 'Chevrolet',
                carModel: 'Cruze',
            },
        ]));

        const parsedWithCar = sanitizeInput('C013CYA');
        updateDetailsDialog(parsedWithCar);
        expect(document.getElementById('vehiculo-container').style.display).toBe('block');
        expect(document.getElementById('vehiculo-dialog').textContent).toBe('Chevrolet Cruze');

        const parsedWithoutCar = sanitizeInput('D001BGA');
        updateDetailsDialog(parsedWithoutCar);
        expect(document.getElementById('vehiculo-container').style.display).toBe('none');
        expect(document.getElementById('vehiculo-dialog').textContent).toBe('');
    });

    test('buildShareCard renders unclipped card with plate parts, legend table, and vehicle', () => {
        localStorage.setItem('patentes', JSON.stringify([
            {
                id: '1',
                patente: 'C013CYA',
                lat: -34.6,
                lon: -58.4,
                date: '2026-06-01T14:30:00.000Z',
                carMake: 'Chevrolet',
                carModel: 'Cruze',
            },
        ]));
        updateDetailsDialog(sanitizeInput('C013CYA'));

        const card = buildShareCard({ patenteValue: 'C013CYA', isDark: false });
        expect(card.style.position).toBe('absolute');
        expect(card.style.top).toBe('0px');
        expect(card.style.overflow).toBe('visible');
        expect(card.style.height).toBe('auto');
        expect(card.textContent).toContain('C013CYA');
        expect(card.textContent).toContain('Chevrolet Cruze');
        expect(card.textContent).toContain('Categoría');
        expect(card.textContent).toContain('Número');
        expect(card.textContent).toContain('Código País');
        expect(card.textContent).toContain('Uso');
        const flagImg = card.querySelector('img[src*="flagcdn.com/w40/ch.png"]');
        expect(flagImg).not.toBeNull();
    });

    test('initShare passes zero scroll offsets and explicit width to html2canvas', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            blob: () => Promise.resolve(new Blob(['img'], { type: 'image/jpeg' })),
        });
        global.html2canvas = jest.fn().mockResolvedValue({
            toDataURL: jest.fn().mockReturnValue('data:image/jpeg;base64,abc'),
        });
        const origShare = navigator.share;
        const origCanShare = navigator.canShare;
        navigator.share = jest.fn().mockResolvedValue(undefined);
        navigator.canShare = jest.fn().mockReturnValue(true);

        initShare({ showErrorFn: jest.fn(), showInfoDialogFn: jest.fn() });
        document.getElementById('compartir-whatsapp').click();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(global.html2canvas).toHaveBeenCalledWith(
            expect.any(HTMLElement),
            expect.objectContaining({
                width: 540,
                windowWidth: 540,
                scrollX: 0,
                scrollY: 0,
                x: 0,
                y: 0,
                scale: 2,
            })
        );

        navigator.share = origShare;
        navigator.canShare = origCanShare;
        delete global.fetch;
    });
});
