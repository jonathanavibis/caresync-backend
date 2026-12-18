import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../config/env.js';
import { Department, DoctorProfile } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

let aiClient = null;

function getGeminiClient() {
  if (!env.geminiApiKey) {
    throw new AppError(
      'AI Health Assistant is not configured on the server (missing GEMINI_API_KEY).',
      503
    );
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return aiClient;
}

const MEDICAL_DISCLAIMER =
  'Medical Disclaimer: CareSync AI provides informational symptom triage and specialist routing only. It is not a medical diagnosis, prescription, or substitute for professional clinical examination.';

const EMERGENCY_ADVICE_DEFAULT =
  'If you experience chest pain, severe shortness of breath, sudden weakness or slurred speech, uncontrolled bleeding, or loss of consciousness, call 999 or visit the nearest hospital emergency department immediately.';

function extractJsonText(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  return JSON.parse(cleaned);
}

/**
 * Runs server-side Gemini triage and pairs guidance with real verified CareSync doctors from MongoDB.
 */
export async function runAiSymptomTriage({ symptoms, age = '', duration = '', mode = '' }) {
  if (!symptoms || String(symptoms).trim().length < 5) {
    throw new AppError('Please describe your symptoms in at least a few words.', 400);
  }

  const departments = await Department.find({ isActive: true })
    .select('name slug description clinicLocation')
    .lean();

  if (departments.length === 0) {
    throw new AppError('No active medical departments are available for routing.', 503);
  }

  const deptCatalogText = departments
    .map((d) => `- slug: "${d.slug}", name: "${d.name}", focus: ${d.description}`)
    .join('\n');

  const prompt = [
    `Patient Symptoms: ${String(symptoms).trim()}`,
    age ? `Patient Age: ${String(age).trim()}` : '',
    duration ? `Duration: ${String(duration).trim()}` : '',
    mode ? `Preferred Mode: ${String(mode).trim()}` : '',
    '',
    'Available CareSync Departments (pick the single best matching slug):',
    deptCatalogText,
  ]
    .filter(Boolean)
    .join('\n');

  const ai = getGeminiClient();
  const primaryModel = env.geminiModel || 'gemini-3.5-flash-lite';
  const candidateModels = Array.from(
    new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.5-flash-lite'])
  );

  let parsed = null;
  let lastError = null;

  for (const modelName of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'You are CareSync Clinical Triage Assistant. Provide cautious, supportive, non-diagnostic triage guidance, flag emergency red-flag symptoms clearly, and select the single best department slug from the provided list.',
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              urgencyLevel: {
                type: Type.STRING,
                enum: ['Self-Care', 'Routine', 'Urgent', 'Emergency'],
              },
              isEmergency: { type: Type.BOOLEAN },
              recommendedDepartmentSlug: { type: Type.STRING },
              triageSummary: { type: Type.STRING },
              emergencyAdvice: { type: Type.STRING },
              nextSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'urgencyLevel',
              'isEmergency',
              'recommendedDepartmentSlug',
              'triageSummary',
              'emergencyAdvice',
              'nextSteps',
            ],
          },
        },
      });

      parsed = extractJsonText(response?.text || '');
      break;
    } catch (err) {
      lastError = err;
      const status = err?.status;
      if (status !== 503 && status !== 429 && status !== 404) {
        break;
      }
    }
  }

  if (!parsed) {
    throw new AppError(
      lastError?.message?.includes('API key')
        ? 'Gemini API authentication failed on server'
        : 'AI triage service is experiencing temporary high demand. Please retry shortly or browse specialists directly.',
      503
    );
  }

  const matchedDept =
    departments.find(
      (d) =>
        d.slug.toLowerCase() ===
        String(parsed?.recommendedDepartmentSlug || '').toLowerCase()
    ) ||
    departments.find((d) => d.slug === 'internal-medicine') ||
    departments[0];

  // Fetch real verified doctors from MongoDB matching the suggested department
  let suggestedDoctors = await DoctorProfile.find({
    verificationStatus: 'Verified',
    department: matchedDept._id,
  })
    .populate('user', 'name avatarUrl')
    .populate('department', 'name slug icon')
    .sort({ isFeatured: -1, ratingAverage: -1, reviewCount: -1 })
    .limit(3)
    .lean();

  if (suggestedDoctors.length === 0) {
    suggestedDoctors = await DoctorProfile.find({ verificationStatus: 'Verified' })
      .populate('user', 'name avatarUrl')
      .populate('department', 'name slug icon')
      .sort({ isFeatured: -1, ratingAverage: -1 })
      .limit(3)
      .lean();
  }

  return {
    urgencyLevel: ['Self-Care', 'Routine', 'Urgent', 'Emergency'].includes(parsed?.urgencyLevel)
      ? parsed.urgencyLevel
      : 'Routine',
    isEmergency: Boolean(parsed?.isEmergency) || parsed?.urgencyLevel === 'Emergency',
    triageSummary:
      parsed?.triageSummary ||
      `Based on your description, we recommend consulting a ${matchedDept.name} specialist.`,
    emergencyAdvice: parsed?.emergencyAdvice || EMERGENCY_ADVICE_DEFAULT,
    nextSteps: Array.isArray(parsed?.nextSteps) ? parsed.nextSteps.slice(0, 5) : [],
    recommendedDepartment: matchedDept,
    suggestedDoctors,
    disclaimer: MEDICAL_DISCLAIMER,
  };
}
