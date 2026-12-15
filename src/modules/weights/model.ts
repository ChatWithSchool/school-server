import { Schema, model, type InferSchemaType } from 'mongoose';

export const WEIGHT_TYPES = ['exam', 'quiz', 'assignment'] as const;

// One row of the weights table: a component of the final grade and its share in percent.
const weightItemSchema = new Schema(
  {
    type: { type: String, enum: WEIGHT_TYPES, required: true },
    percent: { type: Number, required: true, min: 0, max: 100 },
  },
  { _id: false },
);

// G06: the weights for the final grade of one subject in one grade level, for a term or the whole year.
// The sum of 100% and "each type once" are checked in the server (zod, server B), not here.
const gradingWeightSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    yearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    // null = the weights apply to the whole year
    termId: { type: Schema.Types.ObjectId, ref: 'Term', default: null },
    gradeLevel: { type: String, required: true, trim: true, minlength: 1, maxlength: 10 },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    weights: {
      type: [weightItemSchema],
      required: true,
      validate: {
        validator: (v: unknown[]) => Array.isArray(v) && v.length >= 1 && v.length <= 3,
        message: 'נדרשים בין 1 ל-3 רכיבי משקל',
      },
    },
  },
  { timestamps: true, collection: 'grading_weights' },
);
gradingWeightSchema.index({ yearId: 1, termId: 1, gradeLevel: 1, subjectId: 1 }, { unique: true });

export type GradingWeightDoc = InferSchemaType<typeof gradingWeightSchema>;
export const GradingWeight = model('GradingWeight', gradingWeightSchema);
