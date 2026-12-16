import { Department, DoctorProfile } from '../models/index.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listDepartments = asyncHandler(async (_req, res) => {
  const departments = await Department.find({ isActive: true }).sort({ name: 1 }).lean();

  const counts = await DoctorProfile.aggregate([
    { $match: { verificationStatus: 'Verified' } },
    { $group: { _id: '$department', doctorCount: { $sum: 1 } } },
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c.doctorCount]));

  const data = departments.map((dept) => ({
    ...dept,
    verifiedDoctorCount: countMap.get(dept._id.toString()) || 0,
  }));

  res.status(200).json({
    success: true,
    departments: data,
  });
});
