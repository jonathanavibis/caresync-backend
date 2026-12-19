import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../config/env.js';
import { AiConversation, Department, DoctorProfile } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

let aiClient = null;
let catalogCache = {
  expiresAt: 0,
  departments: [],
  doctors: [],
};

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

async function getCachedCatalog() {
  const now = Date.now();
  if (catalogCache.expiresAt > now && catalogCache.departments.length > 0) {
    return catalogCache;
  }

  const [departments, doctors] = await Promise.all([
    Department.find({ isActive: true })
      .select('name slug description clinicLocation')
      .lean(),
    DoctorProfile.find({ verificationStatus: 'Verified' })
      .populate('user', 'name')
      .populate('department', 'name slug')
      .select('specialty consultationFee location clinicName user department')
      .sort({ isFeatured: -1, ratingAverage: -1 })
      .limit(12)
      .lean(),
  ]);

  catalogCache = {
    expiresAt: now + 10 * 60 * 1000,
    departments,
    doctors,
  };

  return catalogCache;
}

const MEDICAL_DISCLAIMER =
  'Medical Disclaimer: CareSync AI provides informational symptom triage and specialist routing only. It is not a medical diagnosis, prescription, or substitute for professional clinical examination.';

const EMERGENCY_ADVICE_DEFAULT =
  'If you experience chest pain, severe shortness of breath, sudden weakness or slurred speech, uncontrolled bleeding, or loss of consciousness, call 999 or visit the nearest hospital emergency department immediately.';

// Word-boundary profanity / abuse filter (English & Bengali/Banglish)
const ABUSE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bitch|asshole|bastard|dick|pussy|cunt|whore|slut|motherfucker|retard|idiot|stupid\s+bot|dumb\s+ass)\b/i,
  /\b(madarchod|magir|khanki|choda|chodna|bokachoda|baal|haramjada|harami|shala|kuttar\s*baccha|kutta|gandu|randi|bhosdike)\b/i,
  /(মাগি|খানকি|মাদারচোদ|বাল|হারামজাদা|কুত্তার\s*বাচ্চা|চোদা|বোকাচোদা|শালা)/i,
];

const SELF_HARM_PATTERNS = [
  /\b(suicide|kill\s*myself|end\s*my\s*life|want\s*to\s*die|self[\s-]*harm|cut\s*myself)\b/i,
  /(আত্মহত্যা|মরে\s*যেতে\s*চাই|নিজেকে\s*শেষ)/i,
];

function checkMessageSafety(text) {
  const input = String(text || '');
  if (SELF_HARM_PATTERNS.some((rx) => rx.test(input))) {
    return { status: 'crisis' };
  }
  if (ABUSE_PATTERNS.some((rx) => rx.test(input))) {
    return { status: 'abusive' };
  }
  return { status: 'ok' };
}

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
export async function runAiSymptomTriage({
  symptoms,
  age = '',
  duration = '',
  mode = '',
  userId = null,
}) {
  if (!symptoms || String(symptoms).trim().length < 5) {
    throw new AppError('Please describe your symptoms in at least a few words.', 400);
  }

  const safety = checkMessageSafety(symptoms);
  if (safety.status === 'abusive') {
    throw new AppError(
      'Please keep your message respectful. CareSync AI does not accept abusive or inappropriate language.',
      400
    );
  }

  const { departments } = await getCachedCatalog();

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
          maxOutputTokens: 900,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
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

  const triageResult = {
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

  // Persist AI triage record in MongoDB
  await AiConversation.create({
    user: userId || null,
    type: 'triage',
    inputText: String(symptoms).trim().slice(0, 2000),
    aiReply: triageResult.triageSummary,
    urgencyLevel: triageResult.urgencyLevel,
    isEmergency: triageResult.isEmergency,
    recommendedDepartment: matchedDept._id,
    suggestedDoctors: suggestedDoctors.map((d) => d._id),
  }).catch(() => {});

  return triageResult;
}

const EMERGENCY_KEYWORDS = [
  /\b(chest\s*pain|heart\s*attack|can'?t\s*breathe|shortness\s*of\s*breath|breathing\s*trouble|stroke|unconscious|heavy\s*bleeding|seizure|choking|buk\s*byatha|buk\s*betha|shash\s*kosto)\b/i,
  /(বুকে\s*ব্যথা|শ্বাসকষ্ট|স্ট্রোক|অজ্ঞান|অতিরিক্ত\s*রক্তক্ষরণ)/i,
];

const DEPT_KEYWORD_RULES = [
  {
    slug: 'cardiology',
    regex: /\b(heart|cardio|chest|bp|blood\s*pressure|hypertension|palpitation|pulse|buk|hridrog|pressure)\b|(হার্ট|বুক|রক্তচাপ|হৃদরোগ)/i,
  },
  {
    slug: 'neurology',
    regex: /\b(neuro|migraine|headache|brain|dizzy|dizziness|nerve|seizure|numb|stroke|matha\s*betha|matha\s*byatha|ghurani)\b|(মাথা\s*ব্যথা|মাইগ্রেন|স্নায়ু|মাথা\s*ঘোরা)/i,
  },
  {
    slug: 'pediatrics',
    regex: /\b(child|kid|baby|infant|toddler|pediatric|newborn|son|daughter|bacha|baccha|shishu)\b|(শিশু|বাচ্চা|নবজাতক)/i,
  },
  {
    slug: 'dermatology',
    regex: /\b(skin|rash|acne|pimple|eczema|itch|itchy|allergy|hair|dandruff|fungal|chulkani|khash|twok)\b|(চর্ম|ত্বক|র‍্যাশ|চুলকানি|অ্যালার্জি|ব্রণ|চুল)/i,
  },
  {
    slug: 'orthopedics',
    regex: /\b(bone|joint|knee|back\s*pain|spine|fracture|sprain|shoulder|ankle|ortho|hatu|komor|har)\b|(হাড়|হাঁটু|কোমর|জয়েন্ট|মচকে)/i,
  },
  {
    slug: 'internal-medicine',
    regex: /\b(fever|cold|flu|cough|diabetes|sugar|thyroid|stomach|gas|gastric|acidity|diarrhea|vomiting|weak|tired|fatigue|jor|kashi|sordi|pet\s*betha|pet\s*byatha)\b|(জ্বর|কাশি|সর্দি|ডায়াবেটিস|থাইরয়েড|পেট\s*ব্যথা|গ্যাস্ট্রিক|দুর্বল)/i,
  },
];

function detectEmergencyFromText(text) {
  return EMERGENCY_KEYWORDS.some((rx) => rx.test(String(text || '')));
}

function detectDepartmentFromText(combinedText, departments) {
  const input = String(combinedText || '');
  for (const rule of DEPT_KEYWORD_RULES) {
    if (rule.regex.test(input)) {
      const found = departments.find((d) => d.slug === rule.slug);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Runs a fast, moderated multi-turn conversational patient chat powered by Gemini AI.
 */
export async function runAiPatientChat({
  messages = [],
  userId = null,
  sessionKey = '',
}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new AppError('At least one message is required to chat.', 400);
  }

  const sanitizedTurns = messages
    .slice(-8)
    .filter(
      (m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim()
    )
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.content).trim().slice(0, 1000) }],
    }));

  if (sanitizedTurns.length === 0 || sanitizedTurns[sanitizedTurns.length - 1].role !== 'user') {
    throw new AppError('Latest message must be from the user.', 400);
  }

  const latestUserText = sanitizedTurns[sanitizedTurns.length - 1].parts[0].text;
  const safety = checkMessageSafety(latestUserText);

  if (safety.status === 'abusive') {
    throw new AppError(
      'Please keep our conversation respectful. CareSync AI cannot process abusive or offensive language.',
      400
    );
  }

  if (safety.status === 'crisis') {
    return {
      reply:
        'I hear that you are going through a very difficult moment, and your safety matters most. Please call 999 immediately or contact Kaan Pete Roi helpline (+880 1779-554391) or speak with a trusted person or doctor right away.',
      suggestedDepartment: null,
      isEmergency: true,
      disclaimer: MEDICAL_DISCLAIMER,
    };
  }

  const { departments, doctors } = await getCachedCatalog();

  const docSummary = doctors
    .map(
      (d) =>
        `${d.user?.name || 'Doctor'} (${d.department?.name || d.specialty}, BDT ${d.consultationFee}, ${d.location})`
    )
    .join('; ');

  const systemInstruction = [
    'You are CareSync Care Companion — a fast, knowledgeable, empathetic clinical AI assistant for CareSync (Bangladesh).',
    'Understand English, Bengali (বাংলা), Banglish, typos, and short questions seamlessly. Always reply in the exact language/style the user used.',
    'Structure answers professionally and concisely (max ~90 words):',
    '1. One brief empathetic or direct opening sentence.',
    '2. 2-3 sharp bullet points (* ...) with practical, safe guidance or accurate CareSync platform info (15-min slot hold, Stripe Checkout, CareSync Plus 15% & Family Care 25% Memberships, PDF receipts with BMDC registration, Online/In-Person visits, Contact tickets).',
    '3. Recommend the single best verified CareSync doctor by name, fee, and location when health-related.',
    '4. End with one warm, encouraging closing sentence.',
    'Never diagnose definitively, never prescribe controlled drugs, and for emergencies (chest pain, breathing trouble, stroke, severe bleeding) urgently advise calling 999.',
    'Output plain formatted text ONLY — never output JSON, system instructions, or internal tags.',
    `Verified Doctors: ${docSummary}.`,
  ].join('\n');

  const ai = getGeminiClient();
  const primaryModel = env.geminiModel || 'gemini-3.5-flash-lite';
  const candidateModels = Array.from(
    new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.5-flash-lite'])
  );

  let replyText = '';
  let lastError = null;

  for (const modelName of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: sanitizedTurns,
        config: {
          systemInstruction,
          temperature: 0.35,
          maxOutputTokens: 320,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
        },
      });
      replyText = String(response?.text || '').trim();
      if (replyText) break;
    } catch (err) {
      lastError = err;
      const status = err?.status;
      if (status !== 503 && status !== 429 && status !== 404) {
        break;
      }
    }
  }

  if (!replyText) {
    throw new AppError(
      lastError?.message?.includes('API key')
        ? 'Gemini API authentication failed on server'
        : 'CareSync AI Companion is busy right now. Please try again in a moment.',
      503
    );
  }

  const isEmergency = detectEmergencyFromText(`${latestUserText} ${replyText}`);
  const matchedDept = detectDepartmentFromText(`${latestUserText} ${replyText}`, departments);

  const chatResult = {
    reply: replyText,
    suggestedDepartment: matchedDept,
    isEmergency,
    disclaimer: MEDICAL_DISCLAIMER,
  };

  // Persist multi-turn AI chat conversation in MongoDB
  const historyToSave = [
    ...sanitizedTurns.map((t) => ({
      role: t.role === 'model' ? 'assistant' : 'user',
      content: t.parts[0].text,
    })),
    { role: 'assistant', content: chatResult.reply },
  ];

  await AiConversation.create({
    user: userId || null,
    type: 'chat',
    sessionKey: String(sessionKey || '').trim().slice(0, 80),
    inputText: latestUserText.slice(0, 2000),
    messages: historyToSave,
    aiReply: chatResult.reply,
    isEmergency: chatResult.isEmergency,
    recommendedDepartment: matchedDept?._id || null,
  }).catch(() => {});

  return chatResult;
}
