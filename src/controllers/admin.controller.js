import mongoose from 'mongoose';
import {
  AiConversation,
  Appointment,
  Department,
  DoctorProfile,
  Payment,
  Ticket,
  User,
} from '../models/index.js';
import { sanitizeUser } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALLOWED_ROLES = ['patient', 'operator', 'admin'];
const ALLOWED_BADGES = ['None', 'Verified', 'Top Specialist', 'Senior Consultant'];
const ALLOWED_TICKET_STATUS = ['Open', 'In-Review', 'Resolved'];

function makeSlug(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const getAdminOverview = asyncHandler(async (_req, res) => {
  const [
    usersByRole,
    doctorsByStatus,
    appointmentsByStatus,
    revenueAgg,
    refundAlertCount,
    openTicketCount,
    activeDepartmentCount,
  ] = await Promise.all([
    User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $project: { _id: 0, role: '$_id', count: 1 } },
    ]),
    DoctorProfile.aggregate([
      { $group: { _id: '$verificationStatus', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    Appointment.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    Payment.aggregate([
      { $match: { status: 'Paid' } },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$amount' },
          paidTransactions: { $sum: 1 },
        },
      },
      { $project: { _id: 0, totalRevenue: 1, paidTransactions: 1 } },
    ]),
    Payment.countDocuments({ status: 'RefundRequired' }),
    Ticket.countDocuments({ status: { $in: ['Open', 'In-Review'] } }),
    Department.countDocuments({ isActive: true }),
  ]);

  const roleCounts = Object.fromEntries(usersByRole.map((r) => [r.role, r.count]));
  const doctorCounts = Object.fromEntries(doctorsByStatus.map((d) => [d.status, d.count]));
  const bookingCounts = Object.fromEntries(appointmentsByStatus.map((a) => [a.status, a.count]));
  const rev = revenueAgg[0] || { totalRevenue: 0, paidTransactions: 0 };

  res.status(200).json({
    success: true,
    overview: {
      totalUsers: Object.values(roleCounts).reduce((a, b) => a + b, 0),
      roleCounts,
      doctorCounts,
      bookingCounts,
      totalBookings: Object.values(bookingCounts).reduce((a, b) => a + b, 0),
      totalRevenue: rev.totalRevenue,
      paidTransactions: rev.paidTransactions,
      refundAlertCount,
      openTicketCount,
      activeDepartmentCount,
    },
  });
});

export const listAdminDoctors = asyncHandler(async (req, res) => {
  const { status = '' } = req.query;
  const query = {};
  if (status && ['Unverified', 'Pending', 'Verified', 'Suspended'].includes(status)) {
    query.verificationStatus = status;
  }

  const doctors = await DoctorProfile.find(query)
    .populate('user', 'name email avatarUrl isActive createdAt')
    .populate('department', 'name slug')
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    doctors,
  });
});

export const verifyDoctorProfile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid doctor profile ID', 400);
  }

  const {
    verificationStatus = 'Verified',
    badge = 'Verified',
    isFeatured,
  } = req.body || {};

  if (!['Verified', 'Pending', 'Unverified'].includes(verificationStatus)) {
    throw new AppError('Invalid verification status', 400);
  }
  if (!ALLOWED_BADGES.includes(badge)) {
    throw new AppError('Invalid specialist badge value', 400);
  }

  const doctor = await DoctorProfile.findById(id);
  if (!doctor) {
    throw new AppError('Doctor profile not found', 404);
  }

  doctor.verificationStatus = verificationStatus;
  doctor.badge = verificationStatus === 'Verified' ? badge : 'None';
  if (verificationStatus === 'Verified') {
    doctor.verifiedAt = new Date();
    doctor.verifiedBy = req.user._id;
  }
  if (typeof isFeatured === 'boolean') {
    doctor.isFeatured = isFeatured;
  }

  await doctor.save();

  const populated = await DoctorProfile.findById(doctor._id)
    .populate('user', 'name email avatarUrl isActive')
    .populate('department', 'name slug')
    .lean();

  res.status(200).json({
    success: true,
    message: `Doctor verification updated to ${doctor.verificationStatus}`,
    doctor: populated,
  });
});

export const updateDoctorStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid doctor profile ID', 400);
  }

  const { verificationStatus } = req.body || {};
  if (!['Suspended', 'Verified'].includes(verificationStatus)) {
    throw new AppError('Status must be Suspended or Verified', 400);
  }

  const doctor = await DoctorProfile.findById(id);
  if (!doctor) {
    throw new AppError('Doctor profile not found', 404);
  }

  doctor.verificationStatus = verificationStatus;
  if (verificationStatus === 'Verified' && doctor.badge === 'None') {
    doctor.badge = 'Verified';
    doctor.verifiedAt = doctor.verifiedAt || new Date();
    doctor.verifiedBy = req.user._id;
  }
  await doctor.save();

  const populated = await DoctorProfile.findById(doctor._id)
    .populate('user', 'name email avatarUrl isActive')
    .populate('department', 'name slug')
    .lean();

  res.status(200).json({
    success: true,
    message:
      verificationStatus === 'Suspended'
        ? 'Doctor account suspended'
        : 'Doctor account reactivated',
    doctor: populated,
  });
});

export const listAdminUsers = asyncHandler(async (req, res) => {
  const { role = '' } = req.query;
  const query = {};
  if (role && ALLOWED_ROLES.includes(role)) {
    query.role = role;
  }

  const users = await User.find(query).sort({ createdAt: -1 }).lean();

  res.status(200).json({
    success: true,
    users: users.map(sanitizeUser),
  });
});

export const updateUserRoleOrStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid user ID', 400);
  }

  const user = await User.findById(id);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const { role, isActive } = req.body || {};

  if (user._id.equals(req.user._id)) {
    if (role && role !== 'admin') {
      throw new AppError('You cannot remove your own admin role', 400);
    }
    if (isActive === false) {
      throw new AppError('You cannot deactivate your own admin account', 400);
    }
  }

  if (role !== undefined) {
    if (!ALLOWED_ROLES.includes(role)) {
      throw new AppError('Role must be patient, operator, or admin', 400);
    }
    user.role = role;
  }

  if (typeof isActive === 'boolean') {
    user.isActive = isActive;
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: 'User account updated',
    user: sanitizeUser(user),
  });
});

export const listAdminDepartments = asyncHandler(async (_req, res) => {
  const [departments, counts] = await Promise.all([
    Department.find().sort({ name: 1 }).lean(),
    DoctorProfile.aggregate([
      { $match: { verificationStatus: 'Verified' } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
  const data = departments.map((d) => ({
    ...d,
    verifiedDoctorCount: countMap.get(d._id.toString()) || 0,
  }));

  res.status(200).json({
    success: true,
    departments: data,
  });
});

export const createAdminDepartment = asyncHandler(async (req, res) => {
  const { name, description, icon = 'Stethoscope', clinicLocation = '' } = req.body || {};

  if (!name?.trim() || !description?.trim()) {
    throw new AppError('Department name and description are required', 400);
  }

  const slug = makeSlug(name);
  const existing = await Department.findOne({ $or: [{ slug }, { name: name.trim() }] });
  if (existing) {
    throw new AppError('A department with this name or slug already exists', 409);
  }

  const department = await Department.create({
    name: name.trim(),
    slug,
    description: description.trim(),
    icon: String(icon || 'Stethoscope').trim(),
    clinicLocation:
      String(clinicLocation || '').trim() || 'CareSync Medical Plaza, Dhaka',
    isActive: true,
  });

  res.status(201).json({
    success: true,
    message: `Department "${department.name}" created`,
    department,
  });
});

export const updateAdminDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid department ID', 400);
  }

  const dept = await Department.findById(id);
  if (!dept) {
    throw new AppError('Department not found', 404);
  }

  const { name, description, icon, clinicLocation, isActive } = req.body || {};

  if (typeof name === 'string' && name.trim()) {
    dept.name = name.trim();
    dept.slug = makeSlug(name);
  }
  if (typeof description === 'string' && description.trim()) {
    dept.description = description.trim();
  }
  if (typeof icon === 'string' && icon.trim()) {
    dept.icon = icon.trim();
  }
  if (typeof clinicLocation === 'string' && clinicLocation.trim()) {
    dept.clinicLocation = clinicLocation.trim();
  }
  if (typeof isActive === 'boolean') {
    dept.isActive = isActive;
  }

  await dept.save();

  res.status(200).json({
    success: true,
    message: 'Department updated',
    department: dept,
  });
});

export const listAdminBookings = asyncHandler(async (req, res) => {
  const { status = '' } = req.query;
  const query = {};
  if (
    status &&
    ['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled', 'Expired'].includes(
      status
    )
  ) {
    query.status = status;
  }

  const bookings = await Appointment.find(query)
    .populate('patient', 'name email')
    .populate({
      path: 'doctor',
      select: 'specialty registrationNumber',
      populate: { path: 'user', select: 'name' },
    })
    .populate('department', 'name')
    .populate('slot', 'date startTime endTime mode')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    bookings,
  });
});

export const listAdminPayments = asyncHandler(async (req, res) => {
  const { status = '' } = req.query;
  const query = {};
  if (
    status &&
    ['Unpaid', 'Paid', 'Failed', 'Cancelled', 'RefundRequired', 'Refunded'].includes(status)
  ) {
    query.status = status;
  }

  const payments = await Payment.find(query)
    .populate('patient', 'name email')
    .populate({
      path: 'doctor',
      select: 'registrationNumber specialty',
      populate: { path: 'user', select: 'name' },
    })
    .populate('appointment', 'bookingReference status')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    payments,
  });
});

export const markPaymentRefunded = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid payment ID', 400);
  }

  const payment = await Payment.findById(id);
  if (!payment) {
    throw new AppError('Payment record not found', 404);
  }

  if (payment.status !== 'RefundRequired') {
    throw new AppError('Only RefundRequired payments can be marked Refunded', 400);
  }

  payment.status = 'Refunded';
  await payment.save();

  res.status(200).json({
    success: true,
    message: 'Payment marked as Refunded',
    payment,
  });
});

export const listAdminTickets = asyncHandler(async (_req, res) => {
  const tickets = await Ticket.find().sort({ createdAt: -1 }).limit(100).lean();
  res.status(200).json({
    success: true,
    tickets,
  });
});

export const updateAdminTicketStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid ticket ID', 400);
  }

  const { status } = req.body || {};
  if (!ALLOWED_TICKET_STATUS.includes(status)) {
    throw new AppError('Ticket status must be Open, In-Review, or Resolved', 400);
  }

  const ticket = await Ticket.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true }
  ).lean();

  if (!ticket) {
    throw new AppError('Support ticket not found', 404);
  }

  res.status(200).json({
    success: true,
    message: `Ticket ${ticket.ticketRef} marked ${status}`,
    ticket,
  });
});

export const listAdminAiLogs = asyncHandler(async (_req, res) => {
  const logs = await AiConversation.find()
    .populate('user', 'name email role')
    .populate('recommendedDepartment', 'name slug')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    logs,
  });
});
