import { eventInputSchema } from './schema';

const valid = {
  title: 'טיול שנתי',
  type: 'event',
  startDate: '2027-03-01',
  endDate: '2027-03-02',
  gradeLevels: ['ח'],
};

describe('eventInputSchema', () => {
  it('accepts a valid event, also of one day', () => {
    expect(eventInputSchema.parse(valid)).toEqual(valid);
    expect(eventInputSchema.safeParse({ ...valid, endDate: valid.startDate }).success).toBe(true);
  });

  it('reads missing grade levels as the whole institution, and removes repeated ones', () => {
    expect(eventInputSchema.parse({ ...valid, gradeLevels: undefined }).gradeLevels).toEqual([]);
    expect(eventInputSchema.parse({ ...valid, gradeLevels: ['ח', 'ח'] }).gradeLevels).toEqual([
      'ח',
    ]);
  });

  it.each(['title', 'type', 'startDate', 'endDate'])('requires %s', (field) => {
    const result = eventInputSchema.safeParse({ ...valid, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });

  it.each([
    ['title', 'א'],
    ['title', 'א'.repeat(121)],
    ['type', 'party'],
    ['startDate', '01/03/2027'],
    ['startDate', '2027-02-30'],
    ['endDate', '2027-13-01'],
    ['endDate', '2027-02-28'],
    ['gradeLevels', Array.from({ length: 13 }, (_, i) => String(i))],
  ])('rejects %s = %s', (field, value) => {
    const result = eventInputSchema.safeParse({ ...valid, [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });
});
