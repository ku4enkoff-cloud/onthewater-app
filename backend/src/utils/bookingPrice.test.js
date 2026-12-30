import { describe, it, expect } from 'vitest';
import { computeBookingPrice } from './bookingPrice.js';

const boat = {
    price_per_hour: '10000',
    schedule_min_duration: 60,
    price_weekend: '12000',
    price_tiers: [
        { duration: 120, price: 18000, price_weekend: 22000 },
        { duration: 180, price: 25000 },
    ],
};

describe('computeBookingPrice', () => {
    it('берёт цену тарифа и игнорирует чужую длительность', () => {
        const weekday = computeBookingPrice(boat, '2026-12-30T10:00:00+03:00', 120);
        expect(weekday).toEqual({ ok: true, price: 18000, durationMinutes: 120 });
        const bad = computeBookingPrice(boat, '2026-12-30T10:00:00+03:00', 90);
        expect(bad.ok).toBe(false);
    });

    it('в выходной по Москве берёт weekend-цену', () => {
        const weekend = computeBookingPrice(boat, '2027-01-02T10:00:00+03:00', 120);
        expect(weekend.price).toBe(22000);
    });
});
