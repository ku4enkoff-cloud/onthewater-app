function parsePositiveInt(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
}

function parseListPaging(query = {}, { defaultLimit = 200, maxLimit = 200 } = {}) {
    const limit = Math.min(maxLimit, Math.max(1, parsePositiveInt(query.limit, defaultLimit)));
    const pageRaw = parsePositiveInt(query.page, 0);
    const offsetFromQuery = Math.max(0, parsePositiveInt(query.offset, 0));
    const page = pageRaw > 0 ? pageRaw : Math.floor(offsetFromQuery / limit) + 1;
    const offset = pageRaw > 0 ? (pageRaw - 1) * limit : offsetFromQuery;
    return { limit, offset, page };
}

function wantsListEnvelope(query = {}) {
    return query.page != null || query.envelope === '1' || query.envelope === 'true';
}

function sendList(res, rows, paging, total, query) {
    if (wantsListEnvelope(query)) {
        return res.json({
            items: rows,
            total: Number(total) || 0,
            limit: paging.limit,
            offset: paging.offset,
            page: paging.page,
        });
    }
    return res.json(rows);
}

module.exports = {
    parseListPaging,
    wantsListEnvelope,
    sendList,
};
