import { initShare } from '../share.js';
import { showError, showInfoDialog } from '../ui.js';

jest.mock('../ui.js');

describe('Share functionality (Canvas 2D)', () => {
    let originalNavigator;
    let originalGetContext;
    let mockShare;
    let mockFetch;

    beforeEach(() => {
        document.body.innerHTML = `
            <button id="compartir-whatsapp">Share</button>
            <div id="detail-container">
                <div id="patente-visual"></div>
                <span id="categoria-traduccion-dialog">D:</span>
                <span id="categoria-dialog">CUERPO DIPLOMATICO</span>
                <span id="codigo-dialog">BK:</span>
                <span id="traduccion-dialog">REPÚBLICA FRANCESA</span>
                <span id="uso-jefe-dialog"></span>
                <span id="vehiculo-dialog"></span>
            </div>
            <input id="patente" value="D020BKI" />
        `;

        originalGetContext = HTMLCanvasElement.prototype.getContext;
        mockFetch = jest.fn().mockResolvedValue({
            blob: () => Promise.resolve(new Blob(['test'], { type: 'image/png' })),
        });
        global.fetch = mockFetch;

        originalNavigator = global.navigator;
        mockShare = jest.fn().mockResolvedValue(undefined);
        global.navigator = {
            ...originalNavigator,
            share: mockShare,
            canShare: jest.fn().mockReturnValue(true),
            userAgent: 'test-agent',
        };

        global.window.open = jest.fn();
        showError.mockClear();
        showInfoDialog.mockClear();
    });

    afterEach(() => {
        HTMLCanvasElement.prototype.getContext = originalGetContext;
        global.navigator = originalNavigator;
        delete global.fetch;
        document.body.innerHTML = '';
        jest.clearAllMocks();
    });

    test('initShare adds click handler to WhatsApp share button', () => {
        const button = document.getElementById('compartir-whatsapp');
        const addEventListenerSpy = jest.spyOn(button, 'addEventListener');

        initShare({ showErrorFn: showError });

        expect(addEventListenerSpy).toHaveBeenCalledWith('click', expect.any(Function));
    });

    test('sharing shows error when Canvas 2D context fails', async () => {
        const origImage = global.Image;
        global.Image = class {
            set src(_) {
                setTimeout(() => { if (this.onerror) this.onerror(); }, 0);
            }
        };
        HTMLCanvasElement.prototype.getContext = jest.fn().mockReturnValue(null);

        initShare({ showErrorFn: showError, showInfoDialogFn: showInfoDialog });
        const button = document.getElementById('compartir-whatsapp');

        button.click();
        await new Promise((resolve) => setTimeout(resolve, 30));
        global.Image = origImage;

        expect(showError).toHaveBeenCalledWith('Ocurrió un error al generar la imagen para compartir.');
    });
});
