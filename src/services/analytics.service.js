import { Appointment, DoctorProfile, Payment, Review } from '../models/index.js';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Computes operator analytics using MongoDB $match, $group, and $project pipelines.
 */
export async function getOperatorAnalyticsData(userId) {
  const doctorProfile = await DoctorProfile.findOne({ user: userId }).lean();
  if (!doctorProfile) {
    return {
      totalRevenue: 0,
      paidTransactions: 0,
      totalConsultations: 0,
      completedConsultations: 0,
      averageRating: 0,
      totalReviews: 0,
      monthlyVolume: [],
    };
  }

  const doctorId = doctorProfile._id;

  const [revenueAgg, monthlyAgg, ratingAgg] = await Promise.all([
    // 1. Revenue summary via $match -> $group -> $project
    Payment.aggregate([
      {
        $match: {
          doctor: doctorId,
          status: 'Paid',
        },
      },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$amount' },
          paidTransactions: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          totalRevenue: 1,
          paidTransactions: 1,
        },
      },
    ]),

    // 2. Monthly consultation volume via $match -> $group -> $project
    Appointment.aggregate([
      {
        $match: {
          doctor: doctorId,
          status: { $in: ['Confirmed', 'In-Progress', 'Completed'] },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: { date: '$createdAt', timezone: 'Asia/Dhaka' } },
            month: { $month: { date: '$createdAt', timezone: 'Asia/Dhaka' } },
          },
          bookings: { $sum: 1 },
          completed: {
            $sum: {
              $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0],
            },
          },
          revenue: { $sum: '$feeSnapshot' },
        },
      },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          bookings: 1,
          completed: 1,
          revenue: 1,
        },
      },
      { $sort: { year: 1, month: 1 } },
    ]),

    // 3. Average rating via $match -> $group -> $project
    Review.aggregate([
      {
        $match: {
          doctor: doctorId,
        },
      },
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$rating' },
          totalReviews: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          averageRating: { $round: ['$averageRating', 2] },
          totalReviews: 1,
        },
      },
    ]),
  ]);

  const revSummary = revenueAgg[0] || { totalRevenue: 0, paidTransactions: 0 };
  const ratingSummary = ratingAgg[0] || {
    averageRating: doctorProfile.ratingAverage || 0,
    totalReviews: doctorProfile.reviewCount || 0,
  };

  const formattedMonthly = monthlyAgg.map((item) => ({
    label: `${MONTH_NAMES[(item.month - 1) % 12]} ${item.year}`,
    year: item.year,
    month: item.month,
    bookings: item.bookings,
    completed: item.completed,
    revenue: item.revenue,
  }));

  const totalConsultations = formattedMonthly.reduce((acc, m) => acc + m.bookings, 0);
  const completedConsultations = formattedMonthly.reduce((acc, m) => acc + m.completed, 0);

  return {
    totalRevenue: revSummary.totalRevenue,
    paidTransactions: revSummary.paidTransactions,
    totalConsultations,
    completedConsultations,
    averageRating: ratingSummary.averageRating,
    totalReviews: ratingSummary.totalReviews,
    monthlyVolume: formattedMonthly,
  };
}
