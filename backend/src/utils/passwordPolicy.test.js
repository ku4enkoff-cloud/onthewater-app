import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD_LENGTH, isPasswordLongEnough } from './passwordPolicy.js';

describe('passwordPolicy', () => {
    it('требует минимум 8 символов', () => {
        expect(MIN_PASSWORD_LENGTH).toBe(8);
        expect(isPasswordLongEnough('1234567')).toBe(false);
        expect(isPasswordLongEnough('12345678')).toBe(true);
    });
});
