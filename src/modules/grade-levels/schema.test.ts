import { classNamesOf, createInstitutionSchema, createStructureSchema } from './schema';

const institution = {
  name: 'תיכון הדוגמה',
  type: 'high',
  yearName: 'תשפ"ז',
  yearStartDate: '2026-09-01',
  yearEndDate: '2027-06-30',
};
const level = { name: 'ז', order: 7, classCount: 2 };
const structure = (...gradeLevels: unknown[]) => createStructureSchema.safeParse({ gradeLevels });

describe('createInstitutionSchema', () => {
  it('accepts a valid institution', () => {
    expect(createInstitutionSchema.safeParse(institution).success).toBe(true);
  });

  it.each(Object.keys(institution))('requires %s', (field) => {
    const result = createInstitutionSchema.safeParse({ ...institution, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });

  it.each([
    ['type', 'university'],
    ['name', 'א'],
    ['yearStartDate', '01/09/2026'],
    ['yearStartDate', '2026-02-30'],
    ['yearEndDate', '2026-09-01'],
  ])('rejects %s = %s', (field, value) => {
    const result = createInstitutionSchema.safeParse({ ...institution, [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });
});

describe('createStructureSchema', () => {
  it('accepts levels with automatic and with edited class names', () => {
    expect(
      structure(level, { name: 'ח', order: 8, classCount: 1, classNames: ['ח מדעים'] }).success,
    ).toBe(true);
  });

  it.each([1, 12])('accepts order %s', (order) => {
    expect(structure({ ...level, order }).success).toBe(true);
  });

  it.each([
    ['no levels', []],
    ['a level without a name', [{ ...level, name: ' ' }]],
    ['a level without an order', [{ name: 'ז', classCount: 2 }]],
    ['order 0', [{ ...level, order: 0 }]],
    ['order 13', [{ ...level, order: 13 }]],
    ['no classes', [{ ...level, classCount: 0 }]],
    ['a huge number of classes', [{ ...level, classCount: 1_000_000 }]],
    ['fewer names than classes', [{ ...level, classNames: ['ז1'] }]],
    ['the same level twice', [level, level]],
    ['the same class name in a level', [{ ...level, classNames: ['ז1', 'ז1'] }]],
    [
      'the same class name in two levels',
      [level, { ...level, name: 'ח', classNames: ['ז1', 'ח2'] }],
    ],
  ])('rejects %s', (_case, levels) => {
    expect(structure(...levels).success).toBe(false);
  });
});

describe('classNamesOf', () => {
  it('creates names from the level name', () => {
    expect(classNamesOf({ ...level, classCount: 3 })).toEqual(['ז1', 'ז2', 'ז3']);
  });

  it('keeps the edited names', () => {
    expect(classNamesOf({ ...level, classNames: ['ז אומנות', 'ז2'] })).toEqual(['ז אומנות', 'ז2']);
  });
});
