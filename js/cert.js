// =====================================================================
//  cert.js — completion certificate (printable, scales with its width)
// =====================================================================
import { fmt, sig } from './ui.js';
import { PROJECT, BADGES } from './config.js';
import { STEPS } from './lab.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderCert(root, app) {
  const s = app.lab.s;
  const need = STEPS.findIndex(x => x.id === 'analysis');
  if (!s || s.step <= need) {
    const k = s ? s.step : 0;
    root.innerHTML = `<h2>الشهادة</h2><p class="lead">تُمنح بعد إكمال التجربة وتحليل النتائج واستخراج Csf.</p>
      <div class="card empty"><span class="big" aria-hidden="true">🔒</span>أكملت <b class="num">${k}</b> من <b class="num">${STEPS.length}</b> خطوة.
      <div class="meter" style="width:min(360px, 80%);margin:16px auto"><span style="width:${k / STEPS.length * 100}%"></span></div>
      <button class="btn primary" data-go="lab">أكمل التجربة</button></div>`;
    return;
  }
  const ok = s.readings.filter(r => r.ok).length;
  const acc = s.stats.attempts ? Math.round(100 * s.stats.correct / s.stats.attempts) : 0;
  const date = new Date().toLocaleDateString('ar-LY', { year: 'numeric', month: 'long', day: 'numeric' });
  const got = Object.entries(BADGES).filter(([k]) => s.badges[k]);
  root.innerHTML = `
  <div class="cert-wrap"><div class="cert" id="cert-card">
    <div class="cert-head">
      <div style="text-align:right"><b>${PROJECT.university}</b><br>${PROJECT.college}<br><small>${PROJECT.department}</small></div>
      <img src="assets/crest.png" alt="شعار الكلية">
      <div style="text-align:left;direction:ltr"><b>${PROJECT.universityEn}</b><br>${PROJECT.collegeEn}<br><small>${PROJECT.departmentEn}</small></div>
    </div>
    <h1>شهادة إتمام تجربة مخبرية</h1>
    <div class="inst">مقرر ${PROJECT.course} (${PROJECT.courseEn})</div>
    <p style="margin-top:1.4cqw">تشهد منصة <b>${PROJECT.platform}</b> للمختبر الافتراضي بأن الطالب</p>
    <div class="who">${esc(s.name)}</div>
    <p>${s.id && s.id !== '0' ? `رقم القيد: <b>${esc(s.id)}</b><br>` : ''}
      قد أجرى بنفسه تجربة <b>غليان المسبح — أثر فرق الحرارة ΔTe</b>، وسجّل <b>${ok}</b> قراءة وحسب نتائجها،
      واستخرج ثابت السطح <b class="num">Csf = ${s.csfStudent != null ? sig(s.csfStudent, 4) : '—'}</b>${s.chf ? ` وقاس الفيض الحرج <b class="num">${fmt(s.chf.q / 1000, 0)} kW/m²</b>` : ''}،
      بدقة حسابات <b class="num">${acc}%</b>${s.quiz != null ? ` ونتيجة اختبار <b class="num">${s.quiz}%</b>` : ''}.</p>
    ${got.length ? `<div class="cert-badges">${got.map(([, b]) => `<span>${b.icon} ${b.name}</span>`).join('')}</div>` : ''}
    <div class="sig">
      <div>أستاذة المقرر<br>${PROJECT.instructor}</div>
      <div>إعداد المنصة<br>${PROJECT.author}</div>
    </div>
    <div class="seal"><span style="font-size:2cqw">${PROJECT.platform}</span>مختبر انتقال الحرارة<br>${PROJECT.year}</div>
    <div class="code">FAWARAN • SESSION ${s.code} • ${date}</div>
  </div></div>
  <div class="noprint" style="justify-content:center"><button class="btn primary big" onclick="window.print()">طباعة / حفظ PDF</button></div>`;
}
