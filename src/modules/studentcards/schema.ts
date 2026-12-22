import { z } from 'zod';
import { NOTE_SEVERITIES, NOTE_TYPES } from './model';

/** POST /students/{id}/notes. The author and the date (createdAt) come from the server. */
export const createNoteSchema = z.object({
  type: z.enum(NOTE_TYPES, { errorMap: () => ({ message: 'יש לבחור סוג הערה' }) }),
  // an empty value from the form means "no severity"
  severity: z
    .preprocess(
      (v) => (v === '' ? null : v),
      z.enum(NOTE_SEVERITIES, { errorMap: () => ({ message: 'החומרה אינה מוכרת' }) }).nullish(),
    )
    .transform((v) => v ?? null),
  text: z
    .string({ required_error: 'חובה תיאור' })
    .trim()
    .min(1, 'חובה תיאור')
    .max(2000, 'התיאור ארוך מדי'),
  visibleToParent: z.boolean().default(false),
});
export type CreateNote = z.infer<typeof createNoteSchema>;

/** The text of a tag (StudentTagInput.tag): trimmed, 1 to 30 characters. */
const tagText = z
  .string({ required_error: 'חובה תגית', invalid_type_error: 'התגית חייבת להיות טקסט' })
  .trim()
  .min(1, 'חובה תגית')
  .max(30, 'התגית ארוכה מדי (עד 30 תווים)');

/** POST /students/{id}/tags and the {tag} of DELETE /students/{id}/tags/{tag}. */
export const tagSchema = z.object({ tag: tagText });
export type TagInput = z.infer<typeof tagSchema>;
