const express = require('express');
const path = require('path');
const { pool } = require('../db');
const { authenticate, requireRole, optionalAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { processUploadedImages } = require('../middleware/imageProcessor');
const { parseListPaging, wantsListEnvelope, sendList } = require('../utils/listPaging');

const router = express.Router();

router.use(optionalAuth);

function getPhotoUrl(file) {
    if (!file) return null;
    if (file.location) return file.location;
    if (file.filename) return '/uploads/' + path.basename(file.filename);
    return null;
}

function keepPublicVideoUris(list) {
    if (!Array.isArray(list)) return [];
    return list
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .filter((x) => !x.startsWith('file://') && !x.startsWith('content://'));
}

function publicOwnerDisplayName(user) {
    const fromName = user?.name && String(user.name).trim();
    if (fromName && !fromName.includes('@')) return fromName;
    const fromParts = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
    if (fromParts && !fromParts.includes('@')) return fromParts;
    return 'Владелец';
}

function sanitizePublicOwnerName(name) {
    const value = String(name || '').trim();
    if (!value || value.includes('@')) return 'Владелец';
    return value;
}

async function ensureTypeNames(boats) {
    if (!boats || boats.length === 0) return boats;
    const needType = boats.filter((b) => !b.type_name || String(b.type_name).trim() === '');
    if (needType.length === 0) return boats;
    const typeIds = [...new Set(needType.map((b) => b.type_id).filter(Boolean).map(String))];
    if (typeIds.length === 0) return boats;
    const { rows: types } = await pool.query(
        'SELECT id, name FROM boat_types WHERE id::text = ANY($1)',
        [typeIds]
    );
    const map = Object.fromEntries(types.map((t) => [String(t.id), t.name || 'Катер']));
    for (const b of needType) {
        if (b.type_id) b.type_name = map[String(b.type_id)] || 'Катер';
    }
    return boats;
}

async function attachLiveBookingsCount(boats) {
    if (!Array.isArray(boats) || boats.length === 0) return boats;
    const ids = [...new Set(boats.map((b) => parseInt(b?.id, 10)).filter((v) => Number.isFinite(v)))];
    if (ids.length === 0) return boats;

    const { rows } = await pool.query(
        `SELECT boat_id, COUNT(*)::int AS cnt
         FROM bookings
         WHERE boat_id = ANY($1)
           AND status IN ('pending', 'confirmed', 'completed')
         GROUP BY boat_id`,
        [ids]
    );
    const byBoatId = new Map(rows.map((r) => [Number(r.boat_id), Number(r.cnt) || 0]));
    for (const boat of boats) {
        const id = Number(boat?.id);
        boat.bookings_count = byBoatId.get(id) ?? 0;
    }
    return boats;
}

async function getOwnerResponseRate(ownerId) {
    const oid = parseInt(ownerId, 10);
    if (!Number.isFinite(oid)) return null;

    const { rows: bookingAggRows } = await pool.query(
        `SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status IN ('confirmed', 'completed', 'cancelled'))::int AS processed
         FROM bookings
         WHERE owner_id = $1`,
        [oid]
    );
    const bookingTotal = Number(bookingAggRows[0]?.total || 0);
    const bookingProcessed = Number(bookingAggRows[0]?.processed || 0);
    const bookingRate = bookingTotal > 0 ? Math.round((bookingProcessed / bookingTotal) * 100) : null;

    const { rows: msgAggRows } = await pool.query(
        `WITH incoming AS (
            SELECT m.id, m.chat_id, m.created_at
            FROM messages m
            JOIN chats c ON c.id = m.chat_id
            WHERE c.owner_id = $1 AND m.sender = 'me'
         ),
         first_reply AS (
            SELECT i.id AS incoming_id,
                   MIN(m2.created_at) AS reply_at
            FROM incoming i
            LEFT JOIN messages m2
              ON m2.chat_id = i.chat_id
             AND m2.sender = 'owner'
             AND m2.created_at > i.created_at
            GROUP BY i.id
         )
         SELECT
            COUNT(*)::int AS total_incoming,
            COUNT(*) FILTER (
                WHERE reply_at IS NOT NULL
                  AND EXTRACT(EPOCH FROM (reply_at - (SELECT created_at FROM incoming WHERE id = incoming_id))) <= 3600
            )::int AS fast_replied
         FROM first_reply`,
        [oid]
    );
    const incomingTotal = Number(msgAggRows[0]?.total_incoming || 0);
    const fastReplied = Number(msgAggRows[0]?.fast_replied || 0);
    const messageRate = incomingTotal > 0 ? Math.round((fastReplied / incomingTotal) * 100) : null;

    if (bookingRate != null && messageRate != null) return Math.round((bookingRate + messageRate) / 2);
    if (bookingRate != null) return bookingRate;
    if (messageRate != null) return messageRate;
    return null;
}

router.get('/', async (req, res, next) => {
    try {
        const { lat, lng, radius, popular, region, city } = req.query;
        const user = req.user || null;
        const isPopular = Boolean(popular);
        const paging = isPopular
            ? parseListPaging(req.query, { defaultLimit: 10, maxLimit: 500 })
            : parseListPaging(req.query, { defaultLimit: 200, maxLimit: 200 });

        let whereSql;
        let params;
        let orderSql;
        if (user && user.role === 'owner' && lat == null && lng == null && !popular && !region && !city) {
            whereSql = 'status != $1 AND owner_id = $2';
            params = ['deleted', user.id];
            orderSql = 'ORDER BY id';
        } else if (region && String(region).trim()) {
            const regionVal = String(region).trim();
            if (regionVal.toLowerCase() === 'московская область') {
                whereSql = "status = 'active' AND LOWER(TRIM(COALESCE(location_region, ''))) = LOWER($1) AND LOWER(TRIM(COALESCE(location_city, ''))) != 'москва'";
            } else {
                whereSql = "status = 'active' AND LOWER(TRIM(COALESCE(location_region, ''))) = LOWER($1)";
            }
            params = [regionVal];
            orderSql = 'ORDER BY COALESCE(bookings_count, 0) DESC, id';
        } else if (city && String(city).trim()) {
            whereSql = "status = 'active' AND LOWER(TRIM(COALESCE(location_city, ''))) = LOWER($1)";
            params = [String(city).trim()];
            orderSql = 'ORDER BY COALESCE(bookings_count, 0) DESC, id';
        } else if (popular) {
            whereSql = "status = 'active'";
            params = [];
            orderSql = 'ORDER BY COALESCE(bookings_count, 0) DESC, id';
        } else if (lat != null && lng != null) {
            const latF = parseFloat(lat);
            const lngF = parseFloat(lng);
            const rad = radius ? parseFloat(radius) : 50;
            whereSql = "status = 'active' AND lat IS NOT NULL AND lng IS NOT NULL AND (|/ ((lat - $1)^2 + (lng - $2)^2)) * 111 <= $3";
            params = [latF, lngF, rad];
            orderSql = 'ORDER BY id';
        } else {
            whereSql = "status = 'active'";
            params = [];
            orderSql = 'ORDER BY COALESCE(bookings_count, 0) DESC, id';
        }

        const limitIdx = params.length + 1;
        const offsetIdx = params.length + 2;
        const { rows } = await pool.query(
            `SELECT * FROM boats WHERE ${whereSql} ${orderSql} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            [...params, paging.limit, paging.offset]
        );
        await ensureTypeNames(rows);
        await attachLiveBookingsCount(rows);
        for (const boat of rows) {
            boat.owner_name = sanitizePublicOwnerName(boat.owner_name);
        }

        let total = rows.length;
        if (wantsListEnvelope(req.query)) {
            const countRes = await pool.query(
                `SELECT COUNT(*)::int AS total FROM boats WHERE ${whereSql}`,
                params
            );
            total = countRes.rows[0]?.total || 0;
        }
        sendList(res, rows, paging, total, req.query);
    } catch (err) {
        next(err);
    }
});

router.get('/cities', async (req, res, next) => {
    try {
        const { rows } = await pool.query(
            `SELECT DISTINCT location_city AS city FROM boats WHERE status = 'active' AND location_city IS NOT NULL AND TRIM(COALESCE(location_city, '')) <> '' ORDER BY location_city`
        );
        res.json(rows.map((r) => (r?.city ? String(r.city).trim() : null)).filter(Boolean));
    } catch (err) {
        next(err);
    }
});

router.get('/regions', async (req, res, next) => {
    try {
        const { rows } = await pool.query(
            `SELECT DISTINCT location_region AS region FROM boats WHERE status = 'active' AND location_region IS NOT NULL AND TRIM(COALESCE(location_region, '')) <> '' ORDER BY location_region`
        );
        res.json(rows.map((r) => (r?.region ? String(r.region).trim() : null)).filter(Boolean));
    } catch (err) {
        console.warn('GET /boats/regions error:', err.message);
        res.json([]);
    }
});

/** Занятые интервалы катера на дату. GET /boats/:id/availability?date=YYYY-MM-DD */
router.get('/:id/availability', async (req, res, next) => {
    try {
        const boatId = parseInt(req.params.id, 10);
        const dateStr = (req.query.date || '').trim();
        if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
            return res.status(400).json({ error: 'Укажите дату в формате YYYY-MM-DD' });
        }
        const { rows } = await pool.query(
            `SELECT
               to_char(start_at AT TIME ZONE 'Europe/Moscow', 'HH24:MI') AS start_time,
               to_char(start_at AT TIME ZONE 'Europe/Moscow' + (COALESCE(hours, 120)::int * interval '1 minute'), 'HH24:MI') AS end_time
             FROM bookings
             WHERE boat_id = $1 AND status IN ('confirmed', 'pending')
               AND (start_at AT TIME ZONE 'Europe/Moscow')::date = $2::date
             ORDER BY start_at`,
            [boatId, dateStr]
        );
        const intervals = rows.map((r) => ({
            start: r.start_time || '00:00',
            end: r.end_time || '00:00',
        }));
        res.json({ busy: intervals });
    } catch (err) {
        next(err);
    }
});

router.get('/:id', async (req, res, next) => {
    try {
        const boatId = parseInt(req.params.id, 10);
        const { rows } = await pool.query('SELECT * FROM boats WHERE id = $1', [boatId]);
        if (rows.length === 0) return res.status(404).json({ error: 'Катер не найден' });
        const boat = rows[0];
        const viewer = req.user;
        const isOwner = viewer && boat.owner_id && Number(boat.owner_id) === Number(viewer.id);
        if (!isOwner && boat.status !== 'active') {
            return res.status(404).json({ error: 'Катер не найден' });
        }
        // Публично отдаём только имя владельца, без email.
        if (boat.owner_id) {
            const { rows: userRows } = await pool.query(
                'SELECT name, first_name, last_name, avatar FROM users WHERE id = $1',
                [boat.owner_id]
            );
            if (userRows.length > 0) {
                const u = userRows[0];
                boat.owner_name = publicOwnerDisplayName(u);
                boat.owner_avatar = u.avatar || null;
            } else {
                boat.owner_name = sanitizePublicOwnerName(boat.owner_name);
            }
        } else {
            boat.owner_name = sanitizePublicOwnerName(boat.owner_name);
        }
        boat.response_rate = await getOwnerResponseRate(boat.owner_id);
        await ensureTypeNames([boat]);
        await attachLiveBookingsCount([boat]);
        res.json({
            manufacturer: '', model: '', year: '', location_country: '', location_region: '',
            location_address: '', location_yacht_club: '', rules: '', payment_policy: '', cancellation_policy: '',
            schedule_work_days: null, schedule_weekday_hours: null,
            schedule_weekend_hours: null, schedule_min_duration: 60,
            price_tiers: [], video_uris: [],
            ...boat,
        });
    } catch (err) {
        next(err);
    }
});

router.get('/:id/reviews', async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const paging = parseListPaging(req.query, { defaultLimit: 100, maxLimit: 200 });
        const whereSql = `r.boat_id = $1
               AND (r.status = 'approved' OR r.status IS NULL)
               AND COALESCE(r.spam, false) = false
               AND (r.user_id IS NULL OR r.user_id IS DISTINCT FROM b.owner_id)`;
        const { rows } = await pool.query(
            `SELECT r.* FROM reviews r
             JOIN boats b ON b.id = r.boat_id
             WHERE ${whereSql}
             ORDER BY r.created_at DESC
             LIMIT $2 OFFSET $3`,
            [id, paging.limit, paging.offset]
        );
        let total = rows.length;
        if (wantsListEnvelope(req.query)) {
            const countRes = await pool.query(
                `SELECT COUNT(*)::int AS total FROM reviews r
                 JOIN boats b ON b.id = r.boat_id
                 WHERE ${whereSql}`,
                [id]
            );
            total = countRes.rows[0]?.total || 0;
        }
        sendList(res, rows, paging, total, req.query);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/reviews', authenticate, async (req, res, next) => {
    try {
        const boatId = parseInt(req.params.id, 10);
        if (Number.isNaN(boatId)) return res.status(400).json({ error: 'Неверный идентификатор катера' });

        const userId = parseInt(req.user.id, 10);
        if (Number.isNaN(userId)) return res.status(401).json({ error: 'Ошибка авторизации' });

        const { rating, text } = req.body || {};
        const r = Math.min(5, Math.max(1, parseInt(rating, 10) || 5));
        const textStr = typeof text === 'string' ? text.trim() : '';
        if (textStr.length < 20) {
            return res.status(400).json({ error: 'Текст отзыва должен быть не короче 20 символов' });
        }

        const userDisplayName = [req.user.name, req.user.first_name, req.user.last_name].filter(Boolean).join(' ').trim() || 'Гость';

        const { rows: boatRows } = await pool.query('SELECT id, owner_id FROM boats WHERE id = $1', [boatId]);
        if (boatRows.length === 0) return res.status(404).json({ error: 'Катер не найден' });
        if (Number(boatRows[0].owner_id) === userId) {
            return res.status(400).json({ error: 'Нельзя оставить отзыв на своё судно' });
        }

        const { rows: existing } = await pool.query(
            'SELECT id, status FROM reviews WHERE boat_id = $1 AND user_id = $2',
            [boatId, userId]
        );
        const activeStatuses = ['approved', 'pending'];
        const isActive = existing.length > 0 && activeStatuses.includes((existing[0].status || '').toLowerCase());
        if (isActive) return res.status(400).json({ error: 'Вы уже оставили отзыв на этот катер' });

        const { rows: recent } = await pool.query(
            `SELECT COUNT(*) FROM reviews WHERE user_id = $1 AND created_at > NOW() - INTERVAL '5 minutes'`,
            [userId]
        );
        if (parseInt(recent[0].count, 10) > 0) {
            return res.status(429).json({ error: 'Вы слишком часто оставляете отзывы. Попробуйте чуть позже.' });
        }

        if (existing.length > 0) {
            // Отзыв был отклонён или удалён — обновляем запись и отправляем на модерацию снова
            const { rows: updated } = await pool.query(
                `UPDATE reviews SET user_name = $1, rating = $2, text = $3, status = 'pending', spam = false WHERE id = $4 RETURNING *`,
                [userDisplayName, r, textStr || null, existing[0].id]
            );
            return res.status(201).json({ ok: true, review: updated[0] });
        }

        const { rows: inserted } = await pool.query(
            'INSERT INTO reviews (boat_id, user_id, user_name, rating, text, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [boatId, userId, userDisplayName, r, textStr || null, 'pending']
        );

        res.status(201).json({ ok: true, review: inserted[0] });
    } catch (err) {
        console.error('POST /boats/:id/reviews error:', err.message || err);
        if (err.code === '23503') {
            return res.status(400).json({ error: 'Катер или пользователь не найден' });
        }
        if (err.code === '23505') {
            return res.status(400).json({ error: 'Вы уже оставили отзыв на этот катер' });
        }
        next(err);
    }
});

function uploadBoatMedia(req, res, next) {
    upload.fields([
        { name: 'photos', maxCount: 10 },
        { name: 'videos', maxCount: 3 },
    ])(req, res, (err) => {
        if (err) {
            console.error('[POST /boats] multer:', err.message);
            return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' });
        }
        next();
    });
}

router.post(
    '/',
    authenticate,
    requireRole(['owner']),
    uploadBoatMedia,
    processUploadedImages,
    async (req, res, next) => {
    try {
        const body = req.body || {};
        const photoFiles = (req.files?.photos || []).map(getPhotoUrl);
        const photos = photoFiles.length ? photoFiles : ['https://placehold.co/400x300/png'];
        const uploadedVideoFiles = (req.files?.videos || []).map(getPhotoUrl).filter(Boolean);

        let amenities = [];
        if (body.amenities) {
            try { amenities = typeof body.amenities === 'string' ? JSON.parse(body.amenities) : body.amenities; } catch (_) {}
        }
        if (!Array.isArray(amenities)) amenities = [];

        const safeJson = (val, def) => {
            if (!val) return def;
            try {
                const parsed = typeof val === 'string' ? JSON.parse(val) : val;
                return typeof parsed === 'object' ? parsed : def;
            } catch (_) { return def; }
        };
        const scheduleWorkDays = safeJson(body.schedule_work_days, null);
        const scheduleWeekdayHours = safeJson(body.schedule_weekday_hours, null);
        const scheduleWeekendHours = safeJson(body.schedule_weekend_hours, null);
        const priceTiers = safeJson(body.price_tiers, '[]');
        const videoUrisFromBody = keepPublicVideoUris(safeJson(body.video_uris, '[]'));
        const videoUris = [...videoUrisFromBody, ...uploadedVideoFiles];

        const { rows } = await pool.query(`
            INSERT INTO boats (owner_id, owner_name, title, description, type_id, type_name, manufacturer, model, year, length_m, capacity, location_country, location_region, location_city, location_address, location_yacht_club, lat, lng, price_per_hour, price_per_day, captain_included, has_captain_option, rules, payment_policy, cancellation_policy, photos, amenities, schedule_work_days, schedule_weekday_hours, schedule_weekend_hours, schedule_min_duration, price_tiers, price_weekend, video_uris, status, rating, reviews_count, bookings_count)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38)
            RETURNING *
        `, [
            req.user.id, req.user.name, body.title || 'Без названия', body.description || '',
            body.type_id || '1', body.type_name || 'Катер', body.manufacturer || '', body.model || '',
            body.year || '', body.length_m || '', body.capacity || '0',
            body.location_country || '', body.location_region || '', body.location_city || 'Москва', body.location_address || '', body.location_yacht_club || '',
            parseFloat(body.lat) || 55.75, parseFloat(body.lng) || 37.62,
            body.price_per_hour || '0', body.price_per_day || '',
            body.captain_included === '1', body.has_captain_option === '1',
            body.rules || '', body.payment_policy || '', body.cancellation_policy || '',
            JSON.stringify(photos), JSON.stringify(amenities),
            scheduleWorkDays, scheduleWeekdayHours, scheduleWeekendHours,
            body.schedule_min_duration ? parseInt(body.schedule_min_duration, 10) : 60,
            typeof priceTiers === 'string' ? priceTiers : JSON.stringify(priceTiers),
            body.price_weekend !== undefined ? String(body.price_weekend).trim() : '',
            JSON.stringify(videoUris),
            'moderation', 0, 0, 0,
        ]);

        res.status(201).json(rows[0]);
    } catch (err) {
        console.error('[POST /boats]', err.message, err.code || '');
        if (err.code === '23503') {
            return res.status(400).json({ error: 'Некорректные данные (пользователь или связь)' });
        }
        if (err.code === '23502' || err.code === '23514') {
            return res.status(400).json({ error: 'Не хватает обязательных полей для сохранения катера' });
        }
        next(err);
    }
});

router.patch('/:id', authenticate, requireRole(['owner']), (req, res, next) => {
    upload.fields([
        { name: 'photos', maxCount: 10 },
        { name: 'videos', maxCount: 3 },
    ])(req, res, (err) => {
        if (err) {
            return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' });
        }
        processUploadedImages(req, res, next);
    });
}, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { rows: existing } = await pool.query('SELECT * FROM boats WHERE id = $1', [id]);
        if (existing.length === 0) return res.status(404).json({ error: 'Катер не найден' });
        const boat = existing[0];
        if (boat.owner_id !== req.user.id) return res.status(403).json({ error: 'Нет прав на редактирование' });

        const body = req.body || {};
        let existingPhotos = boat.photos || [];
        if (body.photo_urls) {
            try { existingPhotos = JSON.parse(body.photo_urls); } catch (_) {}
        }
        if (!Array.isArray(existingPhotos)) existingPhotos = [];
        const newFiles = (req.files?.photos || []).map(getPhotoUrl).filter(Boolean);
        const combinedPhotos = [...existingPhotos, ...newFiles];
        const newVideoFiles = (req.files?.videos || []).map(getPhotoUrl).filter(Boolean);

        const sets = [];
        const vals = [];
        let idx = 1;
        const textFields = ['title', 'description', 'type_id', 'type_name', 'manufacturer', 'model', 'year', 'length_m', 'capacity', 'location_country', 'location_region', 'location_city', 'location_address', 'location_yacht_club', 'price_per_hour', 'price_per_day', 'price_weekend', 'rules', 'payment_policy', 'cancellation_policy'];
        for (const f of textFields) {
            if (body[f] !== undefined) {
                sets.push(`${f} = $${idx++}`);
                vals.push(body[f]);
            }
        }
        if (body.lat !== undefined) { sets.push(`lat = $${idx++}`); vals.push(parseFloat(body.lat) || boat.lat); }
        if (body.lng !== undefined) { sets.push(`lng = $${idx++}`); vals.push(parseFloat(body.lng) || boat.lng); }
        if (body.captain_included !== undefined) { sets.push(`captain_included = $${idx++}`); vals.push(body.captain_included === '1' || body.captain_included === true); }
        if (body.has_captain_option !== undefined) { sets.push(`has_captain_option = $${idx++}`); vals.push(body.has_captain_option === '1' || body.has_captain_option === true); }
        if (combinedPhotos.length > 0) {
            sets.push(`photos = $${idx++}`);
            vals.push(JSON.stringify(combinedPhotos));
        }
        if (body.amenities !== undefined) {
            let am = [];
            try { am = typeof body.amenities === 'string' ? JSON.parse(body.amenities) : body.amenities; } catch (_) {}
            if (!Array.isArray(am)) am = [];
            sets.push(`amenities = $${idx++}`);
            vals.push(JSON.stringify(am));
        }
        const jsonFields = ['schedule_work_days', 'schedule_weekday_hours', 'schedule_weekend_hours', 'price_tiers', 'video_uris'];
        for (const f of jsonFields) {
            if (body[f] !== undefined) {
                sets.push(`${f} = $${idx++}`);
                let parsed = body[f];
                if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch (_) {} }
                if (f === 'video_uris') {
                    const safeVideos = keepPublicVideoUris(parsed);
                    vals.push(JSON.stringify([...safeVideos, ...newVideoFiles]));
                } else {
                    vals.push(JSON.stringify(parsed));
                }
            }
        }
        if (newVideoFiles.length > 0 && body.video_uris === undefined) {
            let existingVideos = boat.video_uris;
            if (typeof existingVideos === 'string') {
                try { existingVideos = JSON.parse(existingVideos); } catch (_) { existingVideos = []; }
            }
            const mergedVideos = [...keepPublicVideoUris(existingVideos), ...newVideoFiles];
            sets.push(`video_uris = $${idx++}`);
            vals.push(JSON.stringify(mergedVideos));
        }
        if (body.schedule_min_duration !== undefined) {
            sets.push(`schedule_min_duration = $${idx++}`);
            vals.push(parseInt(body.schedule_min_duration, 10) || boat.schedule_min_duration);
        }
        sets.push(`owner_name = $${idx++}`);
        vals.push(req.user.name || boat.owner_name || '');

        if (sets.length === 0) return res.json(boat);

        vals.push(id);
        const { rows } = await pool.query(`UPDATE boats SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`, vals);
        res.json(rows[0]);
    } catch (err) {
        console.error('PATCH /boats/:id error', err.message, err.stack);
        const msg = err.message || 'Внутренняя ошибка сервера';
        return res.status(500).json({ error: 'Не удалось сохранить', message: msg });
    }
});

router.delete('/:id', authenticate, requireRole(['owner']), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { rows } = await pool.query('SELECT * FROM boats WHERE id = $1', [id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Катер не найден' });
        if (rows[0].owner_id !== req.user.id) return res.status(403).json({ error: 'Нет прав на удаление' });

        const { rows: active } = await pool.query(
            `SELECT COUNT(*) FROM bookings WHERE boat_id = $1 AND status IN ('confirmed','pending')`,
            [id]
        );
        if (parseInt(active[0].count, 10) > 0) {
            return res.status(400).json({ error: 'Невозможно удалить катер с активными бронированиями.' });
        }

        await pool.query(`UPDATE boats SET status = 'deleted' WHERE id = $1`, [id]);
        res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
