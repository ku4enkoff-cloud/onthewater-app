const { verifyToken } = require('../utils/jwt');
const { pool } = require('../db');
const { readAdminCookie } = require('../utils/adminCookie');

function extractToken(req) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return { token: authHeader.split(' ')[1], via: 'bearer' };
    }
    const cookieToken = readAdminCookie(req);
    if (cookieToken) return { token: cookieToken, via: 'cookie' };
    return { token: '', via: '' };
}

function tokenVersionOf(row) {
    const n = Number(row?.token_version);
    return Number.isFinite(n) ? n : 0;
}

const authenticate = async (req, res, next) => {
    try {
        const { token, via } = extractToken(req);
        if (!token) {
            return res.status(401).json({ error: 'Необходимо авторизоваться. Токен отсутствует.' });
        }
        if (via === 'cookie' && req.headers['x-otw-admin'] !== '1') {
            return res.status(401).json({ error: 'Недействительный или истекший токен.' });
        }

        const decoded = verifyToken(token);

        const { rows } = await pool.query(
            `SELECT id, email, name, first_name, last_name, phone, role, email_verified,
                    birthdate, about, address_line, address_city, address_zip, address_country,
                    avatar, created_at, terms_accepted_at, suspended_at,
                    COALESCE(token_version, 0) AS token_version
             FROM users WHERE id = $1`,
            [decoded.id]
        );
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Пользователь не найден.' });
        }
        if (rows[0].suspended_at) {
            return res.status(403).json({ error: 'Аккаунт ограничен модератором.' });
        }
        if (Number(decoded.tv || 0) !== tokenVersionOf(rows[0])) {
            return res.status(401).json({ error: 'Недействительный или истекший токен.' });
        }
        if (via === 'cookie' && rows[0].role !== 'admin') {
            return res.status(403).json({ error: 'Доступ только для администратора' });
        }

        req.user = rows[0];
        req.authVia = via;
        next();
    } catch (error) {
        return res.status(401).json({ error: 'Недействительный или истекший токен.' });
    }
};

const requireRole = (roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Доступ запрещен. Недостаточно прав.' });
        }
        next();
    };
};

const adminMiddleware = (req, res, next) => {
    if (req.user && req.user.role === 'admin') return next();
    return res.status(403).json({ error: 'Доступ только для администратора' });
};

const optionalAuth = async (req, res, next) => {
    try {
        const { token } = extractToken(req);
        if (!token) return next();
        const decoded = verifyToken(token);
        const { rows } = await pool.query(
            'SELECT id, email, name, role, COALESCE(token_version, 0) AS token_version FROM users WHERE id = $1',
            [decoded.id]
        );
        if (rows.length > 0 && Number(decoded.tv || 0) === tokenVersionOf(rows[0])) {
            req.user = rows[0];
        }
    } catch (_) {}
    next();
};

module.exports = {
    authenticate,
    requireRole,
    adminMiddleware,
    optionalAuth,
};
