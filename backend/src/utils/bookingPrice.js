/** Серверный расчёт цены брони: клиентский total_price не используется. */

function parseTierEntries(boat) {
    let tiers = boat?.price_tiers;
    if (typeof tiers === 'string') {
        try {
            tiers = JSON.parse(tiers);
        } catch {
            tiers = [];
        }
    }
    if (!Array.isArray(tiers)) return [];
    return tiers
        .map((t) => ({
            duration: Number(t?.duration) || 0,
            price: Number(t?.price) || 0,
            priceWeekend:
                t?.price_weekend != null && String(t.price_weekend).trim() !== ''
                    ? Number(t.price_weekend)
                    : null,
        }))
        .filter((t) => t.duration > 0 && t.price > 0);
}

function getEffectiveMinDurationMinutes(boat) {
    const raw = boat?.schedule_min_duration;
    const n = raw != null && raw !== '' ? Number(raw) : NaN;
    if (Number.isFinite(n) && n > 0) return Math.round(n);
    const fromTiers = parseTierEntries(boat).map((t) => t.duration);
    if (fromTiers.length > 0) return Math.min(...fromTiers);
    return 60;
}

function getMinDurationPrice(boat) {
    const minDuration = getEffectiveMinDurationMinutes(boat);
    const base = Number(boat?.price_per_hour) || 0;
    if (minDuration === 60) return base;
    const match = parseTierEntries(boat).find((t) => t.duration === minDuration);
    const tierPrice = Number(match?.price) || 0;
    return tierPrice > 0 ? tierPrice : base;
}

function buildBookingDurationTiers(boat) {
    const minDuration = getEffectiveMinDurationMinutes(boat);
    const minPrice = getMinDurationPrice(boat);
    const baseHour = Number(boat?.price_per_hour) || 0;
    const entries = parseTierEntries(boat).sort((a, b) => a.duration - b.duration);
    if (entries.length === 0) {
        const p = minPrice > 0 ? minPrice : baseHour;
        return p > 0 ? [{ duration: minDuration, price: p, priceWeekend: null }] : [];
    }
    if (entries.some((t) => t.duration === minDuration)) return entries;
    const headPrice = minPrice > 0 ? minPrice : baseHour;
    return [{ duration: minDuration, price: headPrice, priceWeekend: null }, ...entries].sort(
        (a, b) => a.duration - b.duration
    );
}

function isWeekendMoscow(startAt) {
    const d = startAt instanceof Date ? startAt : new Date(startAt);
    if (Number.isNaN(d.getTime())) return false;
    const weekday = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Moscow',
        weekday: 'short',
    }).format(d);
    return weekday === 'Sat' || weekday === 'Sun';
}

function weekendPriceFor(boat, tiers, weekdayPrice, tier) {
    if (tier?.priceWeekend != null && Number(tier.priceWeekend) > 0) {
        return Math.round(Number(tier.priceWeekend));
    }
    const withWeekend = tiers.find((t) => t.priceWeekend != null && Number(t.priceWeekend) > 0 && t.price > 0);
    if (withWeekend) {
        return Math.round(weekdayPrice * (Number(withWeekend.priceWeekend) / Number(withWeekend.price)));
    }
    const weekendBase = boat?.price_weekend != null && String(boat.price_weekend).trim() !== ''
        ? Number(boat.price_weekend)
        : NaN;
    const base = Number(boat?.price_per_hour) || 0;
    if (Number.isFinite(weekendBase) && weekendBase > 0 && base > 0) {
        return Math.round(weekdayPrice * (weekendBase / base));
    }
    return weekdayPrice;
}

/**
 * @returns {{ ok: true, price: number, durationMinutes: number } | { ok: false, error: string }}
 */
function computeBookingPrice(boat, startAt, durationMinutes) {
    const duration = Number(durationMinutes);
    if (!Number.isFinite(duration) || duration <= 0) {
        return { ok: false, error: 'Некорректная длительность' };
    }
    const tiers = buildBookingDurationTiers(boat);
    const tier = tiers.find((t) => t.duration === duration);
    if (!tier) {
        return { ok: false, error: 'Такая длительность недоступна для этого катера' };
    }
    let price = Math.round(Number(tier.price) || 0);
    if (isWeekendMoscow(startAt)) {
        price = weekendPriceFor(boat, tiers, price, tier);
    }
    if (!Number.isFinite(price) || price <= 0) {
        return { ok: false, error: 'Не удалось рассчитать стоимость' };
    }
    return { ok: true, price, durationMinutes: duration };
}

module.exports = {
    computeBookingPrice,
    buildBookingDurationTiers,
    isWeekendMoscow,
};
