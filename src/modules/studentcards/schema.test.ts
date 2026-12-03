import { createNoteSchema } from './schema';

describe('createNoteSchema', () => {
  it('accepts a valid note and fills the defaults', () => {
    const r = createNoteSchema.parse({ type: 'positive', text: 'עזר לחבר' });
    expect(r.severity).toBeNull();
    expect(r.visibleToParent).toBe(false);
  });
  it('reads an empty severity as none and accepts low, medium and high', () => {
    expect(createNoteSchema.parse({ type: 'other', text: 'x', severity: '' }).severity).toBeNull();
    expect(
      createNoteSchema.parse({ type: 'other', text: 'x', severity: null }).severity,
    ).toBeNull();
    for (const severity of ['low', 'medium', 'high']) {
      expect(createNoteSchema.parse({ type: 'discipline', text: 'x', severity }).severity).toBe(
        severity,
      );
    }
  });
  it('requires a known type and a text, and rejects an unknown severity', () => {
    expect(createNoteSchema.safeParse({ text: 'x' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ type: 'bad', text: 'x' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ type: 'other', text: '   ' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ type: 'other', text: 'x', severity: 'huge' }).success).toBe(
      false,
    );
  });
});
