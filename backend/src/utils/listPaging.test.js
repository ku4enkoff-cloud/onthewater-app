import { describe, it, expect } from 'vitest';
import { parseListPaging, wantsListEnvelope } from './listPaging.js';

describe('parseListPaging', () => {
    it('режет слишком большой limit и считает offset по page', () => {
        expect(parseListPaging({ page: '3', limit: '999' }, { defaultLimit: 50, maxLimit: 200 })).toEqual({
            limit: 200,
            offset: 400,
            page: 3,
        });
    });

    it('берёт defaultLimit, если limit не передан', () => {
        expect(parseListPaging({}, { defaultLimit: 20, maxLimit: 200 })).toEqual({
            limit: 20,
            offset: 0,
            page: 1,
        });
    });
});

describe('wantsListEnvelope', () => {
    it('включает обёртку только по page или envelope', () => {
        expect(wantsListEnvelope({})).toBe(false);
        expect(wantsListEnvelope({ limit: '20' })).toBe(false);
        expect(wantsListEnvelope({ page: '1' })).toBe(true);
        expect(wantsListEnvelope({ envelope: '1' })).toBe(true);
    });
});
