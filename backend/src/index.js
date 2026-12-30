require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const { createServer } = require('http');
const { Server } = require('socket.io');

const app = express();
// За Nginx: доверять X-Forwarded-For (иначе express-rate-limit падает с ERR_ERL_UNEXPECTED_X_FORWARDED_FOR)
app.set('trust proxy', 1);
const httpServer = createServer(app);

if (!process.env.JWT_SECRET) {
    console.error('FATAL ERROR: JWT_SECRET is not defined in .env');
    process.exit(1);
}

const defaultOrigins = [
    'https://onthewater.ru',
    'https://www.onthewater.ru',
    'https://admin.onthewater.ru',
    'capacitor://localhost',
    'http://localhost',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://localhost:5176',
];

function resolveAllowedOrigins() {
    const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
    if (!raw || raw === '*') {
        if (raw === '*') {
            console.warn('ALLOWED_ORIGINS=* ignored — using default allowlist');
        }
        return defaultOrigins;
    }
    const list = raw.split(',').map((o) => o.trim()).filter(Boolean);
    if (list.includes('*')) {
        console.warn('ALLOWED_ORIGINS contains * — using default allowlist');
        return defaultOrigins;
    }
    return list;
}

const allowedOrigins = resolveAllowedOrigins();

const io = new Server(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
});
app.set('io', io);
require('./realtime').setIO(io);

try {
    const { createAdapter } = require('@socket.io/redis-adapter');
    const redis = require('./redis');
    const pubClient = redis;
    const subClient = pubClient.duplicate();
    io.adapter(createAdapter(pubClient, subClient));
    console.log('Redis adapter for Socket.IO подключен');
} catch (err) {
    console.warn('Redis недоступен. Socket.IO работает в режиме одного экземпляра.');
}

try {
    require('./chat')(io);
} catch (_) {}

const uploadsDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.use(helmet());
app.use(cors({
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
    },
    credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(uploadsDir));

const { apiLimiter, publicReadLimiter } = require('./middleware/rateLimiter');
app.use(publicReadLimiter);
app.use(apiLimiter);

function exposeInternalApiInfo() {
    return process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
}

app.get('/', (req, res) => {
    if (!exposeInternalApiInfo()) {
        return res.json({ status: 'ok' });
    }
    res.json({
        name: 'BoatRent API',
        status: 'ok',
        version: '1.0',
        docs: 'See /health, /auth, /boats, /bookings, /chats, /owner',
    });
});
app.get('/health', (req, res) => res.json({ ok: true }));

// Подсказки городов через OpenStreetMap Nominatim (без ключа)
const NOMINATIM_UA = 'ONTHEWATER/1.0 (contact@onthewater.ru)';

function mapNominatimToSuggest(nominatimList) {
    const seen = new Set();
    return (nominatimList || []).filter((item) => {
        const name = (item.address?.city || item.address?.town || item.address?.state || item.address?.country || item.display_name || '').trim();
        const key = name.toLowerCase();
        if (!name || seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0, 10).map((item) => ({
        title: { text: (item.address?.city || item.address?.town || item.address?.state || item.address?.country || item.display_name || '').trim() },
    }));
}

app.get('/suggest', async (req, res) => {
    const text = (req.query.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Missing text' });
    try {
        const q = new URLSearchParams({
            q: text,
            format: 'json',
            addressdetails: 1,
            limit: 10,
            countrycodes: 'ru',
        });
        const r = await fetch(`https://nominatim.openstreetmap.org/search?${q.toString()}`, {
            headers: { 'User-Agent': NOMINATIM_UA },
        });
        const list = await r.json().catch(() => []);
        const results = mapNominatimToSuggest(Array.isArray(list) ? list : []);
        res.json({ results });
    } catch (e) {
        console.warn('[suggest] Nominatim error:', e?.message || e);
        res.status(502).json({ error: 'Suggest unavailable' });
    }
});

const authRoutes = require('./routes/auth');
const boatRoutes = require('./routes/boats');
const chatRoutes = require('./routes/chats');
const bookingRoutes = require('./routes/bookings');
const ownerRoutes = require('./routes/owner');
const adminRoutes = require('./routes/admin');
const boatTypesRoutes = require('./routes/boatTypes');
const destinationsRoutes = require('./routes/destinations');
const amenitiesRoutes = require('./routes/amenities');
const legalDocumentsRoutes = require('./routes/legalDocuments');
const moderationRoutes = require('./routes/moderation');

app.use('/auth', authRoutes);
app.use('/moderation', moderationRoutes);
app.use('/boats', boatRoutes);
app.use('/chats', chatRoutes);
app.use('/bookings', bookingRoutes);
app.use('/owner', ownerRoutes);
app.use('/admin', adminRoutes);
app.use('/boat-types', boatTypesRoutes);
app.use('/destinations', destinationsRoutes);
app.use('/amenities', amenitiesRoutes);
app.use('/legal-documents', legalDocumentsRoutes);

app.use((req, res) => {
    if (!exposeInternalApiInfo()) {
        return res.status(404).json({ error: 'Not Found' });
    }
    res.status(404).json({ error: 'Not Found', path: req.path, hint: 'Use / or /health, /auth, /boats, etc.' });
});

app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
        return res.status(400).json({ error: 'Некорректный запрос' });
    }
    console.error('[Global Error]', err.stack);
    const showDetail = exposeInternalApiInfo() && process.env.EXPOSE_ERROR_DETAIL !== '0';
    const detail = showDetail && err.message ? err.message : null;
    res.status(500).json({
        error: 'Внутренняя ошибка сервера',
        ...(detail && { detail }),
    });
});

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

function tryListen(port, maxAttempts = 3) {
    if (port - PORT >= maxAttempts) {
        console.error(`Не удалось запустить сервер. Порты ${PORT}-${port - 1} заняты.`);
        process.exit(1);
    }
    const server = httpServer.listen(port, HOST, () => {
        console.log(`BoatRent API: http://localhost:${port}`);
        if (HOST === '0.0.0.0') {
            console.log('Доступен в сети. Для телефона используйте в .env адрес: http://IP_ЭТОГО_ПК:' + port);
        }
        if (port !== PORT) {
            console.warn(`Порт ${PORT} занят, использован порт ${port}.`);
        }
    });
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            tryListen(port + 1, maxAttempts);
        } else {
            throw err;
        }
    });
}

tryListen(PORT);
