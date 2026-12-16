import mongoose from 'mongoose';
import { Department, DoctorProfile, Review, Slot, User } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const getFeaturedDoctors = asyncHandler(async (_req, res) => {
  const doctors = await DoctorProfile.find({
    verificationStatus: 'Verified',
    isFeatured: true,
  })
    .populate('user', 'name avatarUrl')
    .populate('department', 'name slug icon')
    .sort({ ratingAverage: -1, reviewCount: -1 })
    .limit(6)
    .lean();

  const [verifiedDoctorCount, departmentCount, openSlotCount] = await Promise.all([
    DoctorProfile.countDocuments({ verificationStatus: 'Verified' }),
    Department.countDocuments({ isActive: true }),
    Slot.countDocuments({ status: 'Available', startDateTimeUtc: { $gt: new Date() } }),
  ]);

  res.status(200).json({
    success: true,
    doctors,
    metrics: {
      verifiedDoctorCount,
      departmentCount,
      openSlotCount,
    },
  });
});

export const listDoctors = asyncHandler(async (req, res) => {
  const {
    search = '',
    department = '',
    minFee = '',
    maxFee = '',
    location = '',
    mode = '',
    sort = 'rating',
    page = '1',
    limit = '6',
  } = req.query;

  const query = { verificationStatus: 'Verified' };

  // Department filter (supports either ObjectId or department slug)
  if (department && department.trim()) {
    const deptTerm = department.trim();
    if (mongoose.Types.ObjectId.isValid(deptTerm)) {
      query.department = deptTerm;
    } else {
      const deptDoc = await Department.findOne({ slug: deptTerm.toLowerCase() }).select('_id');
      if (!deptDoc) {
        return res.status(200).json({
          success: true,
          doctors: [],
          pagination: { total: 0, page: 1, limit: 6, totalPages: 0 },
          filterOptions: { locations: [] },
        });
      }
      query.department = deptDoc._id;
    }
  }

  // Fee range filter
  if (minFee !== '' || maxFee !== '') {
    query.consultationFee = {};
    if (minFee !== '' && Number.isFinite(Number(minFee))) {
      query.consultationFee.$gte = Number(minFee);
    }
    if (maxFee !== '' && Number.isFinite(Number(maxFee))) {
      query.consultationFee.$lte = Number(maxFee);
    }
    if (Object.keys(query.consultationFee).length === 0) {
      delete query.consultationFee;
    }
  }

  // Location filter
  if (location && location.trim()) {
    query.location = new RegExp(escapeRegex(location.trim()), 'i');
  }

  // Consultation mode filter
  if (mode === 'In-Person' || mode === 'Online') {
    query.consultationModes = mode;
  }

  // Search filter across user name, department name, specialty, clinic, location
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    const [matchingUsers, matchingDepartments] = await Promise.all([
      User.find({ name: rx, role: 'operator' }).select('_id').lean(),
      Department.find({ name: rx }).select('_id').lean(),
    ]);

    query.$or = [
      { specialty: rx },
      { qualifications: rx },
      { clinicName: rx },
      { location: rx },
      ...(matchingUsers.length
        ? [{ user: { $in: matchingUsers.map((u) => u._id) } }]
        : []),
      ...(matchingDepartments.length
        ? [{ department: { $in: matchingDepartments.map((d) => d._id) } }]
        : []),
    ];
  }

  let sortOption = { ratingAverage: -1, reviewCount: -1 };
  if (sort === 'fee_asc') {
    sortOption = { consultationFee: 1, ratingAverage: -1 };
  } else if (sort === 'fee_desc') {
    sortOption = { consultationFee: -1, ratingAverage: -1 };
  } else if (sort === 'experience') {
    sortOption = { experienceYears: -1, ratingAverage: -1 };
  }

  const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
  const limitNum = Math.min(24, Math.max(1, parseInt(String(limit), 10) || 6));
  const skip = (pageNum - 1) * limitNum;

  const [doctors, total, locations] = await Promise.all([
    DoctorProfile.find(query)
      .populate('user', 'name avatarUrl')
      .populate('department', 'name slug icon')
      .sort(sortOption)
      .skip(skip)
      .limit(limitNum)
      .lean(),
    DoctorProfile.countDocuments(query),
    DoctorProfile.distinct('location', { verificationStatus: 'Verified' }),
  ]);

  res.status(200).json({
    success: true,
    doctors,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
    filterOptions: {
      locations: locations.filter(Boolean).sort(),
    },
  });
});

export const getDoctorDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid doctor ID format', 400);
  }

  const doctor = await DoctorProfile.findOne({
    _id: id,
    verificationStatus: 'Verified',
  })
    .populate('user', 'name avatarUrl')
    .populate('department', 'name slug description clinicLocation icon')
    .lean();

  if (!doctor) {
    throw new AppError('Verified specialist not found', 404);
  }

  const now = new Date();
  // Release expired slot holds lazily so patients only see accurate availability
  await Slot.updateMany(
    {
      doctor: doctor._id,
      status: 'Held',
      holdExpiresAt: { $lte: now },
    },
    {
      $set: { status: 'Available', heldBy: null, holdExpiresAt: null },
    }
  );

  const [slots, reviews] = await Promise.all([
    Slot.find({
      doctor: doctor._id,
      status: 'Available',
      startDateTimeUtc: { $gt: now },
    })
      .sort({ startDateTimeUtc: 1 })
      .lean(),
    Review.find({ doctor: doctor._id })
      .populate('patient', 'name avatarUrl')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  res.status(200).json({
    success: true,
    doctor,
    slots,
    reviews,
  });
});
