const COOKIE_NAME = 'otw_admin';

function readCookie(req, name) {
    const raw = String(req.headers.cookie || '');
    if (!raw) return '';
    const parts = raw.split(';');
    for (const part of parts) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        if (key !== name) continue;
        try {
            return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
            return part.slice(idx + 1).trim();
        }
    }
    return '';
}

function adminCookieHeader(token, { clear = false } = {}) {
    const production = process.env.NODE_ENV === 'production';
    const parts = [
        `${COOKIE_NAME}=${clear ? '' : encodeURIComponent(token || '')}`,
        'HttpOnly',
        'Path=/',
        'SameSite=Lax',
        clear ? 'Max-Age=0' : `Max-Age=${12 * 60 * 60}`,
    ];
    if (production) parts.push('Secure');
    return parts.join('; ');
}

function readAdminCookie(req) {
    return readCookie(req, COOKIE_NAME);
}

module.exports = {
    COOKIE_NAME,
    adminCookieHeader,
    readAdminCookie,
};
