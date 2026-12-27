/**
 * Friends Groups, Pending Invites, Leaderboard, and Privacy-safe Activity Feed UI.
 */
import { getFlagForPatente } from './data/flags.js';
import { getSyncApiUrl, getSyncAuthToken, getSyncUser } from './sync.js';

const PENDING_JOIN_KEY = 'patentes_pending_join_code';

const ACHIEVEMENT_LABELS = {
    embajador: 'El Embajador',
    reliquia: 'Reliquia',
    mercosur: 'Mercosur',
    eurotrip: 'Eurotrip',
    vuelta: 'Vuelta al Mundo',
    fullhouse: 'Full House',
    dejavu: 'Déjà Vu',
    multilateral: 'Multilateral',
    buho: 'Búho Diplomático',
    cumbre_express: 'Cumbre Express',
    patriota: 'Patriota',
    industria_nacional: 'Industria Nacional',
    hito_turista: 'Turista',
    hito_consul: 'Cónsul',
    hito_canciller: 'Canciller',
};

let selectedGroupId = null;
let leaderboardSort = 'points';
let lastPendingInviteBanner = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
        const parsed = new URL(raw);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : null;
    } catch {
        return null;
    }
}

function formatRelativeDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'ahora';
    if (diffMin < 60) return `hace ${diffMin} min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `hace ${diffH} h`;
    const diffD = Math.floor(diffH / 24);
    if (diffD < 30) return `hace ${diffD} d`;
    return d.toLocaleDateString('es-AR');
}

export function getAchievementLabel(id) {
    return ACHIEVEMENT_LABELS[id] || id;
}

/**
 * Build a ready-to-share invite message with direct ?join= link.
 * @param {{ groupName: string, inviteCode: string, email?: string, origin?: string }} options
 */
export function buildInviteShareText({ groupName, inviteCode, email = '', origin = '' }) {
    const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://ezegatica.com');
    const joinUrl = `${baseOrigin}/patentes?join=${encodeURIComponent(inviteCode)}`;
    const greeting = email
        ? `Te invité (${email}) al grupo "${groupName}" en Patentes Diplomáticas.`
        : `Sumate al grupo "${groupName}" en Patentes Diplomáticas.`;
    return `${greeting}\nEntrá acá para unirte:\n${joinUrl}\nCódigo: ${inviteCode}`;
}

async function copyOrShareText(text, showToastFn) {
    if (typeof navigator !== 'undefined' && navigator.share) {
        try {
            await navigator.share({ title: 'Invitación a grupo de Patentes', text });
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            showToastFn('Invitación copiada');
            return;
        } catch { /* fallback below */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    document.body.removeChild(ta);
    showToastFn('Invitación copiada');
}

async function apiFetch(path, { method = 'GET', body = null } = {}) {
    const token = await getSyncAuthToken();
    if (!token) throw new Error('UNAUTHENTICATED');

    const res = await fetch(`${getSyncApiUrl()}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok === false) {
        throw new Error(data?.error || `Error ${res.status}`);
    }
    return data;
}

/**
 * Capture ?join=<code> from URL (storing it in sessionStorage if not logged in yet)
 * and attempt to join immediately when authenticated.
 */
export async function handlePendingJoinFromUrl({ showToastFn = () => {}, showErrorFn = () => {}, onJoined = null } = {}) {
    if (typeof window === 'undefined') return null;

    const url = new URL(window.location.href);
    const paramCode = url.searchParams.get('join');
    if (paramCode) {
        try {
            sessionStorage.setItem(PENDING_JOIN_KEY, paramCode.trim().toLowerCase());
        } catch { /* ignore */ }
        url.searchParams.delete('join');
        window.history.replaceState({}, '', url);
    }

    let pendingCode = null;
    try {
        pendingCode = sessionStorage.getItem(PENDING_JOIN_KEY);
    } catch { /* ignore */ }

    if (!pendingCode) return null;

    const user = getSyncUser();
    if (!user) return pendingCode;

    try {
        const res = await apiFetch('/api/groups/join', {
            method: 'POST',
            body: { inviteCode: pendingCode },
        });
        try { sessionStorage.removeItem(PENDING_JOIN_KEY); } catch { /* ignore */ }
        selectedGroupId = res.group.id;
        showToastFn(`Te sumaste a "${res.group.name}"`);
        if (typeof onJoined === 'function') onJoined(res.group);
        return res.group;
    } catch (err) {
        try { sessionStorage.removeItem(PENDING_JOIN_KEY); } catch { /* ignore */ }
        showErrorFn(err instanceof Error ? err.message : 'No se pudo unir al grupo');
        return null;
    }
}

/**
 * Render the Groups & Leaderboard tab.
 */
export async function renderGroupsView(container, { showToastFn = () => {}, showErrorFn = () => {}, showConfirmDialogFn = null } = {}) {
    if (!container) return;

    const user = getSyncUser();
    if (!user) {
        let pendingCode = '';
        try { pendingCode = sessionStorage.getItem(PENDING_JOIN_KEY) || ''; } catch { /* ignore */ }
        container.innerHTML = `
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 text-center space-y-2">
                <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">Grupos y ranking</h2>
                <p class="text-sm text-gray-600 dark:text-gray-400">
                    Iniciá sesión para crear grupos o sumarte a uno.
                </p>
                ${pendingCode ? `<p class="text-xs px-3 py-2 rounded bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300">Invitación lista: <span class="font-mono font-semibold">${escapeHtml(pendingCode)}</span></p>` : ''}
            </div>
        `;
        return;
    }

    container.innerHTML = `<div class="text-center py-8 text-sm text-gray-500 dark:text-gray-400">Cargando grupos...</div>`;

    try {
        const { groups, autoJoinedGroups } = await apiFetch('/api/groups');
        if (Array.isArray(autoJoinedGroups) && autoJoinedGroups.length > 0) {
            showToastFn(`Te sumaste a ${autoJoinedGroups.map((g) => g.name).join(', ')}`);
        }

        if (selectedGroupId && !groups.some((g) => g.id === selectedGroupId)) {
            selectedGroupId = null;
        }
        if (selectedGroupId) {
            await renderGroupDetail(container, selectedGroupId, { showToastFn, showErrorFn, showConfirmDialogFn });
            return;
        }

        const groupsListHtml = groups.length === 0
            ? `<p class="text-sm text-gray-500 dark:text-gray-400 text-center py-4">Todavía no estás en ningún grupo.</p>`
            : `<div class="space-y-2">` + groups.map((g) => `
                <button type="button" data-open-group="${escapeHtml(g.id)}"
                    class="w-full text-left bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3 hover:border-primary-400 dark:hover:border-primary-500 transition-colors flex items-center justify-between gap-2">
                    <div class="min-w-0">
                        <p class="font-semibold text-gray-900 dark:text-gray-100 truncate">${escapeHtml(g.name)}</p>
                        <p class="text-xs text-gray-500 dark:text-gray-400">
                            ${g.memberCount} miembro(s)${g.pendingCount > 0 ? `, ${g.pendingCount} pendiente(s)` : ''}
                        </p>
                    </div>
                    <span class="text-xs font-mono text-gray-500 dark:text-gray-400 shrink-0">${escapeHtml(g.inviteCode)}</span>
                </button>
            `).join('') + `</div>`;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <form id="create-group-form" class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 space-y-2">
                        <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">Crear grupo</h3>
                        <div class="flex gap-2">
                            <input type="text" id="create-group-name" required minlength="2" maxlength="60"
                                placeholder="Nombre del grupo"
                                class="flex-1 min-w-0 px-2.5 py-1.5 text-sm rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
                            <button type="submit"
                                class="px-3 py-1.5 text-sm font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white shrink-0">Crear</button>
                        </div>
                    </form>

                    <form id="join-group-form" class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 space-y-2">
                        <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">Unirme con código</h3>
                        <div class="flex gap-2">
                            <input type="text" id="join-group-code" required
                                placeholder="palermo-a3f9k2"
                                class="flex-1 min-w-0 px-2.5 py-1.5 text-sm font-mono rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
                            <button type="submit"
                                class="px-3 py-1.5 text-sm font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white shrink-0">Entrar</button>
                        </div>
                    </form>
                </div>

                <div>
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Tus grupos (${groups.length})</h3>
                    ${groupsListHtml}
                </div>
            </div>
        `;

        container.querySelector('#create-group-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = container.querySelector('#create-group-name')?.value?.trim() || '';
            if (name.length < 2) return;
            try {
                const res = await apiFetch('/api/groups', { method: 'POST', body: { name } });
                selectedGroupId = res.group.id;
                showToastFn(`Grupo "${res.group.name}" creado`);
                await renderGroupsView(container, { showToastFn, showErrorFn, showConfirmDialogFn });
            } catch (err) {
                showErrorFn(err instanceof Error ? err.message : 'No se pudo crear el grupo');
            }
        });

        container.querySelector('#join-group-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const inviteCode = container.querySelector('#join-group-code')?.value?.trim() || '';
            if (!inviteCode) return;
            try {
                const res = await apiFetch('/api/groups/join', { method: 'POST', body: { inviteCode } });
                selectedGroupId = res.group.id;
                showToastFn(`Te sumaste a "${res.group.name}"`);
                await renderGroupsView(container, { showToastFn, showErrorFn, showConfirmDialogFn });
            } catch (err) {
                showErrorFn(err instanceof Error ? err.message : 'No se pudo unir al grupo');
            }
        });

        container.querySelectorAll('[data-open-group]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedGroupId = btn.dataset.openGroup;
                void renderGroupDetail(container, selectedGroupId, { showToastFn, showErrorFn, showConfirmDialogFn });
            });
        });
    } catch (err) {
        container.innerHTML = `<div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 text-center text-sm text-red-600 dark:text-red-400">Error al cargar grupos: ${escapeHtml(err instanceof Error ? err.message : 'Desconocido')}</div>`;
    }
}

async function renderGroupDetail(container, groupId, { showToastFn, showErrorFn, showConfirmDialogFn }) {
    container.innerHTML = `<div class="text-center py-8 text-sm text-gray-500 dark:text-gray-400">Cargando ranking...</div>`;

    try {
        const { group, leaderboard, activity, pendingInvites } = await apiFetch(`/api/groups/${encodeURIComponent(groupId)}`);

        const sorted = [...leaderboard].sort((a, b) => {
            if (leaderboardSort === 'countries') return b.uniqueCountries - a.uniqueCountries || b.points - a.points;
            if (leaderboardSort === 'captures') return b.totalCaptures - a.totalCaptures || b.points - a.points;
            if (leaderboardSort === 'achievements') return b.achievementCount - a.achievementCount || b.points - a.points;
            return b.points - a.points || b.uniqueCountries - a.uniqueCountries;
        });

        const medals = ['🥇', '🥈', '🥉'];
        const leaderboardHtml = sorted.map((m, i) => {
            const rank = medals[i] || `#${i + 1}`;
            const safeAvatarUrl = sanitizeHttpUrl(m.avatarUrl);
            const avatarHtml = safeAvatarUrl
                ? `<img src="${escapeHtml(safeAvatarUrl)}" alt="${escapeHtml(m.displayName)}" referrerpolicy="no-referrer" class="w-8 h-8 rounded-full object-cover shrink-0">`
                : `<span class="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 flex items-center justify-center font-semibold text-xs shrink-0">${escapeHtml((m.displayName || '?').charAt(0).toUpperCase())}</span>`;
            const statLine = `${m.uniqueCountries} países, ${m.totalCaptures} capturas, ${m.achievementCount} logros`;
            return `
                <div class="flex items-center justify-between gap-2 py-2.5 px-2 rounded ${m.isYou ? 'bg-primary-50/70 dark:bg-primary-900/20' : ''}">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="w-6 text-center text-sm font-semibold shrink-0">${rank}</span>
                        ${avatarHtml}
                        <div class="min-w-0">
                            <p class="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">${escapeHtml(m.displayName)}</p>
                            <p class="text-[11px] text-gray-500 dark:text-gray-400 truncate">${statLine}</p>
                        </div>
                    </div>
                    <div class="text-right shrink-0" title="País/org +10, captura +1, Jefe (A) +5, Reliquia +15, Patriota +5">
                        <div class="text-base font-semibold text-primary-700 dark:text-primary-400">${m.points}</div>
                        <div class="text-[10px] text-gray-500 dark:text-gray-400">pts</div>
                    </div>
                </div>
            `;
        }).join('');

        const pendingBannerHtml = lastPendingInviteBanner && lastPendingInviteBanner.groupId === group.id
            ? `
                <div class="mt-2 p-2.5 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span><strong>${escapeHtml(lastPendingInviteBanner.email)}</strong> quedó pendiente hasta que cree su cuenta.</span>
                    <button type="button" id="share-pending-banner-btn" class="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium shrink-0">Compartir invitación</button>
                </div>
            `
            : '';

        const pendingListHtml = pendingInvites.length > 0
            ? `
                <div class="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                    <p class="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">Pendientes (${pendingInvites.length})</p>
                    <ul class="space-y-1.5">
                        ${pendingInvites.map((inv) => `
                            <li class="flex items-center justify-between gap-2 text-xs">
                                <span class="text-gray-700 dark:text-gray-300 truncate">${escapeHtml(inv.email)}</span>
                                <div class="flex gap-1.5 shrink-0">
                                    <button type="button" data-share-invite-email="${escapeHtml(inv.email)}" class="px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-300">Compartir</button>
                                    <button type="button" data-cancel-invite="${escapeHtml(inv.id)}" aria-label="Cancelar invitación" class="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 hover:bg-red-200">✕</button>
                                </div>
                            </li>
                        `).join('')}
                    </ul>
                </div>
            `
            : '';

        // Show only the 5 most recent events
        const recentActivity = activity.slice(0, 5);
        const activityHtml = recentActivity.length === 0
            ? `<p class="text-xs text-gray-500 dark:text-gray-400">Sin actividad todavía.</p>`
            : `<ul class="space-y-2 text-xs">` + recentActivity.map((ev) => {
                if (ev.type === 'achievement') {
                    return `<li class="flex justify-between gap-2"><span class="text-gray-700 dark:text-gray-300"><strong>${escapeHtml(ev.displayName)}</strong> desbloqueó <strong>${escapeHtml(getAchievementLabel(ev.achievementId))}</strong></span><span class="text-gray-400 shrink-0">${escapeHtml(formatRelativeDate(ev.date))}</span></li>`;
                }
                const flag = getFlagForPatente(ev.patente);
                const car = [ev.carMake, ev.carModel].filter(Boolean).join(' ').trim();
                return `<li class="flex justify-between gap-2"><span class="text-gray-700 dark:text-gray-300"><strong>${escapeHtml(ev.displayName)}</strong> cazó ${escapeHtml(flag.emoji)} <strong>${escapeHtml(flag.shortName)}</strong> <span class="font-mono text-gray-500">(${escapeHtml(ev.patente)})</span>${car ? `, ${escapeHtml(car)}` : ''}</span><span class="text-gray-400 shrink-0">${escapeHtml(formatRelativeDate(ev.date))}</span></li>`;
            }).join('') + `</ul>`;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <button type="button" id="back-to-groups-btn" class="text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline">← Mis grupos</button>
                    <button type="button" id="leave-group-btn" class="text-xs px-2.5 py-1 rounded bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 hover:bg-red-200">Salir</button>
                </div>

                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                            <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">${escapeHtml(group.name)}</h2>
                            <p class="text-xs text-gray-500 dark:text-gray-400 font-mono">${escapeHtml(group.inviteCode)}</p>
                        </div>
                        <button type="button" id="share-group-link-btn" class="px-3 py-1.5 text-sm font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white shrink-0">Compartir link</button>
                    </div>

                    <form id="invite-member-form" class="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 flex gap-2">
                        <input type="email" id="invite-email-input" required placeholder="email@amigo.com"
                            class="flex-1 min-w-0 px-2.5 py-1.5 text-sm rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
                        <button type="submit" class="px-3 py-1.5 text-sm font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white shrink-0">Invitar</button>
                    </form>
                    ${pendingBannerHtml}
                    ${pendingListHtml}
                </div>

                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <div class="flex items-center justify-between gap-2 mb-3">
                        <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">Ranking</h3>
                        <select id="leaderboard-sort" class="text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                            <option value="points" ${leaderboardSort === 'points' ? 'selected' : ''}>Puntos</option>
                            <option value="countries" ${leaderboardSort === 'countries' ? 'selected' : ''}>Países</option>
                            <option value="captures" ${leaderboardSort === 'captures' ? 'selected' : ''}>Capturas</option>
                            <option value="achievements" ${leaderboardSort === 'achievements' ? 'selected' : ''}>Logros</option>
                        </select>
                    </div>
                    <div class="divide-y divide-gray-200 dark:divide-gray-700">
                        ${leaderboardHtml}
                    </div>
                </div>

                <div class="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4">
                    <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Actividad reciente</h3>
                    ${activityHtml}
                </div>
            </div>
        `;

        container.querySelector('#back-to-groups-btn')?.addEventListener('click', () => {
            selectedGroupId = null;
            lastPendingInviteBanner = null;
            void renderGroupsView(container, { showToastFn, showErrorFn, showConfirmDialogFn });
        });

        container.querySelector('#share-group-link-btn')?.addEventListener('click', () => {
            const text = buildInviteShareText({ groupName: group.name, inviteCode: group.inviteCode });
            void copyOrShareText(text, showToastFn);
        });

        container.querySelector('#share-pending-banner-btn')?.addEventListener('click', () => {
            if (!lastPendingInviteBanner) return;
            const text = buildInviteShareText({
                groupName: group.name,
                inviteCode: group.inviteCode,
                email: lastPendingInviteBanner.email,
            });
            void copyOrShareText(text, showToastFn);
        });

        container.querySelector('#leaderboard-sort')?.addEventListener('change', (e) => {
            leaderboardSort = e.target.value;
            void renderGroupDetail(container, groupId, { showToastFn, showErrorFn, showConfirmDialogFn });
        });

        container.querySelector('#invite-member-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = container.querySelector('#invite-email-input')?.value?.trim() || '';
            if (!email) return;
            try {
                const res = await apiFetch(`/api/groups/${encodeURIComponent(groupId)}/invite`, {
                    method: 'POST',
                    body: { email },
                });
                if (res.status === 'added') {
                    lastPendingInviteBanner = null;
                    showToastFn(`${res.displayName || res.email} agregado`);
                } else if (res.status === 'already_member') {
                    lastPendingInviteBanner = null;
                    showToastFn(`${res.email} ya está en el grupo`);
                } else {
                    lastPendingInviteBanner = { groupId, email: res.email };
                    showToastFn(`${res.email} quedó pendiente`);
                }
                await renderGroupDetail(container, groupId, { showToastFn, showErrorFn, showConfirmDialogFn });
            } catch (err) {
                showErrorFn(err instanceof Error ? err.message : 'No se pudo invitar');
            }
        });

        container.querySelectorAll('[data-share-invite-email]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const text = buildInviteShareText({
                    groupName: group.name,
                    inviteCode: group.inviteCode,
                    email: btn.dataset.shareInviteEmail,
                });
                void copyOrShareText(text, showToastFn);
            });
        });

        container.querySelectorAll('[data-cancel-invite]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                try {
                    await apiFetch(`/api/groups/${encodeURIComponent(groupId)}/invites/${encodeURIComponent(btn.dataset.cancelInvite)}`, {
                        method: 'DELETE',
                    });
                    showToastFn('Invitación cancelada');
                    await renderGroupDetail(container, groupId, { showToastFn, showErrorFn, showConfirmDialogFn });
                } catch (err) {
                    showErrorFn(err instanceof Error ? err.message : 'No se pudo cancelar la invitación');
                }
            });
        });

        container.querySelector('#leave-group-btn')?.addEventListener('click', () => {
            const doLeave = async () => {
                try {
                    await apiFetch(`/api/groups/${encodeURIComponent(groupId)}/leave`, { method: 'DELETE' });
                    selectedGroupId = null;
                    lastPendingInviteBanner = null;
                    showToastFn(`Saliste de "${group.name}"`);
                    await renderGroupsView(container, { showToastFn, showErrorFn, showConfirmDialogFn });
                } catch (err) {
                    showErrorFn(err instanceof Error ? err.message : 'No se pudo salir del grupo');
                }
            };
            if (typeof showConfirmDialogFn === 'function') {
                showConfirmDialogFn(
                    '¿Salir del grupo?',
                    `Vas a salir de "${group.name}". Si sos el último miembro, el grupo se elimina.`,
                    () => { void doLeave(); }
                );
            } else {
                void doLeave();
            }
        });
    } catch (err) {
        selectedGroupId = null;
        showErrorFn(err instanceof Error ? err.message : 'No se pudo abrir el grupo');
        await renderGroupsView(container, { showToastFn, showErrorFn, showConfirmDialogFn });
    }
}
