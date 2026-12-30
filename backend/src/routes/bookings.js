const express = require('express');
const { pool } = require('../db');
const { authenticate } = require('../middleware/auth');
const { sendPush } = require('../utils/push');
const { sendBookingStatusEmail } = require('../services/email');
const { emitToUser } = require('../realtime');
const { computeBookingPrice } = require('../utils/bookingPrice');
const { parseListPaging, wantsListEnvelope, sendList } = require('../utils/listPaging');

const router = express.Router();

/** quiet: действие совершил сам клиент — сайт обновит данные, но без звука. */
async function sendBookingPushToClient(userId, title, body, bookingId, { quiet = false } = {}) {
    emitToUser(userId, 'booking:updated', { booking_id: bookingId, title, body, quiet });
    try {
        const { rows } = await pool.query('SELECT push_token FROM users WHERE id = $1', [userId]);
        const token = rows[0]?.push_token;
        if (token) await sendPush(token, title, body, { bookingId, type: 'booking' });
    } catch (_) {}
}

async function sendBookingEmailToClient(userId, booking, reason) {
    try {
        const { rows } = await pool.query('SELECT email, name, first_name, last_name FROM users WHERE id = $1', [userId]);
        const u = rows[0];
        if (!u?.email) return;
        let enrichedBooking = { ...(booking || {}) };
        const boatId = enrichedBooking.boat_id ? parseInt(enrichedBooking.boat_id, 10) : null;
        if (boatId) {
            const { rows: boatRows } = await pool.query(
                `SELECT location_country, location_region, location_city, location_address, location_yacht_club
                 FROM boats
                 WHERE id = $1`,
                [boatId]
            );
            if (boatRows[0]) enrichedBooking = { ...enrichedBooking, ...boatRows[0] };
        }
        const displayName =
            (u.name && String(u.name).trim()) ||
            [u.first_name, u.last_name].filter(Boolean).join(' ').trim() ||
            '';
        await sendBookingStatusEmail(u.email, displayName, enrichedBooking, reason);
    } catch (_) {}
}

async function sendBookingPushToOwner(ownerId, title, body, bookingId) {
    try {
        const { rows } = await pool.query('SELECT push_token FROM users WHERE id = $1', [ownerId]);
        const token = rows[0]?.push_token;
        if (token) await sendPush(token, title, body, { bookingId, type: 'booking' });
    } catch (_) {}
}

// В БД в колонке hours всегда храним длительность в МИНУТАХ (клиент присылает минуты: 30, 60, 120...).
// Для совместимости: если пришло целое число 1–24, считаем это часами и переводим в минуты.
function normalizeDurationToMinutes(hours) {
    if (hours == null) return 180;
    const n = Number(hours);
    if (Number.isNaN(n)) return 180;
    if (Number.isInteger(n) && n >= 1 && n <= 24) return n * 60; // раньше могли слать часы
    return n; // уже минуты
}

router.post('/', authenticate, async (req, res, next) => {
    try {
        const { boat_id, start_at, hours, passengers, captain } = req.body || {};
        const { rows: boatRows } = await pool.query('SELECT * FROM boats WHERE id = $1', [parseInt(boat_id, 10)]);
        if (boatRows.length === 0) return res.status(404).json({ error: 'Катер не найден' });
        const boat = boatRows[0];
        if (boat.status && boat.status !== 'active') {
            return res.status(404).json({ error: 'Катер не найден' });
        }
        if (Number(boat.owner_id) === Number(req.user.id)) {
            return res.status(400).json({ error: 'Нельзя забронировать свой катер' });
        }

        const photos = boat.photos && Array.isArray(boat.photos) ? boat.photos : (typeof boat.photos === 'string' ? JSON.parse(boat.photos || '[]') : []);
        const first = photos[0];
        const boatPhoto = typeof first === 'string' ? first : (first?.location || first?.url || first?.filename || '') || '';

        const durationMinutes = normalizeDurationToMinutes(hours);
        const priced = computeBookingPrice(boat, start_at || new Date().toISOString(), durationMinutes);
        if (!priced.ok) return res.status(400).json({ error: priced.error });
        const { rows } = await pool.query(
            `INSERT INTO bookings (user_id, owner_id, boat_id, boat_title, boat_photo, start_at, hours, passengers, captain, total_price, status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')
             RETURNING *`,
            [req.user.id, boat.owner_id, boat.id, boat.title, boatPhoto, start_at || new Date().toISOString(), priced.durationMinutes, passengers || 1, !!captain, priced.price]
        );
        const booking = rows[0];
        const clientName =
            (req.user.name && String(req.user.name).trim()) ||
            [req.user.first_name, req.user.last_name].filter(Boolean).join(' ').trim() ||
            req.user.email ||
            'Клиент';
        await sendBookingPushToOwner(
            booking.owner_id,
            'Новое бронирование',
            `${clientName} создал(а) бронирование «${booking.boat_title || 'Катер'}».`,
            booking.id
        );
        res.json(booking);
    } catch (err) {
        next(err);
    }
});

router.get('/', authenticate, async (req, res, next) => {
    try {
        // Просроченные заявки "на рассмотрении" автоматически переводим в отменённые
        await pool.query(
            `UPDATE bookings
             SET status = 'cancelled'
             WHERE status = 'pending'
               AND start_at IS NOT NULL
               AND start_at < NOW()`
        );

        await pool.query(
            `UPDATE bookings SET status = 'completed'
             WHERE status = 'confirmed' AND start_at IS NOT NULL
             AND (start_at + (COALESCE(hours, 180)::int * interval '1 minute')) < NOW()`
        );
        const paging = parseListPaging(req.query, { defaultLimit: 200, maxLimit: 200 });
        const { rows } = await pool.query(
            `SELECT b.*, boat.location_city, boat.location_address, boat.location_yacht_club, boat.location_country, boat.location_region, boat.lat, boat.lng, boat.photos AS boat_photos
             FROM bookings b
             LEFT JOIN boats boat ON boat.id = b.boat_id
             WHERE b.user_id = $1
             ORDER BY b.created_at DESC
             LIMIT $2 OFFSET $3`,
            [req.user.id, paging.limit, paging.offset]
        );
        const items = rows.map(enrichBookingPhoto);
        let total = items.length;
        if (wantsListEnvelope(req.query)) {
            const countRes = await pool.query(
                'SELECT COUNT(*)::int AS total FROM bookings WHERE user_id = $1',
                [req.user.id]
            );
            total = countRes.rows[0]?.total || 0;
        }
        sendList(res, items, paging, total, req.query);
    } catch (err) {
        next(err);
    }
});

function enrichBookingPhoto(r) {
    let photo = r.boat_photo;
    if (!photo || String(photo).trim() === '') {
        const pics = r.boat_photos && Array.isArray(r.boat_photos) ? r.boat_photos : (typeof r.boat_photos === 'string' ? (() => { try { return JSON.parse(r.boat_photos || '[]'); } catch (_) { return []; } })() : []);
        const first = pics[0];
        photo = typeof first === 'string' ? first : (first?.location || first?.url || first?.filename || '') || '';
    }
    const { boat_photos, ...rest } = r;
    return { ...rest, boat_photo: photo };
}

router.get('/:id', authenticate, async (req, res, next) => {
    try {
        // Для детального экрана тоже актуализируем просроченный pending-статус
        await pool.query(
            `UPDATE bookings
             SET status = 'cancelled'
             WHERE id = $1
               AND user_id = $2
               AND status = 'pending'
               AND start_at IS NOT NULL
               AND start_at < NOW()`,
            [parseInt(req.params.id, 10), req.user.id]
        );

        const { rows } = await pool.query(
            `SELECT b.*, boat.location_city, boat.location_address, boat.location_yacht_club, boat.location_country, boat.location_region, boat.lat, boat.lng, boat.photos AS boat_photos
             FROM bookings b
             LEFT JOIN boats boat ON boat.id = b.boat_id
             WHERE b.id = $1 AND (b.user_id = $2 OR b.owner_id = $2)`,
            [parseInt(req.params.id, 10), req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
        res.json(enrichBookingPhoto(rows[0]));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/cancel', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const userId = parseInt(req.user.id, 10);
        const { rows } = await pool.query(
            `UPDATE bookings SET status = 'cancelled' WHERE id = $1 AND (user_id = $2 OR owner_id = $2) RETURNING *`,
            [id, userId]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
        const booking = rows[0];

        // Уведомляем клиента об отмене (если отменил владелец или сам клиент)
        try {
            const cancelledByOwner = booking.owner_id === userId && booking.user_id !== userId;
            const title = 'Бронирование отменено';
            const body = cancelledByOwner
                ? `Владелец отменил бронирование «${booking.boat_title || 'Катер'}».`
                : `Вы отменили бронирование «${booking.boat_title || 'Катер'}».`;
            await sendBookingPushToClient(booking.user_id, title, body, booking.id, { quiet: !cancelledByOwner });
            await sendBookingEmailToClient(
                booking.user_id,
                booking,
                cancelledByOwner
                    ? `Владелец отменил бронирование «${booking.boat_title || 'Катер'}».`
                    : `Бронирование «${booking.boat_title || 'Катер'}» было отменено.`
            );
            if (!cancelledByOwner) {
                await sendBookingPushToOwner(
                    booking.owner_id,
                    'Отмена бронирования',
                    `Клиент отменил(а) бронирование «${booking.boat_title || 'Катер'}».`,
                    booking.id
                );
            }
        } catch (_) {}

        res.json(booking);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const ownerId = parseInt(req.user?.id, 10);
        if (isNaN(id) || isNaN(ownerId)) return res.status(400).json({ error: 'Invalid id' });
        const { start_at, hours } = req.body || {};
        const { rows: existing } = await pool.query(
            'SELECT * FROM bookings WHERE id = $1 AND owner_id = $2',
            [id, ownerId]
        );
        if (existing.length === 0) {
            const { rows: anyBooking } = await pool.query('SELECT id, owner_id FROM bookings WHERE id = $1', [id]);
            if (anyBooking.length === 0) {
                return res.status(404).json({ error: 'Бронирование не найдено' });
            }
            return res.status(403).json({ error: 'Нет прав на редактирование этого бронирования' });
        }
        const booking = existing[0];
        if (booking.status !== 'pending' && booking.status !== 'confirmed') {
            return res.status(400).json({ error: 'Редактировать можно только ожидающие и подтверждённые бронирования' });
        }
        const updates = [];
        const vals = [];
        let idx = 1;
        if (start_at != null) { updates.push(`start_at = $${idx++}`); vals.push(start_at); }
        const nextStart = start_at != null ? start_at : booking.start_at;
        const nextHours = hours != null ? normalizeDurationToMinutes(hours) : booking.hours;
        if (hours != null) { updates.push(`hours = $${idx++}`); vals.push(nextHours); }
        if (start_at != null || hours != null) {
            const { rows: boatRows } = await pool.query('SELECT * FROM boats WHERE id = $1', [booking.boat_id]);
            const priced = computeBookingPrice(boatRows[0] || {}, nextStart, nextHours);
            if (!priced.ok) return res.status(400).json({ error: priced.error });
            updates.push(`total_price = $${idx++}`);
            vals.push(priced.price);
        }
        if (updates.length === 0) return res.json(booking);
        vals.push(id, ownerId);
        const { rows } = await pool.query(
            `UPDATE bookings SET ${updates.join(', ')} WHERE id = $${idx} AND owner_id = $${idx + 1} RETURNING *`,
            vals
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
        const updated = rows[0];
        sendBookingPushToClient(updated.user_id, 'Бронирование изменено', `Владелец изменил параметры бронирования «${updated.boat_title || 'Катер'}». Проверьте детали.`, updated.id);
        res.json(updated);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
