// =====================================================================
//  theory.js — interactive theory page (SVG + MathML)
// =====================================================================
import { $, $$, chart, fmt, svg, observeReveal } from './ui.js';
import { REGIMES } from './config.js';
import { BoilingModel, W, BUBBLE_D, BUBBLE_F, qMax, CSF_BOOK } from './physics.js';

const M = new BoilingModel(0.025, CSF_BOOK, 1);
const DESC = {
  nc: 'فرق الحرارة صغير ولا تتكوّن فقاعات بعد: السائل الملامس للسطح يسخن ويصعد بالطفو، وتنتقل الحرارة بالحمل الحر وحده.',
  nb: 'تولد الفقاعات على مواقع التنوّي في خدوش السطح ثم تنفصل وتصعد وتحرّك السائل حولها. أعلى معاملات انتقال حرارة — ونظام تشغيل الغلايات.',
  tb: 'بعد الفيض الحرج تغطي بقع البخار أجزاءً من السطح وتنكشف بالتناوب، فيقلّ q″ رغم زيادة ΔTe. نظام غير مستقر.',
  fb: 'غشاء بخار متصل يعزل السطح؛ تعبر الحرارة البخار بالتوصيل والإشعاع، وتنفصل فقاعات كبيرة من الغشاء. ظاهرة لايدنفروست.',
};
const PICK = { nc: 2.2, nb: 14, tb: 55, fb: 320 };
const mi = s => `<math display="block">${s}</math>`;

/** a small CSS animation of the regime: convection cells, bubbles, vapour patches, film */
function potHTML(k, n) {
  let s = '';
  if (k === 'nc') for (let i = 0; i < 4; i++) s += `<span class="cell" style="left:${6 + i * 25}%;animation-delay:${(i * 0.65).toFixed(2)}s"></span>`;
  if (k === 'tb') s += '<div class="vfilm" style="right:54%"></div><div class="vfilm" style="left:64%;animation-delay:.5s"></div>';
  if (k === 'fb') s += '<div class="vfilm"></div>';
  const big = k === 'tb' || k === 'fb';
  for (let i = 0; i < n; i++)
    s += `<i style="left:${4 + (i * 37) % 92}%;animation-delay:${((i * 0.29) % 1.6).toFixed(2)}s;animation-duration:${((big ? 1.9 : 1) + (i % 4) * 0.25).toFixed(2)}s;${big ? 'width:14px;height:14px' : ''}"></i>`;
  return s + '<div class="plate"></div>';
}
const range = k => ({
  nc: `ΔTe < ${fmt(M.dteONB, 0)} °C`, nb: `${fmt(M.dteONB, 0)} – ${fmt(M.dteCHF, 0)} °C`,
  tb: `${fmt(M.dteCHF, 0)} – ${fmt(M.dteLeid, 0)} °C`, fb: `ΔTe > ${fmt(M.dteLeid, 0)} °C`,
}[k]);

export function renderTheory(root) {
  if (root.dataset.ready) return;
  root.dataset.ready = 1;
  root.innerHTML = `
  <h2>النظرية: غليان المسبح</h2>
  <p class="lead">من منحنى Nukiyama إلى معادلة Rohsenow — كل ما تحتاجه لفهم التجربة. اضغط على أي نظام لتراه على المنحنى.</p>

  <div class="regime-cards reveal" id="rcards"></div>

  <h3>منحنى الغليان التفاعلي</h3>
  <div class="grid2 reveal" style="grid-template-columns:1.55fr 1fr">
    <div class="card">
      <svg class="chart" id="th-curve" aria-label="منحنى الغليان: الفيض الحراري مقابل فرق الحرارة"></svg>
      <div class="th-ctl">
        <input type="range" id="th-slider" min="0" max="1000" value="380" aria-label="فرق الحرارة ΔTe">
        <div class="th-read"><span id="th-dte">—</span><span id="th-q">—</span><span id="th-h">—</span><span class="th-reg" id="th-r">—</span></div>
      </div>
    </div>
    <div class="card">
      <h4 id="th-name">—</h4>
      <div class="mini-pot" id="th-pot" style="height:132px"></div>
      <p id="th-desc" style="margin-top:12px;font-size:14px"></p>
    </div>
  </div>

  <h3>المعادلات الحاكمة</h3>
  <div class="grid2 reveal">
    <div class="card"><h4>1) علاقة Rohsenow — الغليان النووي</h4>
      <div class="eq">${mi(`<msubsup><mi>q</mi><mi>s</mi><mo>″</mo></msubsup><mo>=</mo><msub><mi>μ</mi><mi>l</mi></msub><msub><mi>h</mi><mi>fg</mi></msub>
        <msup><mrow><mo>[</mo><mfrac><mrow><mi>g</mi><mo>(</mo><msub><mi>ρ</mi><mi>l</mi></msub><mo>−</mo><msub><mi>ρ</mi><mi>v</mi></msub><mo>)</mo></mrow><mi>σ</mi></mfrac><mo>]</mo></mrow><mrow><mn>1</mn><mo>/</mo><mn>2</mn></mrow></msup>
        <msup><mrow><mo>(</mo><mfrac><mrow><msub><mi>c</mi><mrow><mi>p</mi><mo>,</mo><mi>l</mi></mrow></msub><mi>Δ</mi><msub><mi>T</mi><mi>e</mi></msub></mrow><mrow><msub><mi>C</mi><mrow><mi>s</mi><mo>,</mo><mi>f</mi></mrow></msub><msub><mi>h</mi><mi>fg</mi></msub><msubsup><mi>Pr</mi><mi>l</mi><mi>n</mi></msubsup></mrow></mfrac><mo>)</mo></mrow><mn>3</mn></msup>`)}</div>
      <p>تُظهر أن <b>q″ ∝ ΔTe³</b>: زيادة صغيرة في فرق الحرارة ترفع الفيض كثيراً.</p></div>
    <div class="card"><h4>2) معامل انتقال الحرارة وفرق الحرارة</h4>
      <div class="eq">${mi(`<mi>h</mi><mo>=</mo><mfrac><msubsup><mi>q</mi><mi>s</mi><mo>″</mo></msubsup><mrow><mi>Δ</mi><msub><mi>T</mi><mi>e</mi></msub></mrow></mfrac><mspace width="2em"/><mi>Δ</mi><msub><mi>T</mi><mi>e</mi></msub><mo>=</mo><msub><mi>T</mi><mi>s</mi></msub><mo>−</mo><msub><mi>T</mi><mi>sat</mi></msub>`)}</div>
      <div class="eq">${mi(`<msubsup><mi>q</mi><mi>s</mi><mo>″</mo></msubsup><mo>=</mo><mfrac><mi>P</mi><mi>A</mi></mfrac><mo>=</mo><mfrac><mrow><mi>V</mi><mo>·</mo><mi>I</mi></mrow><mrow><mi>π</mi><msup><mi>D</mi><mn>2</mn></msup><mo>/</mo><mn>4</mn></mrow></mfrac>`)}</div>
      <p>لذلك <b>h ∝ ΔTe²</b>. وفي المختبر نقيس القدرة كهربائياً ونقسمها على مساحة السطح.</p></div>
    <div class="card"><h4>3) الفيض الحراري الحرج — Zuber</h4>
      <div class="eq">${mi(`<msubsup><mi>q</mi><mi>max</mi><mo>″</mo></msubsup><mo>=</mo><mi>C</mi><msub><mi>h</mi><mi>fg</mi></msub><msub><mi>ρ</mi><mi>v</mi></msub>
        <msup><mrow><mo>[</mo><mfrac><mrow><mi>σ</mi><mi>g</mi><mo>(</mo><msub><mi>ρ</mi><mi>l</mi></msub><mo>−</mo><msub><mi>ρ</mi><mi>v</mi></msub><mo>)</mo></mrow><msubsup><mi>ρ</mi><mi>v</mi><mn>2</mn></msubsup></mfrac><mo>]</mo></mrow><mrow><mn>1</mn><mo>/</mo><mn>4</mn></mrow></msup><mspace width="1em"/><mi>C</mi><mo>=</mo><mn>0.149</mn>`)}</div>
      <p>للماء عند 1 atm: <b class="num">q″max ≈ ${fmt(qMax() / 1e6, 2)} MW/m²</b>. تجاوزه في السخانات الكهربائية يسبب احتراق السطح.</p></div>
    <div class="card"><h4>4) ديناميكا الفقاعة — Fritz و Zuber</h4>
      <div class="eq">${mi(`<msub><mi>D</mi><mi>b</mi></msub><mo>=</mo><mn>0.0208</mn><mi>θ</mi><msqrt><mfrac><mi>σ</mi><mrow><mi>g</mi><mo>(</mo><msub><mi>ρ</mi><mi>l</mi></msub><mo>−</mo><msub><mi>ρ</mi><mi>v</mi></msub><mo>)</mo></mrow></mfrac></msqrt>`)}</div>
      <div class="eq">${mi(`<mi>f</mi><msub><mi>D</mi><mi>b</mi></msub><mo>=</mo><mn>0.59</mn><msup><mrow><mo>[</mo><mfrac><mrow><mi>σ</mi><mi>g</mi><mo>(</mo><msub><mi>ρ</mi><mi>l</mi></msub><mo>−</mo><msub><mi>ρ</mi><mi>v</mi></msub><mo>)</mo></mrow><msubsup><mi>ρ</mi><mi>l</mi><mn>2</mn></msubsup></mfrac><mo>]</mo></mrow><mrow><mn>1</mn><mo>/</mo><mn>4</mn></mrow></msup>`)}</div>
      <p>قطر الانفصال <b class="num">${fmt(BUBBLE_D * 1000, 2)} mm</b> والتردد <b class="num">${fmt(BUBBLE_F, 0)} Hz</b> — وهي القيم التي تحرّك فقاعات المختبر ثلاثي الأبعاد.</p></div>
  </div>

  <h3>خصائص الماء المشبع عند 100 °C</h3>
  <div class="card reveal"><div class="sym">
    <div><b>ρl</b> = ${W.rhoL} kg/m³</div><div><b>ρv</b> = ${W.rhoV} kg/m³</div><div><b>hfg</b> = 2257 kJ/kg</div>
    <div><b>σ</b> = 58.9 × 10⁻³ N/m</div><div><b>μl</b> = 279 × 10⁻⁶ N·s/m²</div><div><b>cp,l</b> = 4217 J/kg·K</div>
    <div><b>Prl</b> = 1.76</div><div><b>Csf</b> (ماء–نحاس مصقول) = 0.0128</div><div><b>n</b> = 1 (للماء)</div>
  </div></div>

  <h3>لماذا يهمّ هذا مهندس النفط؟</h3>
  <div class="grid3 reveal">
    ${[['🔥', 'مُعيد الغليان (Reboiler)', 'في أبراج التقطير بالمصافي يُغلى السائل في قاع البرج؛ تصميمه يعتمد على الغليان النووي وتجنّب الفيض الحرج.'],
      ['♨️', 'الحقن بالبخار (Steam Flooding)', 'توليد البخار لاستخلاص النفط الثقيل (EOR) يتطلب غلايات تعمل بأمان دون الفيض الحرج.'],
      ['🛢️', 'مبادلات التسخين المسبق', 'تسخين الخام قبل الفرن وأفران المصافي: الغليان داخل الأنابيب وخطر الجفاف وترسّب الكوك.'],
      ['❄️', 'مبخّرات الغاز المسال LNG', 'إعادة تبخير الغاز المسال تعتمد على الغليان؛ وتجنّب الغليان الغشائي يرفع الكفاءة.'],
      ['⚙️', 'أنابيب الغلايات', 'تجاوز q″max في أنابيب الغلاية يرفع حرارة المعدن فجأة ويسبب انفجار الأنبوب (Burnout).'],
      ['🧪', 'سوائل الحفر الساخنة', 'في الآبار الحرارية العميقة قد يغلي سائل الحفر؛ فهم الغليان يساعد في التحكم بالضغط والحرارة.']]
      .map(([i, t, d]) => `<div class="card app-card"><span class="ai" aria-hidden="true">${i}</span><div><h4>${t}</h4><p>${d}</p></div></div>`).join('')}
  </div>

  <div class="card reveal" style="margin-top:30px;display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap">
    <div><h4 style="margin:0">جاهز للتجربة؟</h4><p>في المختبر ستقيس هذه العلاقات بنفسك وتستخرج Csf لسطحك.</p></div>
    <button class="btn primary big" data-go="lab">ادخل المختبر</button>
  </div>`;

  // regime cards
  const rc = $('#rcards', root);
  for (const k of ['nc', 'nb', 'tb', 'fb']) {
    const R = REGIMES[k];
    rc.insertAdjacentHTML('beforeend', `<button class="rc" style="--c:${R.color}" data-k="${k}">
      <div class="mini-pot" style="--hp:${R.color}">${potHTML(k, { nc: 0, nb: 7, tb: 4, fb: 3 }[k])}</div>
      <h4>${R.name}</h4><span class="rng">${range(k)}</span><p>${DESC[k]}</p></button>`);
  }
  observeReveal(root);

  // the interactive curve: drawn once, the marker moves
  const svgEl = $('#th-curve', root), sl = $('#th-slider', root);
  const pts = []; for (let i = 0; i <= 300; i++) { const v = 10 ** (i / 100); pts.push([v, M.q(v)]); }
  const { X, Y } = chart(svgEl, { xlog: true, ylog: true, xr: [1, 1000], yr: [1e3, 1e7], xlab: 'ΔTe = Ts − Tsat (°C)', ylab: 'q″ (W/m²)', legend: false,
    bands: [{ from: 1, to: M.dteONB, color: REGIMES.nc.color, label: REGIMES.nc.short }, { from: M.dteONB, to: M.dteCHF, color: REGIMES.nb.color, label: REGIMES.nb.short },
            { from: M.dteCHF, to: M.dteLeid, color: REGIMES.tb.color, label: REGIMES.tb.short }, { from: M.dteLeid, to: 1000, color: REGIMES.fb.color, label: REGIMES.fb.short }],
    series: [{ pts, color: '#e8eef6', width: 3 }],
    marks: [{ x: M.dteCHF, y: M.qmax, color: '#ff6b6b', label: 'q″max', r: 5 }, { x: M.dteLeid, y: M.qmin, color: REGIMES.nc.color, label: 'Leidenfrost', r: 5, dy: 22 }] });
  const guide = svg('line', { stroke: '#ffd24a', 'stroke-dasharray': '4 4', 'stroke-opacity': .6 }, svgEl);
  const mk = svg('g', {}, svgEl);
  svg('circle', { r: 13, fill: 'none', stroke: '#ffd24a', 'stroke-width': 2, opacity: .45 }, mk);
  svg('circle', { r: 7.5, fill: '#ffd24a', stroke: '#fff', 'stroke-width': 2 }, mk);
  const yBottom = Y(1e3);
  let lastR = null;
  const draw = dte => {
    const q = M.q(dte), r = M.regime(dte), R = REGIMES[r];
    const x = X(dte), y = Y(Math.min(Math.max(q, 1e3), 1e7));
    mk.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    guide.setAttribute('x1', x); guide.setAttribute('x2', x); guide.setAttribute('y1', y); guide.setAttribute('y2', yBottom);
    $('#th-dte', root).textContent = `ΔTe = ${fmt(dte, 1)} °C`; $('#th-q', root).textContent = `q″ = ${fmt(q / 1000, 1)} kW/m²`;
    $('#th-h', root).textContent = `h = ${fmt(q / dte, 0)} W/m²·K`;
    const reg = $('#th-r', root); reg.textContent = R.name; reg.style.setProperty('--c', R.color);
    $$('.rc', root).forEach(c => c.classList.toggle('on', c.dataset.k === r));
    const pot = $('#th-pot', root);
    const n = r === 'nb' ? Math.round(3 + 22 * Math.min(q / M.qmax, 1)) : { nc: 0, tb: 6, fb: 4 }[r];
    const key = r + n;
    if (key !== lastR) { lastR = key; pot.style.setProperty('--hp', R.color); pot.innerHTML = potHTML(r, n); $('#th-name', root).textContent = R.name; $('#th-name', root).style.color = R.color; $('#th-desc', root).textContent = DESC[r]; }
  };
  sl.oninput = () => draw(10 ** (sl.value / 1000 * 3));
  $$('.rc', root).forEach(c => c.onclick = () => { const t = PICK[c.dataset.k]; sl.value = Math.log10(t) / 3 * 1000; draw(t); $('#th-curve', root).scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  draw(10 ** (sl.value / 1000 * 3));
}
