import { Router } from 'express';
import { authorizeAny } from '../../middleware/authorize';
import { User } from '../../models';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();

// GET /api/teachers  (I06 · T02 · רשימת מורים לבחירה)
// התשובה זהה לסכמה TeacherOptionList בחוזה: { items: [{ id, firstName, lastName }] }
// בורר המורה ב-I06 וב-T02. מי שעובד באחד מהמסכים האלה (הנהלה, רכזת) מקבל את הרשימה,
// בלי הרשאת I04 ובלי פרטי קשר של הצוות. נכתב בידי ראשות הצוות.
router.get(
  '/teachers',
  authorizeAny(['I06', 'T02'], 'read'),
  asyncHandler(async (req, res) => {
    const teachers = await User.find({
      institutionId: req.user!.institutionId,
      roles: { $in: ['teacher', 'homeroom'] },
      // invited: a teacher who was added and has not set a password yet can already be assigned.
      status: { $in: ['active', 'invited'] },
    })
      .select('firstName lastName')
      .lean();

    const items = teachers
      .sort(
        (a, b) =>
          a.lastName.localeCompare(b.lastName, 'he') ||
          a.firstName.localeCompare(b.firstName, 'he') ||
          String(a._id).localeCompare(String(b._id)),
      )
      .map((u) => ({ id: String(u._id), firstName: u.firstName, lastName: u.lastName }));

    res.json({ items });
  }),
);

export default router;
