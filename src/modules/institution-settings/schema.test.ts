
import { institutionDetailsSchema } from './schema';

describe('institutionDetailsSchema', () => {
    const valid = {
        name: 'בית ספר לדוגמה',
        address: 'רחוב הרצל 1',
        phone: '03-1234567',
        contactEmail: 'office@school.example',
    };

    it('accepts a valid body with all four fields', () => {
        const result = institutionDetailsSchema.safeParse(valid);
        expect(result.success).toBe(true);
    });

    it('accepts a body with only a name', () => {
        const result = institutionDetailsSchema.safeParse({ name: 'בית ספר לדוגמה' });
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.address).toBeUndefined();
            expect(result.data.phone).toBeUndefined();
            expect(result.data.contactEmail).toBeUndefined();
        }
    });

    it('trims the name', () => {
        const result = institutionDetailsSchema.safeParse({ name: '   בית ספר   ' });
        expect(result.success).toBe(true);
        if (result.success) expect(result.data.name).toBe('בית ספר');
    });

    it('treats empty strings as "not sent" (a cleared form field)', () => {
        const result = institutionDetailsSchema.safeParse({
            name: 'בית ספר לדוגמה',
            address: '',
            phone: '',
            contactEmail: '   ',
        });
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.address).toBeUndefined();
            expect(result.data.phone).toBeUndefined();
            expect(result.data.contactEmail).toBeUndefined();
        }
    });

    it('fails when the name is missing', () => {
        const withoutName = {
            address: valid.address,
            phone: valid.phone,
            contactEmail: valid.contactEmail,
        };
        const result = institutionDetailsSchema.safeParse(withoutName);
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.issues[0].path).toEqual(['name']);
    });

    it('fails when the name is too short', () => {
        const result = institutionDetailsSchema.safeParse({ ...valid, name: 'א' });
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.issues[0].path).toEqual(['name']);
    });

    it('fails when the name is too long', () => {
        const result = institutionDetailsSchema.safeParse({ ...valid, name: 'א'.repeat(101) });
        expect(result.success).toBe(false);
    });

    it('fails for an invalid phone', () => {
        const result = institutionDetailsSchema.safeParse({ ...valid, phone: 'abc' });
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.issues[0].path).toEqual(['phone']);
    });

    it('fails for an invalid email', () => {
        const result = institutionDetailsSchema.safeParse({ ...valid, contactEmail: 'not-an-email' });
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.issues[0].path).toEqual(['contactEmail']);
    });

    it('fails when the address is too long', () => {
        const result = institutionDetailsSchema.safeParse({ ...valid, address: 'א'.repeat(201) });
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.issues[0].path).toEqual(['address']);
    });

    it('strips fields that are not part of the input (type, activeYearId)', () => {
        const result = institutionDetailsSchema.safeParse({
            ...valid,
            type: 'high',
            activeYearId: '64b000000000000000000009',
        });
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data).not.toHaveProperty('type');
            expect(result.data).not.toHaveProperty('activeYearId');
        }
    });
});
