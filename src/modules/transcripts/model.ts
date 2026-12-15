import { Schema, model, type InferSchemaType } from 'mongoose';

// One subject on the report card. finalScore is null when it could not be computed (missing grades).
const transcriptSubjectSchema = new Schema(
  {
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    finalScore: { type: Number, min: 0, max: 100, default: null },
  },
  { _id: false },
);

// G07: a generated report card. A generated version never changes: generating again adds version + 1.
const transcriptSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    classId: { type: Schema.Types.ObjectId, ref: 'SchoolClass', required: true },
    termId: { type: Schema.Types.ObjectId, ref: 'Term', required: true },
    version: { type: Number, required: true, min: 1 },
    subjects: { type: [transcriptSubjectSchema], required: true },
    homeroomNote: { type: String, trim: true, default: null },
    generatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'transcripts' },
);
transcriptSchema.index({ studentId: 1, termId: 1, version: 1 }, { unique: true });

export type TranscriptDoc = InferSchemaType<typeof transcriptSchema>;
export const Transcript = model('Transcript', transcriptSchema);
