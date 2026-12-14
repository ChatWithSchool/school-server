import { z } from 'zod';

// ImportFileInput in the contract
export const importFileSchema = z.object({
  fileName: z
    .string({ required_error: 'חסר שם קובץ' })
    .trim()
    .min(1, 'חסר שם קובץ')
    .max(200, 'שם הקובץ ארוך מדי'),
  // not trimmed: an empty first line would move every row number in the error report
  csv: z
    .string({ required_error: 'הקובץ ריק' })
    .max(2_000_000, 'הקובץ גדול מדי (עד 2MB)')
    .refine((s) => s.trim().length > 0, 'הקובץ ריק'),
});

// StudentImportCommitRequest in the contract
export const importCommitSchema = importFileSchema.extend({
  jobId: z
    .string({ required_error: 'חסר מזהה ייבוא' })
    .regex(/^[a-f\d]{24}$/i, 'מזהה ייבוא לא תקין'),
});

export type ImportFile = z.infer<typeof importFileSchema>;
export type ImportCommit = z.infer<typeof importCommitSchema>;
