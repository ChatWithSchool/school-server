import { Types } from 'mongoose';
import { AcademicYear, Institution } from '../models';

export async function getActiveYearId(institutionId: string): Promise<Types.ObjectId | undefined> {
  const institution = await Institution.findById(institutionId).select('activeYearId').lean();
  if (institution?.activeYearId) return institution.activeYearId as Types.ObjectId;

  const activeYear = await AcademicYear.findOne({ institutionId, status: 'active' })
    .sort({ startDate: -1 })
    .lean();
  return activeYear?._id;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
