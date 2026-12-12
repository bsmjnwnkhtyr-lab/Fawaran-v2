// =====================================================================
//  analysis.js — the student's own results: charts, fits, Csf extraction
// =====================================================================
import { $, h, chart, fmt, sig, parseNum, close, toast, confetti, icon, calculator } from './ui.js';
import { audio } from './audio.js';
import { PROJECT, BADGES, REGIMES, saveSession } from './config.js';
import { W, qNucleate, qMax, CSF_BOOK, fitCsf, fitPowerLaw, csfFromPoint } from './physics.js';
import { STEPS } from './lab.js';

const C = { book: '#93a7bd', mine: REGIMES.nb.color, q: '#ffd24a', h: '#4cc3ff', fit: '#b08cff' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderAnalysis(root, app) {
  const s = app.lab.s;
  const pts = s ? s.readings.filter(r => r.ok && r.regime === 'nb' && r.student).map(r => ({ dTe: r.student.dTe, q: r.student.q * 1000, h: r.student.h, r })) : [];
  if (!s || pts.length < 3) {
    root.innerHTML = `<h2>التحليل والنتائج</h2><p class="lead">هنا ستظهر منحنياتك ونتائجك الخاصة.</p>
      <div class="card empty"><span class="big" aria-hidden="true">📊</span>تحتاج إلى 3 قراءات صحيحة على الأقل في نظام الغليان النووي لبدء التحليل
      — لديك الآن <b class="num">${pts.length}</b>.<br><br><button class="btn primary" data-go="lab">أكمل القياسات في المختبر</button></div>`;
    return;
  }
  const fitAll = fitCsf(pts), pl = fitPowerLaw(pts);
  const acc = s.stats.attempts ? 100 * s.stats.correct / s.stats.attempts : 0;
  const dmin = Math.min(...pts.map(p => p.dTe)), dmax = Math.max(...pts.map(p => p.dTe));
  const qmaxP = Math.max(...pts.map(p => p.q)), hmaxP = Math.max(...pts.map(p => p.h));
  const csfDone = s.csfStudent != null;
  const badges = Object.entries(BADGES).map(([k, b]) => `<span class="${s.badges[k] ? 'got' : ''}" title="${b.desc}"><i>${b.icon}</i>${b.name}</span>`).join('');

  root.innerHTML = `
  <h2>التحليل والنتائج</h2>
  <p class="lead">نتائج <b>${esc(s.name)}</b> — رمز الجلسة <span class="num">${s.code}</span> — سخان نحاسي بقطر <span class="num">${(s.D * 100).toFixed(1)} cm</span></p>
  <div class="grid4">
    <div class="card kpi"><b>${pts.length}</b><span>قراءات صحيحة في الغليان النووي</span></div>
    <div class="card kpi"><b>${fmt(dmin, 1)}–${fmt(dmax, 1)}</b><span>مدى ΔTe (°C)</span></div>
    <div class="card kpi"><b>${fmt(qmaxP / 1000, 0)}</b><span>أعلى q″ (kW/m²)</span></div>
    <div class="card kpi"><b>${fmt(acc, 0)}%</b><span>دقة حساباتك من أول محاولة</span></div>
  </div>
  <div class="card" style="margin-top:14px"><div class="chart-h"><h4>أوسمتك</h4><small class="num">${Object.keys(s.badges).length} / ${Object.keys(BADGES).length}</small></div>
    <div class="badge-strip">${badges}</div></div>

  <h3>1) الفيض الحراري ومعامل انتقال الحرارة</h3>
  <div class="grid2">
    <div class="card"><div class="chart-h"><h4>q″ مقابل ΔTe</h4><small>نقاطك مع منحنى Rohsenow</small></div><svg class="chart" id="an-q"></svg></div>
    <div class="card"><div class="chart-h"><h4>h مقابل ΔTe</h4><small>h = q″ / ΔTe</small></div><svg class="chart" id="an-h"></svg></div>
  </div>

  <h3>2) اكتشف قانون الأُس (رسم لوغاريتمي)</h3>
  <div class="grid2" style="grid-template-columns:1.4fr 1fr">
    <div class="card"><svg class="chart" id="an-log"></svg></div>
    <div class="card"><h4>أفضل خط مستقيم لنقاطك</h4>
      <div class="eq"><math display="block"><msup><mi>q</mi><mo>″</mo></msup><mo>=</mo><mn>${sig(pl.a, 4)}</mn><mo>·</mo><mi>Δ</mi><msubsup><mi>T</mi><mi>e</mi><mn>${fmt(pl.m, 3)}</mn></msubsup></math></div>
      <p>الميل التجريبي <b class="num">m = ${fmt(pl.m, 3)}</b> مع <b class="num">R² = ${fmt(pl.r2, 4)}</b>.
      نظرية Rohsenow تتوقع <b>m = 3</b>، والفرق ${fmt(Math.abs(pl.m - 3) / 3 * 100, 1)}% فقط —
      وهذا يؤكد أن <b>q″ ∝ ΔTe³</b> و <b>h ∝ ΔTe²</b>.</p></div>
  </div>

  <h3>3) استخرج ثابت السطح Csf لجهازك بنفسك</h3>
  <div class="card" id="csf-box"></div>

  <h3>4) الفيض الحراري الحرج</h3>
  <div class="card" id="chf-box"></div>

  <h3>5) جدول نتائجك الكامل</h3>
  <div class="card table-wrap"><table class="table" id="an-table"></table></div>
  <div class="noprint">
    <button class="btn cyan" id="an-csv">تصدير البيانات (CSV)</button>
    <button class="btn" id="an-print">طباعة تقرير النتائج</button>
  </div>
  <p style="color:var(--mut);font-size:12.5px;margin-top:20px">${PROJECT.department} — ${PROJECT.college}، ${PROJECT.university} — مقرر ${PROJECT.course} — إشراف ${PROJECT.instructor}</p>`;

  // ---- charts
  const xr = [0, Math.ceil(dmax + 2)];
  const curve = csf => { const a = []; for (let x = 0.5; x <= xr[1]; x += 0.25) a.push([x, qNucleate(x, csf) / 1000]); return a; };
  chart($('#an-q', root), { xr, yr: [0, Math.max(qmaxP / 1000 * 1.25, 50)], xlab: 'ΔTe (°C)', ylab: 'q″ (kW/m²)',
    series: [{ pts: curve(CSF_BOOK), color: C.book, dash: '6 5', width: 2, label: 'Rohsenow (Csf = 0.0128)' },
      ...(csfDone ? [{ pts: curve(s.csfStudent), color: C.mine, width: 2.5, label: `منحناك (Csf = ${sig(s.csfStudent, 3)})` }] : []),
      { pts: pts.map(p => [p.dTe, p.q / 1000]), color: C.q, dots: true, line: false, label: 'قراءاتك' }] });
  const hc = csf => { const a = []; for (let x = 0.5; x <= xr[1]; x += 0.25) a.push([x, qNucleate(x, csf) / x]); return a; };
  chart($('#an-h', root), { xr, yr: [0, hmaxP * 1.3], xlab: 'ΔTe (°C)', ylab: 'h (W/m²·K)',
    series: [{ pts: hc(CSF_BOOK), color: C.book, dash: '6 5', width: 2, label: 'Rohsenow' },
      ...(csfDone ? [{ pts: hc(s.csfStudent), color: C.mine, width: 2.5, label: 'منحناك' }] : []),
      { pts: pts.map(p => [p.dTe, p.h]), color: C.h, dots: true, line: false, label: 'قراءاتك' }] });
  const lx = [Math.max(1, Math.floor(dmin * 0.7)), Math.ceil(dmax * 1.4)];
  const fitLine = [lx[0], lx[1]].map(x => [x, pl.a * x ** pl.m]);
  chart($('#an-log', root), { xlog: true, ylog: true, xr: lx, yr: [10 ** Math.floor(Math.log10(Math.min(...pts.map(p => p.q)) * 0.5)), 10 ** Math.ceil(Math.log10(qmaxP * 2))],
    xlab: 'ΔTe (°C) — log', ylab: 'q″ (W/m²) — log',
    series: [{ pts: fitLine, color: C.fit, width: 2.5, label: `الميل m = ${fmt(pl.m, 2)}` }, { pts: pts.map(p => [p.dTe, p.q]), color: C.q, dots: true, line: false, label: 'قراءاتك' }] });

  csfBox($('#csf-box', root), s, pts, fitAll, app);

  // ---- CHF
  const cb = $('#chf-box', root);
  if (s.chf) {
    const z = qMax(), e = (s.chf.q - z) / z * 100;
    cb.innerHTML = `<div class="grid3">
      <div class="card kpi"><b>${fmt(s.chf.q / 1000, 0)}</b><span>q″max التجريبي (kW/m²)</span></div>
      <div class="card kpi"><b>${fmt(z / 1000, 0)}</b><span>q″max بمعادلة Zuber (kW/m²)</span></div>
      <div class="card kpi"><b>${e >= 0 ? '+' : ''}${fmt(e, 1)}%</b><span>الفرق</span></div></div>
      <p style="margin-top:12px">${Math.abs(e) <= 20 ? 'قيمتك ضمن دقة معادلة Zuber المعروفة (±15–20%).' : 'الفرق أكبر من دقة Zuber المعتادة — حالة سطح جهازك تؤثر في الفيض الحرج.'}
      تجاوز هذا الحد في التشغيل يسبب قفزة حرارة السطح إلى نظام الغليان الغشائي.</p>`;
  } else cb.innerHTML = '<p>لم تُنجز تحدّي الفيض الحرج بعد — الخطوة العاشرة في المختبر.</p>';

  // ---- table
  const t = $('#an-table', root);
  t.innerHTML = '<thead><tr><th>#</th><th>Ts (°C)</th><th>ΔTe (°C)</th><th>V (V)</th><th>I (A)</th><th>P (W)</th><th>q″ (kW/m²)</th><th>h (W/m²·K)</th><th>Rohsenow q″ (kW/m²)</th><th>الفرق %</th></tr></thead>';
  const tb = h('tbody'); t.append(tb);
  pts.forEach(p => {
    const th = qNucleate(p.dTe, CSF_BOOK) / 1000, d = (p.q / 1000 - th) / th * 100;
    tb.insertAdjacentHTML('beforeend', `<tr><td>${p.r.n}</td><td>${p.r.Ts.toFixed(1)}</td><td>${fmt(p.dTe, 2)}</td><td>${p.r.V.toFixed(2)}</td><td>${p.r.I.toFixed(3)}</td>
      <td>${fmt(p.r.student.P, 2)}</td><td>${fmt(p.q / 1000, 2)}</td><td>${fmt(p.h, 0)}</td><td>${fmt(th, 2)}</td><td>${d >= 0 ? '+' : ''}${fmt(d, 1)}</td></tr>`);
  });
  $('#an-csv', root).onclick = () => exportCSV(s, pts);
  $('#an-print', root).onclick = () => window.print();
}

function csfBox(box, s, pts, fitAll, app) {
  const T1 = W.muL * W.hfg, T2 = Math.sqrt(W.g * (W.rhoL - W.rhoV) / W.sigma);
  if (s.csfStudent != null) {
    const dBook = (s.csfStudent - CSF_BOOK) / CSF_BOOK * 100, dFit = (s.csfStudent - fitAll) / fitAll * 100;
    box.innerHTML = `<div class="grid3">
      <div class="card kpi"><b>${sig(s.csfStudent, 4)}</b><span>Csf الذي حسبته</span></div>
      <div class="card kpi"><b>${sig(fitAll, 4)}</b><span>Csf بأفضل مطابقة لكل نقاطك</span></div>
      <div class="card kpi"><b>0.0128</b><span>Csf في الجداول (نحاس مصقول)</span></div></div>
      <p style="margin-top:12px">قيمتك تختلف عن قيمة الجداول بـ <b class="num">${dBook >= 0 ? '+' : ''}${fmt(dBook, 1)}%</b>
      وعن أفضل مطابقة لنقاطك بـ <b class="num">${fmt(dFit, 1)}%</b>.
      ${s.csfStudent > CSF_BOOK ? 'Csf أكبر من قيمة الجداول يعني <b>فيضاً أقل</b> لنفس ΔTe، أي أن سطحك أنعم أو يحوي مواقع تنوّي أقل.'
        : 'Csf أصغر من قيمة الجداول يعني <b>فيضاً أعلى</b> لنفس ΔTe، أي أن سطحك أخشن قليلاً ويحوي مواقع تنوّي أكثر.'}</p>`;
    return;
  }
  const opts = pts.map((p, i) => `<option value="${i}">القراءة ${p.r.n}: ΔTe = ${fmt(p.dTe, 2)} °C ، q″ = ${fmt(p.q / 1000, 1)} kW/m²</option>`).join('');
  box.innerHTML = `<p>اعكس معادلة Rohsenow لتحسب <b>Csf</b> من إحدى قراءاتك. اختر قراءة ثم نفّذ الخطوات الأربع بالترتيب:</p>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:10px 0 14px">
      <select class="inp" id="csf-pick" style="width:auto;max-width:100%;font-family:var(--body);direction:rtl;text-align:right">${opts}</select>
      <button class="btn icon-only" id="csf-calc" aria-label="آلة حاسبة" title="آلة حاسبة">${icon('calc')}</button></div>
    <div id="csf-steps"></div>`;
  $('#csf-calc', box).onclick = () => calculator(true);
  const steps = [
    ['T₁ = μl · hfg', 'W/m', () => T1, 0.005, `= ${W.muL} × ${W.hfg}`],
    ['T₂ = [ g(ρl − ρv) / σ ]^½', 'm⁻¹', () => T2, 0.005, `= √(${W.g} × (${W.rhoL} − ${W.rhoV}) / ${W.sigma})`],
    ['X = ( q″ / (T₁·T₂) )^⅓', '—', p => Math.cbrt(p.q / (T1 * T2)), 0.01, 'q″ بوحدة W/m² (اضرب قيمتك بالكيلو × 1000)'],
    ['Csf = cp,l · ΔTe / ( hfg · Prl · X )', '—', p => csfFromPoint(p.dTe, p.q), 0.015, `= ${W.cpL} × ΔTe / (${W.hfg} × ${W.PrL} × X)`],
  ];
  const wrap = $('#csf-steps', box);
  const build = () => {
    const p = pts[+$('#csf-pick', box).value];
    wrap.innerHTML = '';
    steps.forEach(([lab, unit, f, tol, help], i) => {
      const inp = h('input', { class: 'inp', placeholder: unit, inputmode: 'decimal', autocomplete: 'off', 'aria-label': lab });
      let tries = 0;
      const extra = h('small', { class: 'calc-help' });
      const chk = () => {
        const v = parseNum(inp.value), t = f(p); s.stats.attempts++; tries++;
        if (close(v, t, tol)) {
          inp.className = 'inp ok'; row.classList.add('ok'); audio.ok(); if (tries === 1) s.stats.correct++;
          if (i === 3) {
            s.csfStudent = v; s.csfFit = fitAll; saveSession(s); confetti(100);
            toast(`استخرجت Csf = ${sig(v, 4)} لجهازك!`, 'ok');
            app.lab.award('csf');
            if (STEPS[s.step]?.id === 'analysis') { s.step++; saveSession(s); }
            setTimeout(() => app.view === 'analysis' && renderAnalysis(document.getElementById('analysis'), app), 900);
          }
        } else {
          inp.className = 'inp bad'; audio.bad();
          if (tries >= 2 && i >= 2) extra.textContent = i === 2 ? `X = ∛( ${fmt(p.q, 0)} ÷ (${sig(T1, 4)} × ${sig(T2, 4)}) )` : `Csf = ${W.cpL} × ${fmt(p.dTe, 2)} ÷ (${W.hfg} × ${W.PrL} × X)`;
        }
        saveSession(s);
      };
      inp.onkeydown = e => { if (e.key === 'Enter') chk(); };
      const row = h('div', { class: 'calc-step' }, h('span', { class: 'n' }, String(i + 1)),
        h('div', {}, h('div', { class: 'eqs mono', style: 'font-size:15px' }, lab), h('small', { style: 'color:var(--mut);display:block', dir: help.startsWith('=') ? 'ltr' : 'rtl' }, help), extra),
        h('div', { style: 'display:flex;gap:8px' }, inp, h('button', { class: 'btn cyan', onclick: chk }, 'تحقق')));
      wrap.append(row);
    });
  };
  $('#csf-pick', box).onchange = build; build();
}

function exportCSV(s, pts) {
  const rows = [['Student', s.name], ['ID', s.id], ['Session', s.code], ['Heater D (m)', s.D], ['Tsat recorded (C)', s.tsatRecorded],
    ['Csf (student)', s.csfStudent ?? ''], ['CHF exp (W/m2)', s.chf ? s.chf.q : ''], [],
    ['No', 'Ts (C)', 'dTe (C)', 'V (V)', 'I (A)', 'P (W)', 'q (W/m2)', 'h (W/m2K)', 'q Rohsenow (W/m2)']];
  pts.forEach(p => rows.push([p.r.n, p.r.Ts, p.dTe, p.r.V, p.r.I, p.r.student.P, p.q, p.h, qNucleate(p.dTe, CSF_BOOK).toFixed(1)]));
  const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const csv = '﻿' + rows.map(r => r.map(cell).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `boiling_results_${s.code}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('تم تصدير ملف النتائج', 'ok');
}
