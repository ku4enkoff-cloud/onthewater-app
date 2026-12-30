const express = require('express');
const { pool } = require('../db');
const { authenticate } = require('../middleware/auth');
const { sendPush } = require('../utils/push');
const { attachLastMessageMeta } = require('../utils/chatFormat');
const { sendNewMessageEmail } = require('../services/email');
const { validateMessageText } = require('../utils/contentFilter');
const { getBlockedUserIdsFor, isBlockedBetween } = require('../utils/moderationHelpers');
const { emitToUser } = require('../realtime');
const { parseListPaging, wantsListEnvelope, sendList } = require('../utils/listPaging');

const router = express.Router();

async function sendMessagePushToRecipient(recipientId, senderName, textPreview, chatId) {
    try {
        const { rows } = await pool.query('SELECT push_token FROM users WHERE id = $1', [recipientId]);
        const token = rows[0]?.push_token;
        if (!token) return;
        const body = textPreview && textPreview.length > 50 ? textPreview.slice(0, 47) + '…' : (textPreview || 'Новое сообщение');
        await sendPush(token, `${senderName || 'Сообщение'}:`, body, { chatId, type: 'message' });
    } catch (_) {}
}

async function sendMessageEmailToClientIfEnabled({ recipientId, senderName, textPreview, chatId, boatTitle }) {
    try {
        const { rows } = await pool.query(
            `SELECT id, role, email, name, first_name, email_message_notifications
             FROM users
             WHERE id = $1`,
            [recipientId]
        );
        const u = rows[0];
        if (!u) return;
        if (u.role !== 'client') return;
        if (!u.email) return;
        if (u.email_message_notifications === false) return;

        const recipientName = u.first_name || u.name || '';
        await sendNewMessageEmail(u.email, recipientName, {
            senderName,
            chatId,
            boatTitle,
            text: textPreview,
        });
    } catch (_) {}
}

function filterChatsByBlocks(chats, blockedIds) {
    if (!blockedIds.length) return chats;
    const blocked = new Set(blockedIds);
    return chats.filter((c) => !blocked.has(c.owner_id) && !blocked.has(c.user_id));
}

router.get('/', authenticate, async (req, res, next) => {
    try {
        const blockedIds = await getBlockedUserIdsFor(req.user.id);
        const showArchived = req.query.archived === '1';
        const paging = parseListPaging(req.query, { defaultLimit: 200, maxLimit: 200 });
        const { rows } = await pool.query(
            showArchived
                ? `SELECT c.*, u.avatar AS owner_avatar,
                          (SELECT COUNT(*)::int FROM messages m
                           WHERE m.chat_id = c.id
                             AND m.sender = 'owner'
                             AND (m.read = false OR m.read IS NULL)) AS unread_count,
                          (SELECT MAX(m.created_at) FROM messages m WHERE m.chat_id = c.id) AS last_message_at
                   FROM chats c
                   LEFT JOIN users u ON u.id = c.owner_id
                   WHERE c.user_id = $1 AND c.user_archived = true
                   ORDER BY c.created_at DESC
                   LIMIT $2 OFFSET $3`
                : `SELECT c.*, u.avatar AS owner_avatar,
                          (SELECT COUNT(*)::int FROM messages m
                           WHERE m.chat_id = c.id
                             AND m.sender = 'owner'
                             AND (m.read = false OR m.read IS NULL)) AS unread_count,
                          (SELECT MAX(m.created_at) FROM messages m WHERE m.chat_id = c.id) AS last_message_at
                   FROM chats c
                   LEFT JOIN users u ON u.id = c.owner_id
                   WHERE c.user_id = $1 AND (c.user_archived = false OR c.user_archived IS NULL)
                   ORDER BY c.created_at DESC
                   LIMIT $2 OFFSET $3`,
            [req.user.id, paging.limit, paging.offset]
        );
        const items = filterChatsByBlocks(rows, blockedIds).map(attachLastMessageMeta);
        let total = items.length;
        if (wantsListEnvelope(req.query)) {
            const countRes = await pool.query(
                showArchived
                    ? 'SELECT COUNT(*)::int AS total FROM chats WHERE user_id = $1 AND user_archived = true'
                    : 'SELECT COUNT(*)::int AS total FROM chats WHERE user_id = $1 AND (user_archived = false OR user_archived IS NULL)',
                [req.user.id]
            );
            total = countRes.rows[0]?.total || 0;
        }
        sendList(res, items, paging, total, req.query);
    } catch (err) {
        next(err);
    }
});

// Счётчик непрочитанных входящих от владельцев (для бейджа вкладки «Сообщения» у клиента)
router.get('/unread-messages-count', authenticate, async (req, res, next) => {
    try {
        const { rows } = await pool.query(
            `SELECT COUNT(*)::int AS count
             FROM messages m
             JOIN chats c ON c.id = m.chat_id AND c.user_id = $1
             WHERE m.sender = 'owner' AND (m.read = false OR m.read IS NULL)`,
            [req.user.id]
        );
        res.json({ count: rows[0]?.count ?? 0 });
    } catch (err) {
        next(err);
    }
});

// Получить или создать чат с владельцем катера (для кнопки «Написать владельцу»)
router.post('/', authenticate, async (req, res, next) => {
    try {
        const boatId = parseInt(req.body && req.body.boat_id, 10);
        if (!boatId || Number.isNaN(boatId)) {
            return res.status(400).json({ error: 'Укажите boat_id' });
        }
        const userId = req.user.id;
        const { rows: boatRows } = await pool.query(
            'SELECT id, owner_id, title FROM boats WHERE id = $1 AND status != $2',
            [boatId, 'deleted']
        );
        if (boatRows.length === 0) {
            return res.status(404).json({ error: 'Катер не найден' });
        }
        const boat = boatRows[0];
        const ownerId = boat.owner_id;
        if (userId === ownerId) {
            return res.status(400).json({ error: 'Нельзя создать чат с самим собой' });
        }
        if (await isBlockedBetween(userId, ownerId)) {
            return res.status(403).json({ error: 'Общение с этим пользователем недоступно' });
        }
        let { rows: existing } = await pool.query(
            'SELECT * FROM chats WHERE user_id = $1 AND boat_id = $2 LIMIT 1',
            [userId, boatId]
        );
        if (existing.length > 0) {
            const existingChat = existing[0];
            // If the client previously archived this dialog, restore it when opening chat again.
            if (existingChat.user_archived === true) {
                const { rows: restoredRows } = await pool.query(
                    `UPDATE chats
                     SET user_archived = false
                     WHERE id = $1
                     RETURNING *`,
                    [existingChat.id]
                );
                return res.status(200).json(restoredRows[0] || existingChat);
            }
            return res.status(200).json(existingChat);
        }
        const { rows: ownerRows } = await pool.query(
            'SELECT name FROM users WHERE id = $1',
            [ownerId]
        );
        const ownerName = ownerRows[0] && ownerRows[0].name ? ownerRows[0].name : 'Владелец';
        const userName =
            [req.user.first_name, req.user.last_name]
                .filter(Boolean)
                .map((v) => String(v).trim())
                .filter(Boolean)
                .join(' ')
                .trim() ||
            (req.user.name && String(req.user.name).trim()) ||
            req.user.email ||
            'Гость';
        const { rows: inserted } = await pool.query(
            `INSERT INTO chats (user_id, owner_id, boat_id, boat_title, user_name, owner_name)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [userId, ownerId, boatId, boat.title || '', userName, ownerName]
        );
        res.status(201).json(inserted[0]);
    } catch (err) {
        next(err);
    }
});

router.get('/:id', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) return res.status(400).json({ error: 'Неверный id чата' });
        const { rows } = await pool.query(
            `SELECT c.*,
                    u_user.avatar AS user_avatar,
                    u_owner.avatar AS owner_avatar
             FROM chats c
             LEFT JOIN users u_user ON u_user.id = c.user_id
             LEFT JOIN users u_owner ON u_owner.id = c.owner_id
             WHERE c.id = $1 AND (c.user_id = $2 OR c.owner_id = $2)`,
            [id, req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
        const chat = rows[0];
        if (await isBlockedBetween(req.user.id, chat.owner_id) || await isBlockedBetween(req.user.id, chat.user_id)) {
            return res.status(403).json({ error: 'Чат недоступен' });
        }
        res.json(chat);
    } catch (err) {
        next(err);
    }
});

// Переместить чат в архив (только для клиента — user_id)
router.patch('/:id/archive', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) return res.status(400).json({ error: 'Неверный id чата' });
        const { rowCount } = await pool.query(
            'UPDATE chats SET user_archived = true WHERE id = $1 AND user_id = $2',
            [id, req.user.id]
        );
        if (rowCount === 0) return res.status(404).json({ error: 'Чат не найден' });
        res.status(204).send();
    } catch (err) {
        next(err);
    }
});

// Вернуть чат из архива (только для клиента — user_id)
router.patch('/:id/unarchive', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) return res.status(400).json({ error: 'Неверный id чата' });
        const { rowCount } = await pool.query(
            'UPDATE chats SET user_archived = false WHERE id = $1 AND user_id = $2',
            [id, req.user.id]
        );
        if (rowCount === 0) return res.status(404).json({ error: 'Чат не найден' });
        res.status(204).send();
    } catch (err) {
        next(err);
    }
});

// Удалить чат (только для клиента — user_id)
router.delete('/:id', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) return res.status(400).json({ error: 'Неверный id чата' });
        const { rowCount } = await pool.query(
            'DELETE FROM chats WHERE id = $1 AND user_id = $2',
            [id, req.user.id]
        );
        if (rowCount === 0) return res.status(404).json({ error: 'Чат не найден' });
        res.status(204).send();
    } catch (err) {
        next(err);
    }
});

router.get('/:id/messages', authenticate, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) return res.status(400).json({ error: 'Неверный id чата' });
        const { rows: chatRows } = await pool.query(
            'SELECT owner_id, user_id FROM chats WHERE id = $1',
            [id]
        );
        if (chatRows.length === 0) return res.status(404).json({ error: 'Not found' });
        const chat = chatRows[0];
        const uid = parseInt(req.user.id, 10);
        if (uid !== parseInt(chat.owner_id, 10) && uid !== parseInt(chat.user_id, 10)) {
            return res.status(403).json({ error: 'Нет доступа к чату' });
        }
        if (await isBlockedBetween(uid, chat.owner_id) || await isBlockedBetween(uid, chat.user_id)) {
            return res.status(403).json({ error: 'Чат недоступен' });
        }
        if (parseInt(chat.owner_id, 10) === uid) {
            await pool.query(
                `UPDATE messages SET read = true WHERE chat_id = $1 AND sender = 'me' AND (read = false OR read IS NULL)`,
                [id]
            );
        } else if (parseInt(chat.user_id, 10) === uid) {
            await pool.query(
                `UPDATE messages SET read = true WHERE chat_id = $1 AND sender = 'owner' AND (read = false OR read IS NULL)`,
                [id]
            );
        }
        const { rows } = await pool.query(
            'SELECT * FROM messages WHERE chat_id = $1 ORDER BY created_at',
            [id]
        );
        res.json(rows);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/messages', authenticate, async (req, res, next) => {
    try {
        const chatId = parseInt(req.params.id, 10);
        const { rows: chatRows } = await pool.query('SELECT * FROM chats WHERE id = $1', [chatId]);
        if (chatRows.length === 0) return res.status(404).json({ error: 'Not found' });
        const chat = chatRows[0];
        const uid = parseInt(req.user.id, 10);
        const ownerId = parseInt(chat.owner_id, 10);
        const clientId = parseInt(chat.user_id, 10);
        if (uid !== ownerId && uid !== clientId) {
            return res.status(403).json({ error: 'Нет доступа к чату' });
        }
        const otherId = uid === ownerId ? clientId : ownerId;
        if (await isBlockedBetween(uid, otherId)) {
            return res.status(403).json({ error: 'Общение с этим пользователем недоступно' });
        }
        const text = (req.body && req.body.text) || '';
        const validation = validateMessageText(text);
        if (!validation.ok) {
            return res.status(400).json({ error: validation.error });
        }
        const sender = uid === ownerId ? 'owner' : 'me';
        const isOwn = sender === 'me';
        const recipientId = sender === 'owner' ? chat.user_id : chat.owner_id;
        const senderName = req.user.name || req.user.first_name || req.user.email || (sender === 'owner' ? chat.owner_name : chat.user_name) || 'Сообщение';

        const { rows } = await pool.query(
            `INSERT INTO messages (chat_id, text, sender, is_own) VALUES ($1, $2, $3, $4) RETURNING *`,
            [chatId, text, sender, isOwn]
        );
        await pool.query(
            `UPDATE chats
             SET last_message = $1,
                 user_archived = false
             WHERE id = $2`,
            [text, chatId]
        );
        const payload = { chat_id: chatId, message: rows[0] };
        emitToUser(chat.user_id, 'chat:message', payload);
        emitToUser(chat.owner_id, 'chat:message', payload);
        sendMessagePushToRecipient(recipientId, senderName, text, chatId);
        sendMessageEmailToClientIfEnabled({
            recipientId,
            senderName,
            textPreview: text,
            chatId,
            boatTitle: chat.boat_title || '',
        });
        res.status(201).json(rows[0]);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
