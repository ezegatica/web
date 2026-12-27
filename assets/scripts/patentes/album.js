/**
 * Pokédex-style Diplomatic Album & Achievements view renderer.
 */
import { countryFlags } from './data/flags.js';
import { computeAchievements, computeStats, isOrgCode } from './stats.js';
import { computeCountryCaptureTiers, openWorldMapModal, renderInteractiveWorldMap } from './world-map.js';

let albumFilter = 'countries'; // 'countries' | 'orgs'

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildProgressBar(label, current, total, colorClass) {
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
    return `
        <div>
            <div class="flex justify-between text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">
                <span>${escapeHtml(label)}</span>
                <span>${current} / ${total} (${pct}%)</span>
            </div>
            <div class="w-full h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div class="h-full ${colorClass} rounded-full transition-[width] duration-150" style="width: ${pct}%"></div>
            </div>
        </div>
    `;
}

function formatUnlockedDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return d.toLocaleString('es-AR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
}

/**
 * Render the Pokédex album, progress bars, painted world map, and achievements into `container`.
 * @param {HTMLElement} container
 * @param {Array} patentes
 * @param {{ onSelectCountry?: (code: string) => void, serverAchievements?: Record<string, string>, onShareWorldMap?: () => void }} [options]
 */
export function renderAlbum(container, patentes, { onSelectCountry = null, serverAchievements = {}, onShareWorldMap = null } = {}) {
    if (!container) return;

    const stats = computeStats(patentes);
    const achievements = computeAchievements(patentes, stats);
    const unlockedCount = achievements.filter((a) => a.unlocked).length;
    const mapSummary = computeCountryCaptureTiers(patentes);

    const allCodes = Object.keys(countryFlags);
    const filteredCodes = allCodes
        .filter((code) => (albumFilter === 'orgs' ? isOrgCode(code) : !isOrgCode(code)))
        .sort((a, b) => countryFlags[a].shortName.localeCompare(countryFlags[b].shortName, 'es'));

    const achievementsHtml = achievements
        .map((a) => {
            const unlockedAt = serverAchievements && serverAchievements[a.id];
            const isUnlocked = a.unlocked || Boolean(unlockedAt);
            const cardClasses = isUnlocked
                ? 'border-green-400 dark:border-green-600 bg-green-50 dark:bg-green-900/20'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 opacity-65';
            const badgeClasses = isUnlocked
                ? 'bg-green-600 text-white'
                : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300';
            const unlockedLine = isUnlocked && unlockedAt
                ? `<p class="text-[10px] text-green-700 dark:text-green-400 mt-1 font-medium">Desbloqueado: ${escapeHtml(formatUnlockedDate(unlockedAt))}</p>`
                : '';
            return `
                <div class="border rounded-lg p-3 flex items-start gap-3 ${cardClasses}">
                    <span class="text-2xl leading-none ${isUnlocked ? '' : 'grayscale'}" aria-hidden="true">${escapeHtml(a.icon)}</span>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center justify-between gap-2">
                            <p class="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">${escapeHtml(a.title)}</p>
                            <span class="text-[10px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${badgeClasses}">${escapeHtml(a.progressText)}</span>
                        </div>
                        <p class="text-xs text-gray-600 dark:text-gray-400 mt-0.5">${escapeHtml(a.description)}</p>
                        ${unlockedLine}
                    </div>
                </div>
            `;
        })
        .join('');

    const gridHtml = filteredCodes
        .map((code) => {
            const flag = countryFlags[code];
            const count = stats.countryCounts[code] || 0;
            const captured = count > 0;
            const tileClasses = captured
                ? 'bg-white dark:bg-gray-800 border-primary-400 dark:border-primary-500 shadow-sm hover:shadow cursor-pointer'
                : 'bg-gray-100 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700 opacity-45 grayscale';
            const countBadge = captured
                ? `<span class="absolute top-1 right-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-primary-600 text-white leading-none">${count}</span>`
                : '';
            const nameText = captured ? flag.shortName : '???';
            const iconHtml = flag.iso2 && /^[a-z]{2}$/.test(flag.iso2)
                ? `<img src="https://flagcdn.com/w40/${flag.iso2}.png" alt="${escapeHtml(flag.shortName)}" data-fallback-emoji="${escapeHtml(flag.emoji)}" class="w-8 h-5 object-cover rounded-sm shadow-sm" loading="lazy">`
                : `<span class="text-2xl leading-none">${escapeHtml(flag.emoji)}</span>`;

            return `
                <button type="button" data-album-code="${escapeHtml(code)}" data-captured="${captured ? '1' : '0'}"
                    title="${escapeHtml(captured ? `${flag.shortName} (${code}), ${count} captura(s)` : `Sin capturar (${code})`)}"
                    class="relative border rounded-lg p-2 flex flex-col items-center justify-center text-center transition ${tileClasses}"
                    ${captured ? '' : 'disabled'}>
                    ${countBadge}
                    <div class="h-6 flex items-center justify-center mb-1">${iconHtml}</div>
                    <span class="text-[11px] font-medium text-gray-800 dark:text-gray-200 leading-tight truncate w-full">${escapeHtml(nameText)}</span>
                    <span class="text-[10px] font-mono text-gray-500 dark:text-gray-400">${escapeHtml(code)}</span>
                </button>
            `;
        })
        .join('');

    const countryBtnClass = albumFilter === 'countries'
        ? 'bg-primary-600 text-white'
        : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600';
    const orgBtnClass = albumFilter === 'orgs'
        ? 'bg-primary-600 text-white'
        : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600';

    container.innerHTML = `
        <div class="space-y-6">
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="text-lg font-bold text-gray-900 dark:text-gray-100">Planisferio</h2>
                    <div class="flex gap-2">
                        <button type="button" id="expand-world-map-btn"
                            class="px-3 py-1.5 text-sm font-medium rounded-md bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600 shrink-0">
                            Expandir
                        </button>
                        <button type="button" id="share-world-map-btn"
                            class="px-3 py-1.5 text-sm font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white shrink-0">
                            Compartir planisferio
                        </button>
                    </div>
                </div>
                <div id="album-world-map"></div>
                <div class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gray-600 dark:text-gray-300">
                    <span class="inline-flex items-center gap-1.5">
                        <span class="w-3 h-3 rounded-sm bg-amber-600 dark:bg-amber-500 inline-block"></span>
                        Embajador (${mapSummary.ambassadorCount})
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                        <span class="w-3 h-3 rounded-sm bg-sky-600 dark:bg-sky-400 inline-block"></span>
                        Cuerpo diplomático (${mapSummary.diplomaticOnlyCount})
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                        <span class="w-3 h-3 rounded-sm bg-slate-300 dark:bg-slate-600 inline-block"></span>
                        Sin capturar (${mapSummary.remainingCount})
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                        <span class="w-3 h-3 rounded-sm bg-slate-400 dark:bg-slate-800 border border-slate-500/40 inline-block"></span>
                        Sin embajada
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                        <span class="w-3 h-3 rounded-sm bg-[#fef9e7] dark:bg-slate-100 border border-slate-400 inline-block"></span>
                        Anfitrión (AR)
                    </span>
                </div>
            </div>

            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 space-y-3">
                <h3 class="text-base font-bold text-gray-900 dark:text-gray-100">Progreso del Álbum</h3>
                ${buildProgressBar('Países / Embajadas', stats.uniqueCountries, stats.totalCountriesAvailable, 'bg-primary-500')}
                ${buildProgressBar('Organismos y Fundaciones', stats.uniqueOrgs, stats.totalOrgsAvailable, 'bg-emerald-500')}
                ${buildProgressBar('Continentes', stats.continentsCovered.length, 5, 'bg-amber-500')}
            </div>

            <div>
                <h3 class="text-base font-bold text-gray-900 dark:text-gray-100 mb-3">Logros (${unlockedCount} / ${achievements.length})</h3>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    ${achievementsHtml}
                </div>
            </div>

            <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                    <h3 class="text-base font-bold text-gray-900 dark:text-gray-100">Colección de banderas</h3>
                    <div class="flex gap-1">
                        <button type="button" data-album-filter="countries" class="px-3 py-1 text-xs font-medium rounded-md transition ${countryBtnClass}">Países (${stats.uniqueCountries}/${stats.totalCountriesAvailable})</button>
                        <button type="button" data-album-filter="orgs" class="px-3 py-1 text-xs font-medium rounded-md transition ${orgBtnClass}">Organismos (${stats.uniqueOrgs}/${stats.totalOrgsAvailable})</button>
                    </div>
                </div>
                <div class="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2">
                    ${gridHtml}
                </div>
            </div>
        </div>
    `;

    const mapMount = container.querySelector('#album-world-map');
    const isDark = document.documentElement?.classList?.contains('dark') || false;
    if (mapMount && typeof fetch === 'function') {
        void renderInteractiveWorldMap(mapMount, patentes, { isDark, onSelectCountry }).catch(() => {});
    }

    container.querySelectorAll('img[data-fallback-emoji]').forEach((img) => {
        img.addEventListener('error', () => {
            const fallback = document.createElement('span');
            fallback.className = 'text-2xl leading-none';
            fallback.textContent = img.dataset.fallbackEmoji || '🌐';
            img.replaceWith(fallback);
        }, { once: true });
    });

    const expandMapBtn = container.querySelector('#expand-world-map-btn');
    if (expandMapBtn) {
        expandMapBtn.addEventListener('click', () => {
            openWorldMapModal(patentes, {
                isDark: document.documentElement?.classList?.contains('dark') || false,
                onSelectCountry,
            });
        });
    }

    const shareMapBtn = container.querySelector('#share-world-map-btn');
    if (shareMapBtn && typeof onShareWorldMap === 'function') {
        shareMapBtn.addEventListener('click', () => {
            onShareWorldMap();
        });
    }

    container.querySelectorAll('[data-album-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            albumFilter = btn.dataset.albumFilter === 'orgs' ? 'orgs' : 'countries';
            renderAlbum(container, patentes, { onSelectCountry, serverAchievements, onShareWorldMap });
        });
    });

    if (typeof onSelectCountry === 'function') {
        container.querySelectorAll('[data-album-code][data-captured="1"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                onSelectCountry(btn.dataset.albumCode);
            });
        });
    }
}
