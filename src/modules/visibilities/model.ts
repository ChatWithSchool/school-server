import { Schema, model } from 'mongoose';

const visibilitySettingSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    infoType: {
      type: String,
      enum: ['attendance', 'grades', 'notes', 'timetable'],
      required: true,
    },
    parent: { type: Boolean, required: true },
    student: { type: Boolean, required: true },
    teacher: { type: Boolean, required: true },
  },
  { timestamps: true, collection: 'visibility_settings' },
);
visibilitySettingSchema.index({ institutionId: 1, infoType: 1 }, { unique: true });

export const VisibilitySetting = model('VisibilitySetting', visibilitySettingSchema);