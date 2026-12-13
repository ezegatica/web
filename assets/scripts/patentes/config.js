/**
 * Runtime environment configuration for Patentes Diplomáticas.
 * Pure static HTML/JS apps on Vercel don't receive process.env, so we resolve
 * environment, SSO origin, and Saul sync API URL deterministically from hostname.
 */

/**
 * @param {string} [hostname]
 * @returns {{ environment: 'local' | 'production' | 'preview', ssoOrigin: string, syncApiUrl: string }}
 */
export function getRuntimeConfig(hostname = window.location.hostname) {
    const normalized = (hostname || '').toLowerCase();

    if (normalized === 'localhost' || normalized === '127.0.0.1') {
        return {
            environment: 'local',
            ssoOrigin: 'http://localhost:5173',
            syncApiUrl: 'http://localhost:8789',
        };
    }

    if (normalized === 'ezegatica.com' || normalized === 'www.ezegatica.com') {
        return {
            environment: 'production',
            ssoOrigin: 'https://sso.eze.net.ar',
            syncApiUrl: 'https://saul.eze.net.ar',
        };
    }

    return {
        environment: 'preview',
        ssoOrigin: 'https://sso.eze.net.ar',
        syncApiUrl: 'https://saul.eze.net.ar',
    };
}
