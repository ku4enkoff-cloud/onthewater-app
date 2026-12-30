const { verifyToken } = require('./utils/jwt');
const { pool } = require('./db');

/**
 * Realtime-канал: каждый авторизованный клиент сидит в комнате user_<id>.
 * Сообщения отправляются через REST (routes/chats.js), который эмитит событие chat:message в комнаты участников.
 */
module.exports = function (io) {
    io.use(async (socket, next) => {
        const token = socket.handshake.auth && socket.handshake.auth.token;
        if (!token) return next(new Error('Authentication Error'));
        try {
            const decoded = verifyToken(token);
            const { rows } = await pool.query(
                'SELECT id, suspended_at, COALESCE(token_version, 0) AS token_version FROM users WHERE id = $1',
                [decoded.id]
            );
            const user = rows[0];
            if (!user || user.suspended_at) return next(new Error('Authentication Error'));
            if (Number(decoded.tv || 0) !== Number(user.token_version || 0)) {
                return next(new Error('Authentication Error'));
            }
            socket.user = { id: user.id };
            next();
        } catch (err) {
            next(new Error('Authentication Error'));
        }
    });

    io.on('connection', (socket) => {
        socket.join(`user_${socket.user.id}`);
    });
};
