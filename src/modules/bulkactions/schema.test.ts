import { studentBulkSchema } from './schema';

const ID_A = '64b0000000000000000000a1';
const ID_B = '64b0000000000000000000b2';
const CLASS_ID = '64b0000000000000000000c3';

// n distinct valid IDs
const manyIds = (n: number) =>
  Array.from({ length: n }, (_, i) => `64b${i.toString(16).padStart(21, '0')}`);

describe('studentBulkSchema', () => {
  it('accepts a valid assignClass body', () => {
    const r = studentBulkSchema.safeParse({
      action: 'assignClass',
      studentIds: [ID_A, ID_B],
      classId: CLASS_ID,
    });
    expect(r.success).toBe(true);
  });
  it('accepts a valid addTag body', () => {
    const r = studentBulkSchema.safeParse({ action: 'addTag', studentIds: [ID_A], tag: 'מצטיין' });
    expect(r.success).toBe(true);
  });
  it('rejects a body without action', () => {
    expect(studentBulkSchema.safeParse({ studentIds: [ID_A], tag: 'x' }).success).toBe(false);
  });
  it('rejects a body without studentIds', () => {
    expect(studentBulkSchema.safeParse({ action: 'addTag', tag: 'x' }).success).toBe(false);
  });
  it('rejects an unknown action', () => {
    expect(studentBulkSchema.safeParse({ action: 'deleteAll', studentIds: [ID_A] }).success).toBe(
      false,
    );
  });
  it('rejects assignClass without classId', () => {
    expect(studentBulkSchema.safeParse({ action: 'assignClass', studentIds: [ID_A] }).success).toBe(
      false,
    );
  });
  it('rejects addTag without tag', () => {
    expect(studentBulkSchema.safeParse({ action: 'addTag', studentIds: [ID_A] }).success).toBe(
      false,
    );
  });
  it('requires confirmed: true above 200 students', () => {
    const body = { action: 'addTag', studentIds: manyIds(201), tag: 'x' };
    expect(studentBulkSchema.safeParse(body).success).toBe(false);
    expect(studentBulkSchema.safeParse({ ...body, confirmed: true }).success).toBe(true);
  });
  it('rejects a duplicate student', () => {
    expect(
      studentBulkSchema.safeParse({ action: 'addTag', studentIds: [ID_A, ID_A], tag: 'x' }).success,
    ).toBe(false);
  });
  it('normalizes IDs to lowercase, so case variants count as duplicates', () => {
    const r = studentBulkSchema.safeParse({
      action: 'addTag',
      studentIds: [ID_A.toUpperCase()],
      tag: 'x',
    });
    expect(r.success && r.data.studentIds).toEqual([ID_A]);
    expect(
      studentBulkSchema.safeParse({
        action: 'addTag',
        studentIds: [ID_A, ID_A.toUpperCase()],
        tag: 'x',
      }).success,
    ).toBe(false);
  });
});
