import { setGroupMembersSchema } from './schema';

const ID_A = '64b0000000000000000000a1';
const ID_B = '64b0000000000000000000b2';

describe('setGroupMembersSchema', () => {
  it('accepts a valid list of student IDs', () => {
    expect(setGroupMembersSchema.safeParse({ studentIds: [ID_A, ID_B] }).success).toBe(true);
  });
  it('accepts an empty list (removes all members)', () => {
    expect(setGroupMembersSchema.safeParse({ studentIds: [] }).success).toBe(true);
  });
  it('rejects a body without studentIds', () => {
    expect(setGroupMembersSchema.safeParse({}).success).toBe(false);
  });
  it('rejects a malformed student ID', () => {
    expect(setGroupMembersSchema.safeParse({ studentIds: ['abc'] }).success).toBe(false);
  });
  it('rejects a duplicate student', () => {
    expect(setGroupMembersSchema.safeParse({ studentIds: [ID_A, ID_A] }).success).toBe(false);
  });
});
