import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * I01 · אשף הקמת מוסד: מבנה בית הספר.
 * The grade levels (שכבות) the wizard creates for the institution, with the class count of each
 * level. The classes themselves are the shared collection `classes` (src/models/schoolClass.model.ts)
 * — the screen reads them, it does not own them.
 */
const gradeLevelSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    yearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    name: { type: String, required: true, trim: true },
    order: { type: Number, required: true },
    classCount: { type: Number, required: true, min: 1 },
  },
  { timestamps: true, collection: 'grade_levels' },
);
gradeLevelSchema.index({ institutionId: 1, yearId: 1, name: 1 }, { unique: true });

export type GradeLevelDoc = InferSchemaType<typeof gradeLevelSchema>;
export const GradeLevel = model('GradeLevel', gradeLevelSchema);
