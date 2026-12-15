import { Schema, model, type InferSchemaType } from 'mongoose';

/** Only the row number and the problem: no student details are kept in the report. */
const importErrorSchema = new Schema(
  {
    row: { type: Number, required: true },
    field: { type: String, required: true },
    message: { type: String, required: true },
  },
  { _id: false },
);

const importJobSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    fileName: { type: String, required: true, trim: true },
    status: { type: String, enum: ['validated', 'committed', 'cancelled'], required: true },
    totalRows: { type: Number, required: true, min: 0 },
    toCreate: { type: Number, required: true, min: 0 },
    toUpdate: { type: Number, required: true, min: 0 },
    errors: { type: [importErrorSchema], default: [] },
    committedAt: { type: Date, default: null },
  },
  // "errors" is also the name of a Mongoose document property, hence the flag. The contract needs this name.
  { timestamps: true, collection: 'import_jobs', suppressReservedKeysWarning: true },
);
importJobSchema.index({ institutionId: 1, createdAt: -1 });

export type ImportJobDoc = InferSchemaType<typeof importJobSchema>;
export const ImportJob = model('ImportJob', importJobSchema);
