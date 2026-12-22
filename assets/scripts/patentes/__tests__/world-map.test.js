import fs from 'node:fs';
import path from 'node:path';
import { countryFlags } from '../data/flags.js';
import { isOrgCode } from '../stats.js';
import {
    ISO2_TO_NUMERIC,
    computeCountryCaptureTiers,
    decodeTopoCountries,
    renderInteractiveWorldMap,
    renderWorldMapCardToCanvas,
} from '../world-map.js';
import { renderAlbum } from '../album.js';

const topoData = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../data/world-countries-110m.json'), 'utf8')
);

describe('world-map.js', () => {
    test('every sovereign country in flags.js has an ISO2_TO_NUMERIC mapping', () => {
        const missing = Object.keys(countryFlags)
            .filter((c) => !isOrgCode(c) && countryFlags[c].iso2 && countryFlags[c].iso2 !== 'eu')
            .filter((c) => !ISO2_TO_NUMERIC[countryFlags[c].iso2]);
        expect(missing).toEqual([]);
    });

    test('computeCountryCaptureTiers distinguishes ambassador (ends in A) vs diplomatic body', () => {
        const summary = computeCountryCaptureTiers([
            { patente: 'D001ACA' }, // Germany - ambassador
            { patente: 'D002ACI' }, // Germany - diplomatic (should stay ambassador!)
            { patente: 'D020BKI' }, // France - diplomatic only
            { patente: 'D003AAA' }, // Vatican - ambassador
            { patente: 'I046RBI' }, // BID org (ignored)
            { patente: 'D001DGI' }, // EU (ignored on country polygons)
        ]);
        expect(summary.tiers.de).toBe('ambassador');
        expect(summary.tiers.fr).toBe('diplomatic');
        expect(summary.tiers.va).toBe('ambassador');
        expect(summary.ambassadorCount).toBe(2);
        expect(summary.diplomaticOnlyCount).toBe(1);
        expect(summary.capturedCount).toBe(3);
    });

    test('decodeTopoCountries maps Islas Malvinas (238) to Argentina without Antarctica', () => {
        const features = decodeTopoCountries(topoData);
        expect(features.length).toBe(176); // 177 minus Antarctica (010)
        expect(features.some((f) => f.id === '010')).toBe(false);
        expect(features.some((f) => f.iso2 === 'fr')).toBe(true);
        expect(features.some((f) => f.iso2 === 'cn')).toBe(true);
        expect(features.some((f) => f.iso2 === 'ru')).toBe(true);
        const malvinas = features.find((f) => f.id === '238');
        expect(malvinas).toBeDefined();
        expect(malvinas.iso2).toBe('ar');
        expect(malvinas.name).toBe('Islas Malvinas (Argentina)');
    });

    test('computeCountryCaptureTiers propagates shared embassy (Belgium -> Luxembourg) without inflating count', () => {
        const summary = computeCountryCaptureTiers([{ patente: 'D003AKA' }]); // Belgium Ambassador
        expect(summary.tiers.be).toBe('ambassador');
        expect(summary.tiers.lu).toBeUndefined();
        expect(summary.visualTiers.lu).toBe('ambassador');
        expect(summary.capturedCount).toBe(1);
    });

    test('renderWorldMapCardToCanvas draws 1920x1120 Canvas 2D card with ambassador/diplomatic legend', async () => {
        const mockCtx = {
            scale: jest.fn(),
            fillRect: jest.fn(),
            beginPath: jest.fn(),
            moveTo: jest.fn(),
            lineTo: jest.fn(),
            arcTo: jest.fn(),
            arc: jest.fn(),
            closePath: jest.fn(),
            fill: jest.fn(),
            stroke: jest.fn(),
            fillText: jest.fn(),
            measureText: jest.fn((t) => ({
                width: String(t).length * 8,
                actualBoundingBoxAscent: 10,
                actualBoundingBoxDescent: 2,
            })),
        };
        const origGetContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = jest.fn().mockReturnValue(mockCtx);

        const { canvas, summary } = await renderWorldMapCardToCanvas(
            [{ patente: 'D001AOA' }, { patente: 'D020BKI' }],
            { isDark: true, topoDataOverride: topoData }
        );

        expect(canvas.width).toBe(1920);
        expect(canvas.height).toBe(1120);
        expect(summary.ambassadorCount).toBe(1);
        expect(summary.diplomaticOnlyCount).toBe(1);
        expect(mockCtx.fillText).toHaveBeenCalledWith('PLANISFERIO DIPLOMÁTICO', expect.any(Number), expect.any(Number));
        expect(mockCtx.fillText).toHaveBeenCalledWith('Embajador (1)', expect.any(Number), expect.any(Number));
        expect(mockCtx.fillText).toHaveBeenCalledWith('Cuerpo diplomático (1)', expect.any(Number), expect.any(Number));

        HTMLCanvasElement.prototype.getContext = origGetContext;
    });

    test('renderAlbum renders Planisferio preview canvas, legend counts, and share button', () => {
        const container = document.createElement('div');
        const onShareWorldMap = jest.fn();
        renderAlbum(
            container,
            [{ patente: 'D001AOA', lat: -34.6, lon: -58.4, date: '2026-01-01T12:00:00Z' }, { patente: 'D020BKI', lat: -34.6, lon: -58.4, date: '2026-01-02T12:00:00Z' }],
            { onShareWorldMap }
        );

        expect(container.querySelector('#album-world-map')).not.toBeNull();
        expect(container.querySelector('#expand-world-map-btn')).not.toBeNull();
        expect(container.textContent.indexOf('Planisferio')).toBeLessThan(
            container.textContent.indexOf('Progreso del Álbum')
        );
        expect(container.textContent).toContain('Embajador (1)');
        expect(container.textContent).toContain('Cuerpo diplomático (1)');
        container.querySelector('#share-world-map-btn').click();
        expect(onShareWorldMap).toHaveBeenCalledTimes(1);
    });

    test('renderInteractiveWorldMap renders SVG with zoom controls, tooltip data, and click-to-filter', async () => {
        const container = document.createElement('div');
        const onSelectCountry = jest.fn();
        await renderInteractiveWorldMap(
            container,
            [{ patente: 'D001AOA' }, { patente: 'D002AOI' }, { patente: 'D003AAA' }, { patente: 'D004AKA' }],
            { isDark: true, topoDataOverride: topoData, onSelectCountry }
        );

        const svg = container.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(container.querySelectorAll('path').length).toBe(176);
        // Santa Sede (va) captured -> rendered as interactive circle
        const vaDot = container.querySelector('circle[data-code="AA"]');
        expect(vaDot).not.toBeNull();
        expect(vaDot.dataset.tier).toBe('ambassador');

        // Canada (AO) captured twice (one ambassador)
        const caPath = container.querySelector('path[data-code="AO"]');
        expect(caPath.dataset.count).toBe('2');
        expect(caPath.dataset.tier).toBe('ambassador');

        // Zoom in changes viewBox; reset restores full 0 0 900 420
        container.querySelector('[data-map-zoom="in"]').click();
        expect(svg.getAttribute('viewBox')).not.toBe('0 0 900 420');
        container.querySelector('[data-map-zoom="reset"]').click();
        expect(svg.getAttribute('viewBox')).toBe('0.0 0.0 900.0 420.0');

        // Click on captured country triggers onSelectCountry('AO')
        caPath.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(onSelectCountry).toHaveBeenCalledWith('AO');

        // Argentina & Islas Malvinas both flagged as host ('1')
        const malvinasPath = Array.from(container.querySelectorAll('path[data-iso2="ar"]')).find((el) =>
            el.dataset.name.includes('Malvinas')
        );
        expect(malvinasPath).toBeDefined();
        expect(malvinasPath.dataset.host).toBe('1');

        // Shared embassy mutual metadata: Belgium <-> Luxembourg (clicking LU navigates to host AK)
        const bePath = container.querySelector('path[data-iso2="be"]');
        const luPath = container.querySelector('path[data-iso2="lu"]');
        expect(bePath.dataset.sharedGuests).toContain('Luxemburgo');
        expect(luPath.dataset.sharedHost).toBe('Bélgica');

        // Pointer capture must not engage on a simple click (avoids retargeting click to <svg>)
        svg.setPointerCapture = jest.fn();
        luPath.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
        luPath.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
        expect(svg.setPointerCapture).not.toHaveBeenCalled();

        luPath.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(onSelectCountry).toHaveBeenCalledWith('AK');
    });
});
