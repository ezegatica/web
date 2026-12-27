/**
 * Diplomatic Stats view renderer with clean horizontal bar charts.
 */
import { computeAchievements, computeStats } from './stats.js';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderBarList(entries, barColorClass) {
    if (!entries || entries.length === 0) {
        return `<p class="text-xs text-gray-500 dark:text-gray-400">Sin datos.</p>`;
    }
    const maxCount = Math.max(...entries.map((e) => e.count), 1);
    return `<div class="space-y-2">` + entries.map((entry) => {
        const pct = Math.max(4, Math.round((entry.count / maxCount) * 100));
        return `
            <div>
                <div class="flex justify-between text-xs mb-0.5 gap-2">
                    <span class="text-gray-700 dark:text-gray-200 truncate">${escapeHtml(entry.label)}</span>
                    <span class="font-semibold text-gray-900 dark:text-gray-100 shrink-0">${entry.count}</span>
                </div>
                <div class="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div class="h-full ${barColorClass} rounded-full" style="width: ${pct}%"></div>
                </div>
            </div>
        `;
    }).join('') + `</div>`;
}

/**
 * Render the diplomatic statistics dashboard into `container`.
 * @param {HTMLElement} container
 * @param {Array} patentes
 * @param {{ onShareWrapped?: (stats: Object, achievements: Array) => void }} [options]
 */
export function renderStatsView(container, patentes, { onShareWrapped = null } = {}) {
    if (!container) return;

    const stats = computeStats(patentes);
    const achievements = computeAchievements(patentes, stats);

    if (stats.totalCaptures === 0) {
        container.innerHTML = `
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-8 text-center">
                <p class="text-gray-700 dark:text-gray-200 font-medium">Todavía no hay estadísticas</p>
                <p class="text-sm text-gray-500 dark:text-gray-400 mt-1">Capturá una patente para ver tu resumen.</p>
            </div>
        `;
        return;
    }

    const countryRows = stats.topCountries.map((c) => ({
        label: `${c.emoji} ${c.shortName} (${c.code})`,
        count: c.count,
    }));

    const categoryRows = stats.categoryBreakdown.map((c) => ({
        label: `${c.code}: ${c.name}`,
        count: c.count,
    }));

    const makeRows = stats.topMakes.map((m) => ({
        label: m.make,
        count: m.count,
    }));

    const modelRows = stats.topModels.map((m) => ({
        label: m.label,
        count: m.count,
    }));

    const patriotHtml = stats.patriotMatches.length > 0
        ? `
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Patriotismo automotriz (${stats.patriotMatches.length})</h3>
                <ul class="space-y-1 text-xs text-gray-700 dark:text-gray-300">
                    ${stats.patriotMatches.slice(0, 6).map((m) =>
                        `<li>${escapeHtml(m.emoji)} <strong>${escapeHtml(m.countryName)}</strong> en <strong>${escapeHtml([m.carMake, m.carModel].filter(Boolean).join(' '))}</strong> <span class="font-mono text-gray-500">(${escapeHtml(m.patente)})</span></li>`
                    ).join('')}
                </ul>
            </div>
        `
        : '';

    const repeatedHtml = stats.repeatedPlates.length > 0
        ? `<div class="text-xs text-gray-700 dark:text-gray-300 mt-2">
                <span class="font-medium">Repetidas:</span>
                ${stats.repeatedPlates.slice(0, 5).map((r) =>
                    `<span class="inline-block mr-2 font-mono bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded">${escapeHtml(r.patente)} x${r.count}${r.totalDistanceKm > 0 ? ` (${r.totalDistanceKm} km)` : ''}</span>`
                ).join('')}
           </div>`
        : '';

    const unlockedCount = achievements.filter((a) => a.unlocked).length;

    container.innerHTML = `
        <div class="space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">Resumen</h2>
                <button type="button" id="share-wrapped-btn"
                    class="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-md text-white bg-primary-600 hover:bg-primary-700 dark:bg-primary-700 dark:hover:bg-primary-600 shadow-sm">
                    Compartir resumen
                </button>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-3 text-center">
                    <div class="text-2xl font-semibold text-primary-600 dark:text-primary-400">${stats.totalCaptures}</div>
                    <div class="text-xs text-gray-500 dark:text-gray-400">Capturas</div>
                </div>
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-3 text-center">
                    <div class="text-2xl font-semibold text-emerald-600 dark:text-emerald-400">${stats.uniquePlates}</div>
                    <div class="text-xs text-gray-500 dark:text-gray-400">Patentes únicas</div>
                </div>
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-3 text-center">
                    <div class="text-2xl font-semibold text-amber-600 dark:text-amber-400">${stats.uniqueCountries}</div>
                    <div class="text-xs text-gray-500 dark:text-gray-400">Países (${stats.continentsCovered.length}/5 cont.)</div>
                </div>
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-3 text-center">
                    <div class="text-2xl font-semibold text-purple-600 dark:text-purple-400">${stats.chiefCount}</div>
                    <div class="text-xs text-gray-500 dark:text-gray-400">Jefes de Misión</div>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Países y organismos</h3>
                    ${renderBarList(countryRows, 'bg-primary-500')}
                </div>
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Por categoría</h3>
                    ${renderBarList(categoryRows, 'bg-emerald-500')}
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Top marcas</h3>
                    ${renderBarList(makeRows, 'bg-sky-500')}
                </div>
                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Top modelos</h3>
                    ${renderBarList(modelRows, 'bg-indigo-500')}
                </div>
            </div>

            ${patriotHtml}

            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Actividad</h3>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-gray-700 dark:text-gray-300">
                    <div><span class="font-medium">Día pico:</span> ${stats.peakWeekday ? `${stats.peakWeekday.label} (${stats.peakWeekday.count})` : '—'}</div>
                    <div><span class="font-medium">Franja pico:</span> ${stats.peakHourBucket ? `${stats.peakHourBucket.label} (${stats.peakHourBucket.count})` : '—'}</div>
                    <div><span class="font-medium">Distancia máx.:</span> ${stats.maxDistanceKm > 0 ? `${stats.maxDistanceKm} km` : '—'}</div>
                </div>
                <div class="text-xs text-gray-700 dark:text-gray-300 mt-2">
                    <span class="font-medium">Logros:</span> ${unlockedCount} / ${achievements.length}
                </div>
                ${repeatedHtml}
            </div>
        </div>
    `;

    const shareBtn = container.querySelector('#share-wrapped-btn');
    if (shareBtn && typeof onShareWrapped === 'function') {
        shareBtn.addEventListener('click', () => {
            onShareWrapped(stats, achievements);
        });
    }
}
