import { Institution, User } from '../../models';
import { ImportJob } from './model';

/** Demo data for S05: one job in every state. Idempotent: the file name is the natural key. */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
  if (!inst) return;
  const author = await User.findOne({ institutionId: inst._id, roles: 'secretary' });
  if (!author) return;

  const items = [
    {
      fileName: 'תלמידים-שכבה-ז.csv',
      status: 'committed',
      totalRows: 16,
      toCreate: 14,
      toUpdate: 2,
      errors: [],
      createdAt: new Date('2026-09-02T07:00:00Z'),
      committedAt: new Date('2026-09-02T07:05:00Z'),
    },
    {
      fileName: 'תלמידים-שכבה-ח.csv',
      status: 'committed',
      totalRows: 12,
      toCreate: 10,
      toUpdate: 0,
      errors: [
        { row: 4, field: 'nationalId', message: 'תעודת זהות לא תקינה' },
        { row: 9, field: 'className', message: 'כיתה לא קיימת' },
      ],
      createdAt: new Date('2026-09-03T08:00:00Z'),
      committedAt: new Date('2026-09-03T08:10:00Z'),
    },
    {
      fileName: 'תלמידים-חדשים.csv',
      status: 'validated',
      totalRows: 3,
      toCreate: 2,
      toUpdate: 0,
      errors: [{ row: 3, field: 'lastName', message: 'חסר שם משפחה' }],
      createdAt: new Date('2026-10-11T09:00:00Z'),
      committedAt: null,
    },
    {
      fileName: 'קובץ-ישן.csv',
      status: 'cancelled',
      totalRows: 5,
      toCreate: 0,
      toUpdate: 5,
      errors: [],
      createdAt: new Date('2026-10-12T09:00:00Z'),
      committedAt: null,
    },
  ];
  for (const item of items) {
    await ImportJob.updateOne(
      { institutionId: inst._id, fileName: item.fileName },
      {
        $set: {
          ...item,
          institutionId: inst._id,
          createdBy: author._id,
          updatedAt: item.committedAt ?? item.createdAt,
        },
      },
      { upsert: true, timestamps: false }, // fixed dates, the same on every run
    );
  }
}
