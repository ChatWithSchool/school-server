import { Schema, model, type InferSchemaType } from 'mongoose';
import { DATE_ONLY } from '../../utils/dateOnly';

const classTransferSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    fromClassId: { type: Schema.Types.ObjectId, ref: 'SchoolClass', required: true },
    toClassId: { type: Schema.Types.ObjectId, ref: 'SchoolClass', required: true },
    effectiveDate: { type: String, required: true, match: DATE_ONLY },
    reason: { type: String, trim: true, default: null },
    transferredBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'class_transfers' },
);
// the class history of one student, in the student card
classTransferSchema.index({ studentId: 1, effectiveDate: 1 });

export type ClassTransferDoc = InferSchemaType<typeof classTransferSchema>;
export const ClassTransfer = model('ClassTransfer', classTransferSchema);
