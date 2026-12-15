import { hashToken } from './inviteToken';

describe('hashToken', () => {
  it('hashes the same way the seed stores tokens (sha256 hex)', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
