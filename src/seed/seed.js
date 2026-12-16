import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { Department, DoctorProfile, Slot, User } from '../models/index.js';
import { addDaysDhaka, dhakaDateTimeToUtc, getDhakaDateString } from '../utils/time.js';

const DEPARTMENTS_DATA = [
  {
    name: 'Cardiology',
    slug: 'cardiology',
    description:
      'Comprehensive heart and vascular care including hypertension, arrhythmia screening, and preventive cardiac evaluations.',
    icon: 'HeartPulse',
    clinicLocation: 'CareSync Heart Center, Dhanmondi, Dhaka',
  },
  {
    name: 'Neurology',
    slug: 'neurology',
    description:
      'Specialized evaluation and management for migraines, stroke recovery, neuropathy, epilepsy, and movement disorders.',
    icon: 'Brain',
    clinicLocation: 'CareSync Neuro Wing, Banani, Dhaka',
  },
  {
    name: 'Pediatrics',
    slug: 'pediatrics',
    description:
      'Dedicated infant, child, and adolescent healthcare covering immunization schedules, growth monitoring, and acute care.',
    icon: 'Baby',
    clinicLocation: 'CareSync Family Clinic, Uttara, Dhaka',
  },
  {
    name: 'Dermatology',
    slug: 'dermatology',
    description:
      'Evidence-based diagnosis and treatment for eczema, acne, fungal infections, allergies, and clinical hair disorders.',
    icon: 'Sparkles',
    clinicLocation: 'CareSync Skin & Wellness, Gulshan-2, Dhaka',
  },
  {
    name: 'Orthopedics',
    slug: 'orthopedics',
    description:
      'Joint, spine, sports injury, and fracture care with personalized rehabilitation and mobility guidance.',
    icon: 'Bone',
    clinicLocation: 'CareSync Ortho Institute, Panthapath, Dhaka',
  },
  {
    name: 'Internal Medicine',
    slug: 'internal-medicine',
    description:
      'Primary adult medicine for diabetes, thyroid imbalance, infectious fevers, respiratory care, and chronic disease control.',
    icon: 'Stethoscope',
    clinicLocation: 'CareSync Medical Plaza, Mirpur-10, Dhaka',
  },
];

const DOCTORS_DATA = [
  {
    name: 'Dr. Farhana Rahman',
    email: 'dr.farhana@caresync.health',
    departmentSlug: 'cardiology',
    specialty: 'Clinical & Interventional Cardiology',
    qualifications: 'MBBS (DMC), FCPS (Medicine), MD (Cardiology)',
    registrationNumber: 'BMDC-A-41820',
    experienceYears: 14,
    consultationFee: 1500,
    clinicName: 'CareSync Heart Center',
    location: 'Dhanmondi, Dhaka',
    bio: 'Senior consultant cardiologist specializing in preventive cardiology, resistant hypertension, and post-angioplasty follow-ups.',
    badge: 'Senior Consultant',
    ratingAverage: 4.9,
    reviewCount: 48,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
  {
    name: 'Dr. Tanvir Ahmed Chowdhury',
    email: 'dr.tanvir@caresync.health',
    departmentSlug: 'neurology',
    specialty: 'Clinical Neurology & Headache Medicine',
    qualifications: 'MBBS, MD (Neurology), MACP (USA)',
    registrationNumber: 'BMDC-A-45219',
    experienceYears: 11,
    consultationFee: 1400,
    clinicName: 'CareSync Neuro Wing',
    location: 'Banani, Dhaka',
    bio: 'Focused on chronic migraine prophylaxis, peripheral neuropathy, and telehealth-assisted stroke rehabilitation.',
    badge: 'Top Specialist',
    ratingAverage: 4.8,
    reviewCount: 36,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
  {
    name: 'Dr. Nusrat Jahan Karim',
    email: 'dr.nusrat@caresync.health',
    departmentSlug: 'pediatrics',
    specialty: 'Pediatrics & Neonatal Care',
    qualifications: 'MBBS, DCH, FCPS (Pediatrics)',
    registrationNumber: 'BMDC-A-49304',
    experienceYears: 10,
    consultationFee: 1000,
    clinicName: 'CareSync Family Clinic',
    location: 'Uttara, Dhaka',
    bio: 'Compassionate pediatrician helping parents navigate childhood nutrition, respiratory allergies, and developmental milestones.',
    badge: 'Verified',
    ratingAverage: 4.9,
    reviewCount: 62,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
  {
    name: 'Dr. Mahbubul Alam Siddiqui',
    email: 'dr.mahbub@caresync.health',
    departmentSlug: 'dermatology',
    specialty: 'Clinical Dermatology & Allergology',
    qualifications: 'MBBS, DDV (BSMMU), MCPS (Dermatology)',
    registrationNumber: 'BMDC-A-51208',
    experienceYears: 9,
    consultationFee: 1200,
    clinicName: 'CareSync Skin & Wellness',
    location: 'Gulshan-2, Dhaka',
    bio: 'Experienced in treating chronic dermatitis, autoimmune skin conditions, and teledermatology visual triage.',
    badge: 'Top Specialist',
    ratingAverage: 4.7,
    reviewCount: 29,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
  {
    name: 'Dr. Ashraful Islam Bhuiyan',
    email: 'dr.ashraful@caresync.health',
    departmentSlug: 'orthopedics',
    specialty: 'Orthopedic Surgery & Sports Medicine',
    qualifications: 'MBBS, MS (Orthopedics), Fellowship in Arthroscopy',
    registrationNumber: 'BMDC-A-38741',
    experienceYears: 15,
    consultationFee: 1300,
    clinicName: 'CareSync Ortho Institute',
    location: 'Panthapath, Dhaka',
    bio: 'Treats knee ligament injuries, lumbar disc pain, osteoarthritis, and fracture recovery with structured physiotherapy plans.',
    badge: 'Senior Consultant',
    ratingAverage: 4.8,
    reviewCount: 41,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
  {
    name: 'Dr. Samira Tasnim Hossain',
    email: 'dr.samira@caresync.health',
    departmentSlug: 'internal-medicine',
    specialty: 'Internal Medicine & Diabetology',
    qualifications: 'MBBS, FCPS (Medicine), CCD (BIRDEM)',
    registrationNumber: 'BMDC-A-53612',
    experienceYears: 8,
    consultationFee: 900,
    clinicName: 'CareSync Medical Plaza',
    location: 'Mirpur-10, Dhaka',
    bio: 'Provides holistic adult medical care for type 2 diabetes, thyroid disorders, seasonal viral fevers, and routine health checks.',
    badge: 'Verified',
    ratingAverage: 4.8,
    reviewCount: 54,
    isFeatured: true,
    verificationStatus: 'Verified',
  },
];

const SLOT_TEMPLATES = [
  { startTime: '10:00', endTime: '10:30', mode: 'In-Person' },
  { startTime: '11:00', endTime: '11:30', mode: 'Online' },
  { startTime: '16:00', endTime: '16:30', mode: 'In-Person' },
  { startTime: '19:30', endTime: '20:00', mode: 'Online' },
];

async function seed() {
  await connectDB();
  console.log('Connected to MongoDB Atlas. Starting CareSync seed...');

  // 1. Seed Admin from env
  const adminPasswordHash = await bcrypt.hash(env.adminPassword, 10);
  await User.findOneAndUpdate(
    { email: env.adminEmail.toLowerCase() },
    {
      $set: {
        name: env.adminName,
        email: env.adminEmail.toLowerCase(),
        passwordHash: adminPasswordHash,
        role: 'admin',
        authProvider: 'local',
        isActive: true,
      },
    },
    { upsert: true, new: true }
  );
  console.log(`Seeded admin user: ${env.adminEmail}`);

  // 2. Seed Test Patient
  const patientPasswordHash = await bcrypt.hash('Patient@2026', 10);
  await User.findOneAndUpdate(
    { email: 'patient@caresync.health' },
    {
      $set: {
        name: 'Arafat Hossain',
        email: 'patient@caresync.health',
        passwordHash: patientPasswordHash,
        role: 'patient',
        authProvider: 'local',
        phone: '+8801711002233',
        gender: 'Male',
        bloodGroup: 'O+',
        address: 'House 18, Road 6, Dhanmondi, Dhaka',
        medicalHistory: 'Mild seasonal allergic rhinitis; no known drug allergies.',
        isActive: true,
      },
    },
    { upsert: true, new: true }
  );
  console.log('Seeded test patient: patient@caresync.health');

  // 3. Seed 6 Departments
  const departmentMap = new Map();
  for (const dept of DEPARTMENTS_DATA) {
    const doc = await Department.findOneAndUpdate(
      { slug: dept.slug },
      { $set: { ...dept, isActive: true } },
      { upsert: true, new: true }
    );
    departmentMap.set(dept.slug, doc);
  }
  console.log(`Seeded ${departmentMap.size} departments.`);

  // 4. Seed Doctors & Upcoming Asia/Dhaka Slots
  const doctorPasswordHash = await bcrypt.hash('Doctor@2026', 10);
  const todayDhaka = getDhakaDateString();
  let slotsCreatedOrUpdated = 0;

  for (const docData of DOCTORS_DATA) {
    const department = departmentMap.get(docData.departmentSlug);
    const user = await User.findOneAndUpdate(
      { email: docData.email.toLowerCase() },
      {
        $set: {
          name: docData.name,
          email: docData.email.toLowerCase(),
          passwordHash: doctorPasswordHash,
          role: 'operator',
          authProvider: 'local',
          isActive: true,
        },
      },
      { upsert: true, new: true }
    );

    const profile = await DoctorProfile.findOneAndUpdate(
      { user: user._id },
      {
        $set: {
          user: user._id,
          department: department._id,
          specialty: docData.specialty,
          qualifications: docData.qualifications,
          registrationNumber: docData.registrationNumber,
          experienceYears: docData.experienceYears,
          consultationFee: docData.consultationFee,
          clinicName: docData.clinicName,
          location: docData.location,
          bio: docData.bio,
          languages: ['English', 'Bengali'],
          consultationModes: ['In-Person', 'Online'],
          verificationStatus: docData.verificationStatus,
          badge: docData.badge,
          verifiedAt: new Date(),
          ratingAverage: docData.ratingAverage,
          reviewCount: docData.reviewCount,
          isFeatured: docData.isFeatured,
        },
      },
      { upsert: true, new: true }
    );

    // Create slots for the next 3 days (days +1 to +3 in Asia/Dhaka so none are in the past)
    for (let dayOffset = 1; dayOffset <= 3; dayOffset += 1) {
      const dateStr = addDaysDhaka(todayDhaka, dayOffset);
      for (const tpl of SLOT_TEMPLATES) {
        const startDateTimeUtc = dhakaDateTimeToUtc(dateStr, tpl.startTime);
        const endDateTimeUtc = dhakaDateTimeToUtc(dateStr, tpl.endTime);

        await Slot.updateOne(
          {
            doctor: profile._id,
            date: dateStr,
            startTime: tpl.startTime,
          },
          {
            $setOnInsert: {
              doctor: profile._id,
              date: dateStr,
              startTime: tpl.startTime,
              endTime: tpl.endTime,
              startDateTimeUtc,
              endDateTimeUtc,
              fee: docData.consultationFee,
              mode: tpl.mode,
              status: 'Available',
            },
          },
          { upsert: true }
        );
        slotsCreatedOrUpdated += 1;
      }
    }
  }

  console.log(`Seeded ${DOCTORS_DATA.length} verified doctors and ${slotsCreatedOrUpdated} slot entries.`);
  await mongoose.disconnect();
  console.log('Seed completed successfully.');
}

seed().catch(async (err) => {
  console.error('Seed failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
