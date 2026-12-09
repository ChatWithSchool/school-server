import { gradeFeedbackSchema, gradesBulkSchema } from './schema';

const STUDENT = '64b000000000000000000005';

describe('G01 schemas', () => {
  it('accepts a valid bulk body: a score, 0 and an empty cell (null)', () => {
    const body = {
      items: [
        { studentId: STUDENT, score: 87.5 },
        { studentId: '64b000000000000000000006', score: 0 },
        { studentId: '64b000000000000000000007', score: null },
      ],
    };
    expect(gradesBulkSchema.parse(body)).toEqual(body);
  });

  it('accepts valid feedback and trims it', () => {
    expect(gradeFeedbackSchema.parse({ text: '  עבודה יפה ' })).toEqual({ text: 'עבודה יפה' });
  });
});
