// =====================================================================
//  config.js — project identity + per-student session
// =====================================================================
import { BoilingModel, CSF_BOOK, hashString, mulberry32, W } from './physics.js';

export const PROJECT = {
  author: 'أنس عبد الحكيم سعيد المساوي',
  authorEn: 'Anas Abdulhakim Saeed Al-Masawi',
  instructor: 'أ. إيناس الثني',
  instructorEn: 'Eng. Enas Al-Thani',
  course: 'انتقال الحرارة',
  courseEn: 'Heat Transfer',
  department: 'قسم الهندسة النفطية',
  departmentEn: 'Department of Petroleum Engineering',
  platform: 'فَوَران',
  platformEn: 'Fawaran',
  tagline: 'المختبر الافتراضي لغليان المسبح',
  college: 'كلية هندسة النفط والغاز',
  collegeEn: 'Faculty of Oil & Gas Engineering',
  university: 'جامعة الزاوية',
  universityEn: 'University of Zawia',
  caseTitle: 'الحالة 1 — غليان المسبح: أثر فرق الحرارة ΔTe',
  caseTitleEn: 'Case 1 — Pool Boiling: Effect of Excess Temperature ΔTe',
  year: '2026',
};

// one colour per boiling regime, used everywhere (3-D HUD, charts, theory, home)
export const REGIMES = {
  none: { name: 'لا غليان', short: 'سكون', color: '#6f8796' },
  nc: { name: 'حمل طبيعي', short: 'حمل', color: '#4cc3ff' },
  nb: { name: 'غليان نووي', short: 'نووي', color: '#44e08a' },
  tb: { name: 'غليان انتقالي', short: 'انتقالي', color: '#ffd24a' },
  fb: { name: 'غليان غشائي', short: 'غشائي', color: '#ff5a4f' },
};

// small achievements, earned during the experiment
export const BADGES = {
  safety:    { icon: '🥽', name: 'السلامة أولاً', desc: 'ارتديت النظارة والقفازات قبل لمس الأجهزة' },
  precise:   { icon: '🎯', name: 'يد ثابتة', desc: 'ملأت الكأس ضمن ±0.1 cm من المستوى المطلوب' },
  firsttry:  { icon: '🧮', name: 'حاسب ماهر', desc: '5 قراءات حسبتها صحيحة من أول محاولة' },
  explorer:  { icon: '🧭', name: 'مستكشف المنحنى', desc: 'غطّت قراءاتك مدى ΔTe لا يقل عن 12 °C' },
  datahound: { icon: '📈', name: 'جامع البيانات', desc: '14 قراءة صحيحة أو أكثر' },
  lens:      { icon: '🔬', name: 'عين العالِم', desc: 'راقبت ولادة الفقاعات بالعدسة والحركة البطيئة' },
  thermal:   { icon: '🌡️', name: 'رؤية حرارية', desc: 'شاهدت عمود الحرارة بالكاميرا الحرارية' },
  chf:       { icon: '🔥', name: 'حارس الفيض الحرج', desc: 'قست q″max من آخر نقطة مستقرة قبل الانهيار' },
  csf:       { icon: '🧪', name: 'مستخرج الثوابت', desc: 'استخرجت ثابت السطح Csf لجهازك' },
  quiz:      { icon: '🏆', name: 'فاهم الغليان', desc: 'حصلت على 75% أو أكثر في الاختبار' },
};

const KEY = 'boiling-lab-session-v1';

// One experiment session. Each student (name + ID) gets a different apparatus:
// heater diameter, unknown surface condition (Csf), room temperature,
// supply resistance, instrument noise — so every student's results are their own.
export function createSession(name, id) {
  const seed = hashString(`${name.trim()}|${id.trim()}`);
  const rnd = mulberry32(seed);
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const D = pick([0.020, 0.022, 0.024, 0.025, 0.026, 0.028, 0.030]);       // m
  const Csf = +(CSF_BOOK * (1 + (rnd() - 0.5) * 0.26)).toFixed(5);           // ±13 %
  const chfFactor = 1 + (rnd() - 0.5) * 0.12;                                  // ±6 %
  return {
    name: name.trim(), id: id.trim(), seed,
    code: seed.toString(36).toUpperCase().padStart(7, '0').slice(-7),
    created: new Date().toISOString(),
    D, Csf, chfFactor,
    R: pick([18, 20, 22, 24]),                       // heater resistance, ohm
    Tamb: +(18 + rnd() * 10).toFixed(1),             // room temperature
    tcBias: +((rnd() - 0.5) * 0.2).toFixed(2),        // thermocouple bias, °C
    waterTarget: +(6 + rnd() * 1.5).toFixed(1),       // required fill level, cm
    step: 0,
    readings: [],          // {id, Ts, Tsat, V, I, student:{dTe,P,q,h}, ok}
    tsatRecorded: null,
    chf: null,             // {V, I, P, q}
    csfStudent: null,
    quiz: null,
    stats: { attempts: 0, correct: 0, startedAt: Date.now() },
    done: {},
    badges: {},
  };
}
// sessions saved by older versions of the platform keep working
function normalize(s) {
  s.badges = s.badges || {}; s.done = s.done || {}; s.readings = s.readings || [];
  s.stats = s.stats || { attempts: 0, correct: 0, startedAt: Date.now() };
  return s;
}

export function modelFor(s) {
  return new BoilingModel(s.D, s.Csf, s.chfFactor);
}

export function saveSession(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
}
export function loadSession() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.seed ? normalize(s) : null; }
  catch (e) { return null; }
}
export function clearSession() { try { localStorage.removeItem(KEY); } catch (e) {} }

export const TSAT = W.Tsat;
