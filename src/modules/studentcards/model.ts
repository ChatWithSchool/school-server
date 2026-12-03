import { Schema, model, type InferSchemaType } from 'mongoose';

export const NOTE_TYPES = ['positive', 'discipline', 'other'] as const;
export const NOTE_SEVERITIES = ['low', 'medium', 'high'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
export type NoteSeverity = (typeof NOTE_SEVERITIES)[number];

/**
 * Behavior notes of a student (screens S06 and S03). Collection owned by the screen: student_notes.
 * The fields follow the StudentNote schema of the contract (openapi.yaml), without institutionId.
 * The date shown in the list is createdAt.
 * Reads: students (the student and its class) and users (the author).
 */
const studentNoteSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    /** "נכתב ע"י" in the table. */
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTE_TYPES, required: true },
    /** null when the note has no severity. */
    severity: { type: String, enum: [...NOTE_SEVERITIES, null], default: null },
    /** The description of the note. */
    text: { type: String, required: true, trim: true },
    /** v1-lite: stored, but controlling it per note is deferred. */
    visibleToParent: { type: Boolean, default: false },
    /** Soft delete: the record stays, with the reason (null while the note is active). */
    deletedAt: { type: Date, default: null },
    deleteReason: { type: String, default: null },
  },
  { timestamps: true, collection: 'student_notes' },
);
studentNoteSchema.index({ studentId: 1, createdAt: -1 });

export type StudentNoteDoc = InferSchemaType<typeof studentNoteSchema>;
export const StudentNote = model('StudentNote', studentNoteSchema);
