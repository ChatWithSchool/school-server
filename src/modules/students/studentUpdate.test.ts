import type { StudentInput } from './schema';
import {
  buildStudentUpdate,
  findUnknownGuardianUserIds,
  removeGuardianUserIds,
} from './studentUpdate';

const LINKED_PARENT = '64b000000000000000000010';
const OTHER_USER = '64b000000000000000000099';

const base: StudentInput = {
  firstName: 'נועם',
  lastName: 'כהן',
  nationalId: '000000018',
  classId: '64b000000000000000000003',
  guardians: [{ name: 'רונית כהן', phone: '050-1234567' }],
  tags: [],
};

describe('buildStudentUpdate (PUT replaces all fields)', () => {
  it('removes optional fields that were not sent', () => {
    const update = buildStudentUpdate(base);
    expect(update.$unset).toEqual({ birthDate: '', address: '', notes: '' });
    expect(update.$set).not.toHaveProperty('address');
  });

  it('sets optional fields that were sent, and saves birthDate as a Date', () => {
    const update = buildStudentUpdate({
      ...base,
      birthDate: '2012-05-01',
      address: 'רחוב הדוגמה 1',
      notes: 'הערה',
    });
    expect(update.$set.address).toBe('רחוב הדוגמה 1');
    expect(update.$set.notes).toBe('הערה');
    expect(update.$set.birthDate).toBeInstanceOf(Date);
    expect(update).not.toHaveProperty('$unset');
  });
});

describe('removeGuardianUserIds (POST)', () => {
  it('drops userId and keeps the other guardian fields', () => {
    const result = removeGuardianUserIds([{ name: 'רונית כהן', userId: OTHER_USER }]);
    expect(result).toEqual([{ name: 'רונית כהן' }]);
  });
});

describe('findUnknownGuardianUserIds (PUT)', () => {
  const existing = [{ name: 'רונית כהן', userId: LINKED_PARENT }];

  it('accepts a userId that is already linked to the student', () => {
    const guardians = [{ name: 'רונית כהן', userId: LINKED_PARENT }];
    expect(findUnknownGuardianUserIds(guardians, existing)).toEqual([]);
  });

  it('accepts guardians without a userId', () => {
    expect(findUnknownGuardianUserIds([{ name: 'הורה חדש' }], existing)).toEqual([]);
  });

  it('rejects a userId that is not linked to the student', () => {
    const guardians = [
      { name: 'רונית כהן', userId: LINKED_PARENT },
      { name: 'מישהו אחר', userId: OTHER_USER },
    ];
    expect(findUnknownGuardianUserIds(guardians, existing)).toEqual([1]);
  });
});
