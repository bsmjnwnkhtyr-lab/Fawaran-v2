// =====================================================================
//  lab.js — the guided experiment: every action is done by the student
// =====================================================================
import { $, $$, h, toast, badgeToast, modal, fmt, parseNum, close, confetti, svg, iconEl, calculator, reducedMotion } from './ui.js';
import { audio } from './audio.js';
import { PROJECT, REGIMES, BADGES, createSession, loadSession, saveSession, clearSession, modelFor } from './config.js';
import { W, qMax, mulberry32, hashString, BUBBLE_D, BUBBLE_F } from './physics.js';
import { Mascot } from './mascot.js';

const MIN_READINGS = 10, MIN_SPAN = 8;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
// keeps "2.3 mm" or "330 °C" in reading order inside Arabic plain text (LRI … PDI)
const ltr = s => '⁦' + s + '⁩';

export const STEPS = [
  { id: 'brief',    title: 'تعليمات التجربة',          view: 'overview' },
  { id: 'area',     title: 'مساحة سطح التسخين',        view: 'heater' },
  { id: 'safety',   title: 'أدوات السلامة',             view: 'safety' },
  { id: 'fill',     title: 'ملء الكأس بالماء',          view: 'jug' },
  { id: 'probes',   title: 'تركيب المزدوجات الحرارية',  view: 'probes' },
  { id: 'power',    title: 'تشغيل وحدة التحكم',         view: 'console' },
  { id: 'stove',    title: 'التسخين حتى الغليان',       view: 'stove' },
  { id: 'tsat',     title: 'تسجيل درجة التشبع',         view: 'console' },
  { id: 'measure',  title: 'القياسات وحساباتها',        view: 'beaker' },
  { id: 'chf',      title: 'تحدّي الفيض الحرج',          view: 'beaker' },
  { id: 'shutdown', title: 'الإيقاف الآمن',              view: 'overview' },
  { id: 'analysis', title: 'تحليل النتائج و Csf',        view: 'overview' },
  { id: 'quiz',     title: 'اختبار الفهم',               view: 'overview' },
];
const IDX = Object.fromEntries(STEPS.map((s, i) => [s.id, i]));
const NAMES = { goggles: 'النظارة الواقية', gloves: 'القفازات الحرارية', jug: 'إبريق الماء', probeWater: 'مزدوجة الماء Tw',
  probeSurface: 'مزدوجة السطح Ts', power: 'مفتاح التشغيل', stoveKnob: 'مفتاح الموقد', setKnob: 'مقبض الضبط', copper: 'سطح النحاس' };
const HOVER = { console: 'وحدة التحكم BCU-1', notebook: 'دفتر البيانات — اضغط لفتحه', copper: 'سخان الاختبار النحاسي',
  setKnob: 'مقبض الضبط — اسحبه لتدويره', stoveKnob: 'مفتاح الموقد — اضغط أو اسحب', jug: 'إبريق الماء — اضغط مطوّلاً للسكب' };

// what «فُقاعة» says when a step opens
const SAY = {
  brief: ['أهلاً! أنا «فُقاعة». سأرافقك في التجربة — وكل قياس هنا من صنع يدك.', 'happy'],
  area: ['تذكير صغير: حوّل القطر إلى متر قبل أن تربّعه!', 'think'],
  safety: ['ماء يغلي ونحاس ساخن… النظارة والقفازات أولاً.', 'idle'],
  fill: ['اسكب على دفعات قصيرة كلما اقتربت من الشريط الأخضر.', 'idle'],
  probes: ['الزرقاء للماء، والبرتقالية تلامس سطح النحاس.', 'idle'],
  power: ['الذراع الأحمر في وحدة التحكم.', 'idle'],
  stove: ['راقب القاع: فقاعات صغيرة تولد ثم تنهار قبل الغليان الكامل!', 'think'],
  tsat: ['اقرأ Tw من الشاشة بدقة — هذه درجة التشبع في مختبرك.', 'idle'],
  measure: ['ابدأ بفرق صغير ثم زِد تدريجياً… وجرّب العدسة لترى ولادة الفقاعات.', 'happy'],
  chf: ['هنا الإثارة! زِد القدرة بحذر وراقب Ts…', 'hot'],
  shutdown: ['أحسنت! الآن أطفئ الأجهزة بالترتيب الآمن.', 'happy'],
  analysis: ['حان وقت التحليل — أرني منحنياتك!', 'happy'],
  quiz: ['أسئلة قصيرة… أنا واثق أنك ستنجح.', 'happy'],
};
const PRAISE = ['ممتاز! حساب دقيق.', 'رائع، استمر هكذا!', 'صحيح تماماً.', 'أنت تتقن هذا!'];
const OOPS = ['قريب… راجع الوحدات.', 'لا بأس، جرّب مرة أخرى.', 'تحقق من التعويض خطوة خطوة.'];
const REGIME_NOTE = {
  nc: ['لا فقاعات بعد: الحرارة تنتقل بالحمل الطبيعي فقط.', 'think'],
  nb: ['هذه أولى مواقع التنوّي! كل نقطة تطلق فقاعات منفصلة.', 'happy'],
  nbHigh: ['الفقاعات تندمج الآن في أعمدة وكتل بخار — اقتربنا من الحد الأقصى.', 'hot'],
  tb: ['غليان انتقالي: بقع بخار تغطي السطح وتنكشف بالتناوب.', 'hot'],
  fb: ['غليان غشائي! غشاء بخار متصل يعزل السطح.', 'shock'],
};
const FACTS = [
  `قطر انفصال فقاعة البخار في الماء ≈ ${ltr((BUBBLE_D * 1000).toFixed(1) + ' mm')} — معادلة Fritz.`,
  `كل موقع تنوّي يُطلق نحو ${BUBBLE_F.toFixed(0)} فقاعة في الثانية.`,
  `الفيض الحرج للماء عند ${ltr('1 atm')} ≈ ${ltr((qMax() / 1e6).toFixed(2) + ' MW/m²')}؛ بعده يعزل البخارُ السطح.`,
  'ظاهرة لايدنفروست: قطرة ماء على مقلاة حارة جداً تطفو على وسادة من البخار.',
  `في الغليان النووي قد يتجاوز h عشرة آلاف ${ltr('W/m²·K')} — أضعاف الحمل الطبيعي.`,
  'مُعيد الغليان في أبراج التقطير يُصمَّم ليعمل بعيداً عن q″max بهامش أمان.',
  'العدسة تُبطئ الزمن خمس مرات لترى نمو الفقاعة وانفصالها.',
  'الكاميرا الحرارية تُظهر عمود الماء الساخن الصاعد فوق السخان.',
];

export class Lab {
  constructor(scene, app) {
    this.scene = scene; this.app = app;
    this.s = loadSession();
    this.model = this.s ? modelFor(this.s) : null;
    this.st = this._freshState();
    this.beacons = []; this.said = {}; this.factI = 0;
    this.mascot = new Mascot($('#mascot'));
    this.mascot.onTap = () => { this.mascot.say(FACTS[this.factI++ % FACTS.length], 'think'); audio.click(); };
    this._buildSteps(); this._bindPanels(); this._buildGauges(); this._bindFabs(); this._bindDials();
    scene.onPick(name => this.onPick(name));
    scene.onBurst = (r) => { if (r > 0.33 && this.app.view === 'lab' && Math.random() < 0.5) audio.plop(); };
    scene.onUserCamera = () => $('#fab-recenter').classList.add('show');
    // desktop: name the object under the mouse
    const tip = h('div', { class: 'hover-tip', 'aria-hidden': 'true' }); document.body.append(tip);
    $('#world').addEventListener('pointermove', e => { tip.style.transform = `translate(${e.clientX + 16}px, ${e.clientY + 18}px)`; });
    scene.onHover = name => {
      const t = this.app.view === 'lab' && name && (HOVER[name] || NAMES[name]);
      if (t) tip.textContent = t; tip.classList.toggle('show', !!t);
    };
    this.last = performance.now();
    setInterval(() => this._tick(), 50);
    this._beaconLoop();
    matchMedia('(max-width: 720px), (max-height: 520px)').addEventListener('change', () => this._relayout());
    matchMedia('(max-width: 1099px)').addEventListener('change', () => this._relayout());
    this._relayout();
  }
  _freshState() {
    const Ta = this.s ? this.s.Tamb : 22;
    return { level: 0, gear: { goggles: false, gloves: false }, probes: { probeWater: false, probeSurface: false },
      power: false, stove: 0, Tw: Ta, Ts: Ta, mode: 'off', set: 100, Pset: 0, onFilm: false, steadyT: 0, steady: false,
      tripped: false, tripT: 0, pouring: false, pourT: 0, jugOut: false, heaterOn: false, runaway: null, jugLeft: 1,
      ff: false, lens: false, busy: false, P: 0 };
  }

  // ----------------------------------------------------------- session
  get step() { return this.s ? this.s.step : 0; }
  get stepId() { return STEPS[this.step]?.id; }
  enter() {
    this.scene.setMode('lab');
    this._relayout(); this._restoreWorld();
    if (!this.s) { this.scene.flyTo('overview'); this._sessionModal(); } else this._render(true);
    audio.unlock();
  }
  leave() {
    this._clearBeacons(); this.scene.highlight([]); this._pourStop();
    if (this.st.lens) this.toggleLens(false, false);
    this._setAlarm(0); audio.setBoil(0); this.mascot.hide();
  }
  _sessionModal() {
    const saved = loadSession();
    modal(`
      <div class="modal-hero"><span class="mh-bubble" aria-hidden="true"></span>
        <div><h2>جلسة تجربة جديدة</h2>
        <p>ستُجري تجربة <b>غليان المسبح</b> بنفسك خطوة بخطوة. كل طالب يحصل على <b>جهاز مختلف</b> — قطر السخان وحالة سطحه وظروف الغرفة —
        حسب اسمه ورقمه، لذلك ستكون نتائجك وحساباتك خاصة بك.</p></div></div>
      <div class="row">
        <div class="field grow"><label for="ss-name">اسم الطالب</label><input id="ss-name" autocomplete="name" placeholder="اكتب اسمك" value="${saved ? escapeHtml(saved.name) : ''}"></div>
        <div class="field"><label for="ss-id">الرقم الجامعي / القيد</label><input id="ss-id" inputmode="numeric" placeholder="مثال: 2201234" value="${saved ? escapeHtml(saved.id) : ''}"></div>
      </div>
      <div class="row">
        <button class="btn primary big" id="ss-go">ابدأ التجربة</button>
        ${saved ? '<button class="btn ghost" id="ss-cont">متابعة جلستي السابقة</button>' : ''}
        <button class="btn ghost" id="ss-back">العودة للرئيسية</button>
      </div>`, {
      dismiss: false,
      onMount: (c, closeM) => {
        const go = () => {
          const name = $('#ss-name', c).value.trim(), id = $('#ss-id', c).value.trim();
          if (name.length < 3) { $('#ss-name', c).classList.add('bad'); $('#ss-name', c).focus(); return; }
          clearSession();
          this.s = createSession(name, id || '0'); this.model = modelFor(this.s);
          this.st = this._freshState(); this.said = {}; this._restoreWorld(); saveSession(this.s);
          closeM(); audio.ok(); this._render(true); this.app.refresh(); this._miniCurve();
          toast(`أهلاً ${name.split(' ')[0]} — رمز جلستك ${this.s.code}`, 'ok');
        };
        $('#ss-go', c).onclick = go;
        $$('input', c).forEach(i => i.onkeydown = e => { if (e.key === 'Enter') go(); });
        const cb = $('#ss-cont', c); if (cb) cb.onclick = () => { closeM(); this._render(true); };
        $('#ss-back', c).onclick = () => { closeM(); this.app.go('home'); };
      },
    });
  }
  save() { if (this.s) saveSession(this.s); }
  award(id) {
    if (!this.s || !BADGES[id] || this.s.badges[id]) return;
    this.s.badges[id] = Date.now(); this.save();
    badgeToast(BADGES[id]); audio.chime();
    this.mascot.say(`وسام جديد: «${BADGES[id].name}»!`, 'happy', 3800);
    this._renderSpec();
  }

  // -------------------------------------------------------- world sync
  _restoreWorld() {
    const sc = this.scene, s = this.s, st = this.st, k = this.step;
    if (s) {
      if (k > IDX.safety) st.gear = { goggles: true, gloves: true };
      if (k > IDX.fill) { st.level = s.waterTarget; st.jugLeft = 0.35; }
      if (k > IDX.probes) st.probes = { probeWater: true, probeSurface: true };
      if (k > IDX.power && k <= IDX.shutdown) st.power = true;
      if (k > IDX.stove && k <= IDX.chf) { st.stove = Math.max(st.stove, 0.35); st.Tw = Math.max(st.Tw, 100); st.Ts = Math.max(st.Ts, 100); }
      if (k >= IDX.measure && k <= IDX.chf) st.mode = k === IDX.chf ? 'power' : 'temp';
      if (k > IDX.chf) { st.mode = 'off'; }
    }
    sc.setHeaterDiameter(s ? s.D : 0.025);
    sc.setWaterLevel(st.level); sc.setJugLevel(st.jugLeft);
    sc.resetGear('goggles', st.gear.goggles); sc.resetGear('gloves', st.gear.gloves);
    for (const key of ['probeWater', 'probeSurface']) sc.placeProbe(key, st.probes[key]);
    sc.jug.position.copy(sc.jugRest); sc.jug.rotation.z = 0; sc.setPouring(false); st.jugOut = false;
    sc.powerOn = false; sc.setPower(st.power); sc.setStove(st.stove);
    sc.showFillBand(k === IDX.fill && s ? s.waterTarget : 0, 0.3);
    sc.setAlarm(false); this._alarmLevel = -1; this._setAlarm(0);
    $('#goggle-overlay').classList.toggle('on', st.gear.goggles);
  }

  // ------------------------------------------------------ layout & panels
  _relayout() {
    const phone = matchMedia('(max-width: 720px), (max-height: 520px)').matches;
    const tablet = !phone && matchMedia('(max-width: 1099px)').matches;
    this.lay = phone ? 'phone' : tablet ? 'tablet' : 'desktop';
    document.body.dataset.lay = this.lay;
    (phone ? $('#pane-sheet') : $('#tab-sheet')).prepend($('#sheet-wrap'));
    (phone ? $('#pane-spec') : $('#tab-spec')).append($('#spec'));
    (this.lay === 'desktop' ? $('#rail-steps') : $('#pane-steps')).append($('#steps'));
    if (this.lay === 'desktop' && this.pane !== 'step') this._pane('step');
    this.app.layout && this.app.layout();
  }
  _bindPanels() {
    $$('#hud .tabs button').forEach(b => b.onclick = () => this._hudTab(b.dataset.tab));
    $$('#dock .dock-tabs button').forEach(b => b.onclick = () => { this._pane(b.dataset.pane); audio.click(); });
    $('#dock-min').onclick = () => { $('#dock').classList.toggle('min'); this.app.layout(); audio.click(); };
    $('#dock-head').addEventListener('dblclick', () => { $('#dock').classList.toggle('min'); this.app.layout(); });
  }
  _hudTab(t) {
    $$('#hud .tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === t));
    $$('#hud .tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + t));
  }
  _pane(name) {
    this.pane = name;
    $$('#dock .dock-tabs button').forEach(b => b.classList.toggle('on', b.dataset.pane === name));
    $$('#dock .dock-pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + name));
    $('#dock').classList.remove('min');
    this.app.layout && this.app.layout();
  }
  _showSheet() { if (this.lay === 'phone') this._pane('sheet'); else this._hudTab('sheet'); }
  _bindFabs() {
    $('#fab-lens').onclick = () => this.toggleLens();
    $('#fab-thermal').onclick = () => this.app.toggleThermal();
    $('#fab-recenter').onclick = () => { this.scene.recenter(); $('#fab-recenter').classList.remove('show'); audio.whoosh(); };
    $('#fab-calc').onclick = () => { calculator(); audio.click(); };
    $('#fab-focus').onclick = () => { const on = document.body.classList.toggle('focus-mode'); $('#fab-focus').classList.toggle('on', on); this.app.layout(); audio.click(); };
    document.addEventListener('keydown', e => {
      if (this.app.view !== 'lab' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, select, .calc, .modal')) return;
      const k = e.key.toLowerCase();
      if (k === 'l') this.toggleLens(); else if (k === 't') this.app.toggleThermal();
      else if (k === 'r') $('#fab-recenter').click(); else if (k === 'f') $('#fab-focus').click();
    });
  }
  toggleLens(force, fly = true) {
    const on = force ?? !this.st.lens;
    if (on && this.st.level < 2) { toast('املأ الكأس بالماء أولاً لترى الفقاعات بالعدسة', 'info'); return; }
    this.st.lens = on; this.scene.setLens(on, fly);
    $('#fab-lens').classList.toggle('on', on); document.body.classList.toggle('lens-on', on);
    if (on) { audio.whoosh(); toast('عدسة مكبّرة — الزمن أبطأ خمس مرات', 'info'); this._lensT = performance.now(); }
  }

  // ------------------------------------------------------ step list UI
  _buildSteps() {
    const ol = $('#steps'); ol.innerHTML = '';
    STEPS.forEach((st, i) => ol.append(h('li', { 'data-i': i }, h('span', { class: 'dot' }, String(i + 1)), h('span', { class: 'st-t' }, st.title))));
    const seg = $('#seg'); seg.innerHTML = '';
    STEPS.forEach(() => seg.append(h('i')));
  }
  _updateStepList() {
    const k = this.step, n = STEPS.length;
    $$('#steps li').forEach((li, i) => { li.classList.toggle('done', i < k); li.classList.toggle('cur', i === k); });
    $$('#seg i').forEach((x, i) => { x.className = i < k ? 'done' : i === k ? 'cur' : ''; });
    $('#proc-progress-text').textContent = `${Math.min(k, n)} / ${n}`;
    $('#proc-ring').style.strokeDashoffset = 97.4 * (1 - Math.min(k, n) / n);
    $('#dock-num').textContent = Math.min(k + 1, n);
    $('#dock-of').textContent = `من ${n}`;
    const cur = $('#steps li.cur'); cur && cur.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  next() {
    this.s.step++; this.save(); audio.ok();
    if (this.s.step === IDX.measure) this.st.mode = 'temp';
    this._render(true);
    const card = $('#dock'); card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
    this.app.refresh();
  }
  _card(title, html, actions = [], hint = '') {
    $('#sc-title').textContent = title;
    $('#sc-text').innerHTML = html;
    const a = $('#sc-actions'); a.innerHTML = ''; actions.forEach(x => { if (x != null && x !== false) a.append(x); });
    this.hint(hint);
  }
  hint(msg, kind = '') { const e = $('#sc-hint'); e.textContent = msg || ''; e.className = 'sc-hint ' + kind; }
  _inp(ph, extra = {}) { return h('input', { class: 'inp', placeholder: ph, inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false', ...extra }); }
  _field(label, inp, unit) { return h('label', { class: 'ctl field-ctl' }, h('span', { class: 'lbl' }, label), inp, unit ? h('span', { class: 'unit num' }, unit) : null); }
  _calcBtn() { return h('button', { class: 'btn icon-only', title: 'آلة حاسبة', 'aria-label': 'آلة حاسبة', onclick: () => calculator(true) }, iconEl('calc')); }

  // ------------------------------------------------------------ beacons
  _focus(items) {
    this.scene.highlight(items.map(i => i[0]));
    this._clearBeacons();
    for (const [name, text] of items) {
      const el = h('button', { class: 'beacon', 'aria-label': text || NAMES[name], onclick: () => this.onPick(name) },
        h('i', { class: 'b-ring' }), h('i', { class: 'b-dot' }), text ? h('span', { class: 'b-lbl' }, text) : null, h('i', { class: 'b-arrow' }));
      $('#labels').append(el); this.beacons.push({ name, el });
    }
  }
  _clearBeacons() { this.beacons.forEach(b => b.el.remove()); this.beacons = []; }
  _beaconLoop() {
    const loop = () => {
      requestAnimationFrame(loop);
      if (!this.beacons.length) return;
      const show = this.app.view === 'lab' && !this.st.lens;
      const f = this.app.free || { x: 0, y: 0, w: innerWidth, h: innerHeight };
      for (const b of this.beacons) {
        const p = show && this.scene.anchor(b.name);
        if (!p) { b.el.style.opacity = 0; b.el.style.pointerEvents = 'none'; continue; }
        const s = this.scene.project(p);
        let x = s.x, y = s.y; if (s.behind) { x = innerWidth - x; y = innerHeight - y; }
        const m = 30, cx = clamp(x, f.x + m, f.x + f.w - m), cy = clamp(y, f.y + m + 20, f.y + f.h - m);
        const edge = s.behind || cx !== x || cy !== y;
        b.el.classList.toggle('edge', edge);
        b.el.style.transform = `translate(${cx}px, ${cy}px)`;
        if (edge) b.el.style.setProperty('--a', Math.atan2(y - cy, x - cx) + 'rad');
        b.el.style.opacity = 1; b.el.style.pointerEvents = '';
      }
    };
    loop();
  }

  // ------------------------------------------------------- step render
  _view() {
    const id = this.stepId, st = this.st;
    if (id === 'fill') return st.jugOut ? 'pour' : 'jug';
    if (id === 'stove') return st.stove > 0 ? 'beaker' : 'stove';
    return STEPS[this.step]?.view || 'overview';
  }
  _render(fresh) {
    this._updateStepList();
    this._renderSpec(); this._renderSheet();
    if (!this.s) return;
    if (this.lay !== 'desktop' && fresh) this._pane('step');
    const step = STEPS[this.step];
    if (fresh) {
      if (this.st.lens) this.toggleLens(false, false);
      this.scene.flyTo(this._view());
      $('#fab-recenter').classList.remove('show');
    }
    if (!step) { this._finished(); return; }
    this['_step_' + step.id].call(this);
    if (fresh && !this.said[step.id] && SAY[step.id]) { this.said[step.id] = 1; setTimeout(() => this.mascot.say(...SAY[step.id]), 650); }
    this.app.layout && this.app.layout();
  }

  _step_brief() {
    this._focus([]);
    this._card('تعليمات التجربة', `الهدف: دراسة أثر فرق الحرارة <b>ΔTe = Ts − Tsat</b> على الفيض الحراري <b>q″</b> ومعامل انتقال الحرارة <b>h</b>
      في غليان المسبح للماء عند 1 atm. ستجهّز الجهاز بنفسك، ثم تضبط حرارة سطح النحاس على قيم تختارها، وتقرأ الجهد والتيار،
      وتحسب <b>P = V·I</b> و <b>q″ = P/A</b> و <b>h = q″/ΔTe</b> بيدك — والمنصة تتحقق من كل حساب.`,
      [h('button', { class: 'btn primary', onclick: () => this.next() }, 'فهمت، لنبدأ')],
      `جهازك: سخان نحاسي قطره ${ltr((this.s.D * 100).toFixed(1) + ' cm')} — تفاصيله في «جهازي».`);
  }

  _step_area() {
    const D = this.s.D, A = Math.PI * D * D / 4;
    this._focus([['copper', `D = ${(D * 100).toFixed(1)} cm`]]);
    const inp = this._inp('A (m²)'); let tries = 0;
    const help = h('div', { class: 'calc-help' });
    const chk = () => {
      const v = parseNum(inp.value); this.s.stats.attempts++; tries++;
      if (close(v, A, 0.01)) {
        inp.className = 'inp ok'; this.s.stats.correct++; this.s.A_student = v; toast('مساحة صحيحة'); this.mascot.say(PRAISE[0], 'happy'); this.next();
      } else {
        inp.className = 'inp bad'; audio.bad(); this.save();
        if (close(v, A * 1e4, 0.01)) this.hint('القيمة صحيحة لكن بوحدة cm². حوّلها إلى m² بالقسمة على 10⁴.', 'bad');
        else this.hint('راجع: A = π D² / 4 ، وحوّل D إلى متر أولاً.', 'bad');
        if (tries >= 2) help.innerHTML = `التعويض: <span class="num">A = π × (${D})² / 4</span>`;
        this.mascot.say(OOPS[tries % OOPS.length], 'oops');
      }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') chk(); };
    this._card('احسب مساحة سطح التسخين', `سطح التسخين قرص نحاسي قطره <b class="num">D = ${(D * 100).toFixed(1)} cm</b>.
      احسب مساحته بالمتر المربع لأنك ستقسم القدرة عليها لاحقاً: <b>A = π D² / 4</b>`,
      [this._field('A =', inp, 'm²'), h('button', { class: 'btn cyan', onclick: chk }, 'تحقق'), this._calcBtn(), help],
      'اكتب الناتج بصيغة عادية أو علمية، مثل 0.000491 أو 4.91e-4');
  }

  _step_safety() {
    const need = ['goggles', 'gloves'].filter(k => !this.st.gear[k]);
    this._focus(need.map(k => [k, NAMES[k]]));
    this._card('السلامة أولاً', `ستتعامل مع ماء يغلي وسطح ساخن. اضغط على <b>النظارة الواقية</b> و<b>القفازات</b> على الطاولة لارتدائها — أو استخدم الأزرار.`,
      need.map(k => h('button', { class: 'btn', onclick: () => this.onPick(k) }, 'ارتدِ ' + NAMES[k])), need.length ? `متبقٍ: ${need.length}` : '');
  }

  _step_fill() {
    const s = this.s, st = this.st;
    this.scene.showFillBand(s.waterTarget, 0.3);
    if (!st.jugOut) {
      this._focus([['jug', NAMES.jug]]);
      this._card('املأ الكأس بالماء', `المستوى المطلوب لجهازك: <b class="num">${s.waterTarget.toFixed(1)} ± 0.3 cm</b> — الشريط الأخضر على تدريج الكأس.
        ارفع <b>إبريق الماء</b> فوق الكأس أولاً.`, [h('button', { class: 'btn primary', onclick: () => this.onPick('jug') }, 'ارفع الإبريق')]);
      return;
    }
    this._focus([]);
    const out = h('output', { class: 'read' }, st.level.toFixed(2) + ' cm');
    const max = s.waterTarget * 1.45, band = h('i', { class: 'band' }), fill = h('span');
    band.style.insetInlineStart = ((s.waterTarget - 0.3) / max * 100) + '%'; band.style.width = (0.6 / max * 100) + '%';
    const meter = h('div', { class: 'meter level', 'aria-hidden': 'true' }, fill, band);
    const pour = h('button', { class: 'btn cyan big hold' }, iconEl('drop'), h('span', {}, 'اضغط مطوّلاً للسكب'));
    pour.addEventListener('pointerdown', e => { e.preventDefault(); try { pour.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } this._pourStart(); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => pour.addEventListener(ev, () => this._pourStop()));
    pour.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); this._pourStart(); } });
    pour.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') this._pourStop(); });
    pour.addEventListener('contextmenu', e => e.preventDefault());
    const drain = holdRepeat(h('button', { class: 'btn', title: 'اضغط مطوّلاً للسحب المستمر' }, 'اسحب 1 mm بالماصّة'), () => {
      if (this.stepId !== 'fill' || st.level <= 0) return;
      st.level = Math.max(0, +(st.level - 0.1).toFixed(3)); this.scene.setWaterLevel(st.level); this._fillUI(); audio.tick();
    });
    const ok = h('button', { class: 'btn primary', onclick: () => this._confirmFill() }, 'تأكيد المستوى');
    this.fillUI = { out, fill, max };
    this._card('اسكب الماء بدقة', `اضغط مطوّلاً على زر السكب — أو على الإبريق نفسه — وراقب المستوى على تدريج الكأس، ثم توقّف عند <b class="num">${s.waterTarget.toFixed(1)} cm</b>.`,
      [pour, h('div', { class: 'ctl' }, h('label', {}, 'المستوى'), out), meter, drain, ok]);
    this._fillUI();
  }
  _fillUI() {
    const u = this.fillUI; if (!u || !document.body.contains(u.out)) return;
    u.out.textContent = this.st.level.toFixed(2) + ' cm'; u.fill.style.width = Math.min(this.st.level / u.max * 100, 100) + '%';
  }
  _pourStart() {
    const st = this.st; if (this.stepId !== 'fill' || !st.jugOut || st.pouring) return;
    st.pouring = true; st.pourT = 0; this.scene.setPouring(true); audio.pour(true);
  }
  _pourStop() { const st = this.st; if (!st.pouring) return; st.pouring = false; this.scene.setPouring(false); audio.pour(false); }
  _confirmFill() {
    const st = this.st, s = this.s, d = Math.abs(st.level - s.waterTarget);
    if (d <= 0.3) {
      this.scene.showFillBand(0); this.scene.jugToPour(false); st.jugOut = false;
      toast('مستوى ممتاز'); if (d <= 0.1) this.award('precise');
      this.next();
    } else {
      audio.bad(); this.mascot.say(st.level < s.waterTarget ? 'ما زال أقل من الشريط الأخضر.' : 'تجاوزت الشريط — اسحب قليلاً.', 'oops');
      this.hint(st.level < s.waterTarget ? 'المستوى أقل من المطلوب، اسكب أكثر.' : 'تجاوزت المستوى، اسحب قليلاً بالماصّة.', 'bad');
    }
  }

  _step_probes() {
    const need = ['probeWater', 'probeSurface'].filter(k => !this.st.probes[k]);
    this._focus(need.map(k => [k, NAMES[k]]));
    this._card('ركّب المزدوجات الحرارية', `المزدوجة <b class="c-water">الزرقاء</b> تقيس حرارة الماء <b>Tw</b>، والمزدوجة <b class="c-flame">البرتقالية</b>
      تُثبَّت على سطح النحاس لتقيس <b>Ts</b>. اضغط على كل واحدة لتركيبها على ذراع الحامل.`,
      need.map(k => h('button', { class: 'btn', onclick: () => this.onPick(k) }, 'ركّب ' + NAMES[k])));
  }

  _step_power() {
    this._focus([['power', NAMES.power]]);
    this._card('شغّل وحدة التحكم', 'اضغط على <b>الذراع الأحمر</b> في وحدة التحكم BCU-1 لتشغيل الشاشات وأجهزة القياس.',
      [h('button', { class: 'btn primary', onclick: () => this.onPick('power') }, 'شغّل الوحدة')]);
  }

  _step_stove() {
    const st = this.st;
    if (st.stove === 0) {
      this._focus([['stoveKnob', NAMES.stoveKnob]]);
      this._card('أشعل الموقد', 'الموقد يسخّن ماء الكأس كله حتى درجة التشبع. اضغط على <b>مفتاح الموقد</b> لإشعاله — ويمكنك لاحقاً تدويره بالسحب.',
        [h('button', { class: 'btn primary', onclick: () => this.onPick('stoveKnob') }, 'أشعل الموقد')]);
      return;
    }
    this._focus([]);
    const out = h('output', {}, Math.round(st.stove * 100) + '%');
    const rng = h('input', { type: 'range', min: 10, max: 100, value: Math.round(st.stove * 100), 'aria-label': 'قدرة الموقد' });
    rng.oninput = () => { st.stove = rng.value / 100; out.textContent = rng.value + '%'; this.scene.setStove(st.stove); };
    const ff = h('button', { class: 'btn toggle' + (st.ff ? ' on' : ''), 'aria-pressed': String(st.ff) }, iconEl('ff'), 'تسريع الزمن ×8');
    ff.onclick = () => { st.ff = !st.ff; ff.classList.toggle('on', st.ff); ff.setAttribute('aria-pressed', String(st.ff)); audio.click(); };
    const fill = h('span'), bar = h('div', { class: 'meter heat', 'aria-hidden': 'true' }, fill);
    this.stoveUI = { tw: h('output', {}, '—'), fill, rng, out };
    this._card('سخّن الماء حتى الغليان', `اضبط قدرة الموقد وراقب حرارة الماء <b>Tw</b>. قبل التشبع ستلاحظ فقاعات صغيرة تتكوّن عند القاع ثم
      <b>تنهار</b> قبل أن تصل إلى السطح — هذا <b>الغليان تحت التبريد</b>.`,
      [h('div', { class: 'ctl' }, h('label', {}, 'قدرة الموقد'), rng, out), h('div', { class: 'ctl' }, h('label', {}, 'Tw'), this.stoveUI.tw), bar, ff],
      'الزمن في المحاكاة مُسرَّع، وزر «تسريع الزمن» يختصر الانتظار أكثر.');
  }

  _step_tsat() {
    this._focus([]);
    const inp = this._inp('°C');
    const chk = () => {
      const v = parseNum(inp.value), shown = this.st.Tw + this.s.tcBias;
      this.s.stats.attempts++;
      if (Math.abs(v - shown) <= 0.15) {
        this.s.stats.correct++; this.s.tsatRecorded = +v.toFixed(2); inp.className = 'inp ok';
        this.st.stove = 0.35; this.scene.setStove(0.35); this.mascot.say('سجّلتها! لاحظ أنها ليست 100 بالضبط — هكذا القياسات الحقيقية.', 'happy'); this.next();
      } else { inp.className = 'inp bad'; audio.bad(); this.save(); this.hint(`اقرأ قيمة Tw من الشاشة بدقة (بفارق ${ltr('0.1 °C')}).`, 'bad'); }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') chk(); };
    this._card('سجّل درجة حرارة التشبع', `الماء يغلي الآن في الكأس كله. اقرأ <b>Tw</b> من شاشة وحدة التحكم وسجّلها؛
      ستستخدم قيمتك هذه في حساب <b>ΔTe = Ts − Tsat</b> لكل قراءة.`,
      [this._field('Tsat =', inp, '°C'), h('button', { class: 'btn cyan', onclick: chk }, 'سجّل')]);
  }

  // ------------------------------------------------- main measurements
  _okReadings() { return this.s.readings.filter(r => r.ok); }
  _span() { const d = this._okReadings().map(r => r.Ts - this.s.tsatRecorded); return d.length ? Math.max(...d) - Math.min(...d) : 0; }
  _jitter(v) { const s = this.s, r = mulberry32(hashString(s.code + '|' + v.toFixed(1)))(); return 1 + 0.1 * (r - 0.5) + 0.02 * Math.sin(v * 1.7); }
  _applySet(v, silent) {
    const st = this.st, s = this.s; v = clamp(Math.round(v * 10) / 10, 1, 35);
    if (Math.abs(st.set - (s.tsatRecorded + v)) < 0.05) return v;
    st.set = s.tsatRecorded + v; st.jit = this._jitter(v); st.steadyT = 0; st.steady = false;
    this.scene.setKnobAngle(v / 35);
    if (this.measureUI) { this.measureUI.out.textContent = v.toFixed(1) + ' °C'; this.measureUI.rng.value = v; this.measureUI.rec.disabled = true; }
    if (!silent) audio.tick();
    return v;
  }
  _step_measure() {
    const s = this.s, st = this.st;
    st.mode = 'temp';
    if (!(st.set > s.tsatRecorded + 0.5)) { st.set = s.tsatRecorded + 5; st.jit = this._jitter(5); }
    const pending = s.readings.find(r => !r.ok);
    if (pending) { this._calcCard(pending); return; }
    this._focus([['setKnob', NAMES.setKnob]]);
    const ok = this._okReadings(), span = this._span();
    const cur = st.set - s.tsatRecorded;
    const out = h('output', {}, cur.toFixed(1) + ' °C');
    const rng = h('input', { type: 'range', min: 1, max: 35, step: 0.1, value: Math.max(cur, 1), 'aria-label': 'فرق الحرارة المطلوب ΔTe' });
    rng.oninput = () => this._applySet(+rng.value);
    const taken = ok.map(r => r.Ts - s.tsatRecorded);
    const sugg = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25].filter(v => !taken.some(t => Math.abs(t - v) < 0.8)).slice(0, 6);
    const chips = h('div', { class: 'chips-row', role: 'group', 'aria-label': 'قيم مقترحة' }, h('small', {}, 'قيم مقترحة:'),
      ...sugg.map(v => h('button', { class: 'chip', onclick: () => this._applySet(v) }, `${v} °C`)));
    const steadyOut = h('output', { class: 'steady' }, '…');
    const ring = h('i', { class: 'steady-ring' });
    const rec = h('button', { class: 'btn primary', onclick: () => this._record() }, 'سجّل القراءة');
    this.measureUI = { steadyOut, rec, out, rng, ring };
    this.scene.setKnobAngle(cur / 35);
    const done = ok.length >= MIN_READINGS && span >= MIN_SPAN;
    const prog = (v, max, lab) => h('div', { class: 'prog' }, h('small', {}, lab), h('div', { class: 'meter' }, h('span', { style: `width:${Math.min(v / max, 1) * 100}%` })));
    this._card(`القراءات (${ok.length}/${MIN_READINGS})`, `اختر فرق الحرارة <b>ΔTe</b> بالمنزلق أو بسحب <b>مقبض الضبط</b> في وحدة التحكم، انتظر حتى تستقر القراءة،
      ثم سجّلها واحسب نتائجها. المطلوب ${MIN_READINGS} قراءات على الأقل موزّعة على مدى <b class="num">≥ ${MIN_SPAN} °C</b> داخل الغليان النووي.`,
      [h('div', { class: 'ctl' }, h('label', {}, 'ΔTe المطلوب'), rng, out), chips,
       h('div', { class: 'ctl' }, ring, steadyOut), rec,
       h('div', { class: 'progs' }, prog(ok.length, MIN_READINGS, `القراءات ${ok.length}/${MIN_READINGS}`), prog(span, MIN_SPAN, `المدى ${ltr(`${span.toFixed(1)}/${MIN_SPAN} °C`)}`)),
       done ? h('button', { class: 'btn green', onclick: () => this.next() }, 'إنهاء القياسات') : null],
      ok.length ? '' : `ابدأ بقيمة صغيرة مثل ${ltr('5 °C')} ثم زِد تدريجياً.`);
  }
  _display() {        // what the instruments show right now (with noise & resolution)
    const st = this.st, s = this.s || { tcBias: 0, R: 20 };
    const n = a => (Math.random() - 0.5) * a;
    const P = st.heaterOn ? st.P : 0;
    const V = Math.sqrt(Math.max(P, 0) * s.R), I = V / s.R;
    return { Tw: +(st.Tw + s.tcBias + n(0.04)).toFixed(1), Ts: +(st.Ts + s.tcBias + n(0.04)).toFixed(1),
      V: +(V * (1 + n(0.002))).toFixed(2), I: +(I * (1 + n(0.002))).toFixed(3) };
  }
  _record() {
    const st = this.st, s = this.s;
    if (st.tripped || !st.heaterOn) { audio.bad(); return; }
    if (!st.steady) { audio.bad(); this.hint('انتظر حتى تستقر درجة الحرارة (مؤشر الثبات).', 'bad'); return; }
    const d = this._display();
    if (s.readings.some(r => Math.abs(r.Ts - d.Ts) < 0.25)) { audio.bad(); this.hint('سجّلت قراءة قريبة جداً من هذه؛ اختر ΔTe مختلفاً.', 'bad'); this.mascot.say('جرّب قيمة مختلفة لتغطي المنحنى.', 'think'); return; }
    const r = { n: s.readings.length + 1, Ts: d.Ts, Tsat: s.tsatRecorded, V: d.V, I: d.I, regime: this.model.regime(st.Ts - 100), ok: false, tries: 0, inputs: {} };
    s.readings.push(r); this.save(); audio.beep();
    this._renderSheet(true); this._calcCard(r); this._miniCurve();
    if (r.regime !== 'nb') toast('تنبيه: هذه القراءة ليست في نظام الغليان النووي', 'warn');
  }
  _calcCard(r) {
    const s = this.s, truth = this._truth(r), A = s.A_student || Math.PI * s.D ** 2 / 4;
    this._focus([]);
    const fields = [
      ['dTe', 'ΔTe = Ts − Tsat', '°C', `ΔTe = ${r.Ts} − ${r.Tsat}`],
      ['P', 'P = V · I', 'W', `P = ${r.V} × ${r.I}`],
      ['q', 'q″ = P / A', 'kW/m²', `q″ = P ÷ ${A.toExponential(4)} ثم ÷ 1000`],
      ['h', 'h = q″ / ΔTe', 'W/m²·K', 'h = (q″ × 1000) ÷ ΔTe'],
    ];
    const inputs = {}, helps = {};
    const grid = h('div', { class: 'calc-grid' }, fields.map(([k, lab, unit]) => {
      const inp = this._inp(unit, { value: r.inputs[k] ?? '', 'aria-label': lab });
      inputs[k] = inp; helps[k] = h('small', { class: 'calc-help' });
      inp.onkeydown = e => { if (e.key === 'Enter') chk(); };
      return h('div', { class: 'cfield' }, h('label', { class: 'mono' }, lab), h('div', { class: 'cin' }, inp, h('span', { class: 'unit num' }, unit)), helps[k]);
    }));
    const chk = () => {
      let all = true; r.tries++; s.stats.attempts++;
      fields.forEach(([k, , , help]) => {
        const v = parseNum(inputs[k].value); r.inputs[k] = inputs[k].value;
        const good = k === 'dTe' ? Math.abs(v - truth.dTe) <= 0.06 : close(v, truth[k], { P: 0.006, q: 0.012, h: 0.015 }[k]);
        inputs[k].className = 'inp ' + (good ? 'ok' : 'bad');
        helps[k].textContent = !good && r.tries >= 2 ? help : '';
        if (!good) all = false;
      });
      if (all) {
        r.ok = true; r.student = Object.fromEntries(fields.map(([k]) => [k, parseNum(inputs[k].value)]));
        if (r.tries === 1) s.stats.correct++;
        this.save(); audio.ok(); toast(`القراءة ${r.n} صحيحة`, 'ok');
        this.mascot.say(PRAISE[r.n % PRAISE.length], 'happy');
        this._checkBadges(); this._renderSheet(); this._miniCurve(); this.app.refresh(); this._step_measure();
      } else {
        audio.bad(); this.save(); this.mascot.say(OOPS[r.tries % OOPS.length], 'oops');
        this.hint(r.tries >= 2 ? 'طريقة التعويض ظاهرة تحت كل حقل أحمر.' : 'بعض القيم غير صحيحة؛ تأكد من الوحدات (q″ بالكيلوواط).', 'bad');
      }
    };
    this._card(`احسب القراءة رقم ${r.n}`, `<span class="readout"><span class="num">Ts = ${r.Ts} °C</span><span class="num">Tsat = ${r.Tsat} °C</span>
      <span class="num">V = ${r.V} V</span><span class="num">I = ${r.I} A</span><span class="num">A = ${A.toExponential(4)} m²</span></span>`,
      [grid, h('button', { class: 'btn cyan', onclick: chk }, 'تحقق من حساباتي'), this._calcBtn()], 'احسب بالآلة الحاسبة أو بالورقة، ثم اكتب النتائج.');
    if (this.lay === 'desktop') setTimeout(() => inputs.dTe.focus({ preventScroll: true }), 80);
  }
  _truth(r) {
    const A = this.s.A_student || Math.PI * this.s.D ** 2 / 4;
    const dTe = r.Ts - r.Tsat, P = r.V * r.I, q = P / A / 1000, hh = q * 1000 / dTe;
    return { dTe, P, q, h: hh };
  }
  _checkBadges() {
    const ok = this._okReadings();
    if (ok.filter(r => r.tries === 1).length >= 5) this.award('firsttry');
    if (this._span() >= 12) this.award('explorer');
    if (ok.length >= 14) this.award('datahound');
  }

  // ------------------------------------------------------ CHF challenge
  _Pmax() { return 1.35 * this.model.qmax * this.model.A; }
  _setP(P) {
    const st = this.st, Pmax = this._Pmax(), v = clamp(Math.round(P), 0, Math.round(Pmax));
    if (v !== st.Pset) { st.steadyT = 0; st.steady = false; }
    st.Pset = v;
    this.scene.setKnobAngle(st.Pset / Pmax);
    if (this.chfUI) { this.chfUI.out.textContent = st.Pset.toFixed(0) + ' W'; this.chfUI.rng.value = st.Pset; }
  }
  _step_chf() {
    const s = this.s, st = this.st;
    if (s.chf && s.chf.ok) { this.next(); return; }
    if (st.mode !== 'power') {
      st.mode = 'power';
      st.Pset = Math.round(Math.min(0.5 * this.model.qmax * this.model.A, st.P || 0.3 * this.model.qmax * this.model.A));
      st.onFilm = false; st.tripped = false;
    }
    if (st.runaway && !s.chf) { this._chfCalc(); return; }
    this._focus([['copper', 'راقب السطح']]);
    const Pmax = this._Pmax();
    const out = h('output', {}, st.Pset.toFixed(0) + ' W');
    const rng = h('input', { type: 'range', min: 0, max: Pmax.toFixed(0), step: 1, value: st.Pset.toFixed(0), 'aria-label': 'القدرة الكهربائية' });
    rng.oninput = () => this._setP(+rng.value);
    const step = d => h('button', { class: 'btn', onclick: () => { this._setP(st.Pset + d); audio.tick(); } }, (d > 0 ? '+' : '−') + Math.abs(d) + ' W');
    this.chfUI = { out, rng };
    this._setP(st.Pset);
    this._card('تحدّي الفيض الحرج (CHF)', `تحوّل الجهاز الآن إلى <b>التحكم بالقدرة</b> مثل سخانات الغلايات الكهربائية.
      زِد القدرة تدريجياً وراقب <b>Ts</b>. عند تجاوز <b>q″max</b> يغطي البخار السطح فترتفع حرارته فجأة (<b>Burnout</b>)
      ويفصل قاطع الأمان. الجهاز يحفظ <b>V و I لآخر نقطة مستقرة</b> قبل القفزة.`,
      [h('div', { class: 'ctl' }, h('label', {}, 'القدرة'), rng, out), step(-5), step(1), step(5)],
      'اقترب بخطوات صغيرة، وانتظر الاستقرار بعد كل خطوة — القفزة تحدث فجأة.');
  }
  _resetBreaker(frac = 0.6) {
    const st = this.st; st.tripped = false; st.onFilm = false; st.runaway = null; this._lastStable = null;
    st.Pset = Math.round(frac * this.model.qmax * this.model.A); this._setAlarm(0);
  }
  _chfCalc() {
    const s = this.s, ru = this.st.runaway;
    this._focus([]);
    if (!ru.P || ru.P < 0.88 * this.model.qmax * this.model.A) {
      this._card('رفعت القدرة بسرعة كبيرة!', `حدث الانهيار، لكن آخر نقطة مستقرة سجّلها الجهاز بعيدة عن الحد الحرج، فلن تعطي قيمة دقيقة لـ <b>q″max</b>.
        أعد ضبط قاطع الأمان، ثم اقترب من الحد <b>بخطوات صغيرة</b> وانتظر الاستقرار بعد كل خطوة.`,
        [h('button', { class: 'btn danger', onclick: () => { this._resetBreaker(0.6); this._step_chf(); } }, 'إعادة ضبط القاطع والمحاولة')]);
      return;
    }
    const inp = this._inp('kW/m²');
    const A = s.A_student || Math.PI * s.D ** 2 / 4, truth = ru.V * ru.I / A / 1000;
    let tries = 0; const help = h('div', { class: 'calc-help' });
    const chk = () => {
      const v = parseNum(inp.value); s.stats.attempts++; tries++;
      if (close(v, truth, 0.015)) {
        s.stats.correct++; s.chf = { V: ru.V, I: ru.I, q: truth * 1000, ok: true, zuber: qMax() };
        inp.className = 'inp ok'; this.save(); confetti(90); this.award('chf');
        toast(`q″max التجريبي ${ltr(`= ${fmt(truth, 0)} kW/m²`)} مقابل Zuber ${ltr(`= ${fmt(qMax() / 1000, 0)} kW/m²`)}`, 'ok');
        this._resetBreaker(0); this.next();
      } else {
        inp.className = 'inp bad'; audio.bad(); this.save(); this.hint('q″max = V·I / A ، ثم حوّل إلى kW/m².', 'bad');
        if (tries >= 2) help.innerHTML = `التعويض: <span class="num">q″max = ${ru.V} × ${ru.I} ÷ ${A.toExponential(4)} ÷ 1000</span>`;
      }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') chk(); };
    this._card('احسب الفيض الحرج التجريبي', `حدثت القفزة وفصل قاطع الأمان! آخر نقطة مستقرة قبل الانهيار:
      <span class="readout"><span class="num">V = ${ru.V} V</span><span class="num">I = ${ru.I} A</span></span>
      احسب <b>q″max = V·I / A</b> وستقارنه لاحقاً بمعادلة Zuber.`,
      [this._field('q″max =', inp, 'kW/m²'), h('button', { class: 'btn cyan', onclick: chk }, 'تحقق'), this._calcBtn(), help]);
  }
  _burnout() {
    if (!reducedMotion()) this.scene.shake(0.5, 4.2);
    audio.sizzle();
    this.mascot.say('احترس! غشاء البخار عزل السطح… حرارته تقفز!', 'shock', 5000);
    toast('تجاوزت الفيض الحرج — السطح مغطى بالبخار', 'bad', '!');
  }

  _step_shutdown() {
    const st = this.st, need = [];
    if (st.stove > 0) need.push(['stoveKnob', 'أطفئ الموقد']);
    else if (st.power) need.push(['power', 'افصل التشغيل']);
    st.mode = 'off'; st.heaterOn = false;
    this._focus(need);
    if (!need.length) { this.next(); return; }
    this._card('إيقاف آمن', 'أطفئ <b>الموقد</b> أولاً، ثم افصل <b>مفتاح التشغيل</b> في وحدة التحكم.',
      need.map(([k, t]) => h('button', { class: 'btn', onclick: () => this.onPick(k) }, t)));
  }
  _step_analysis() {
    this._focus([]);
    this._card('حلّل نتائجك', 'انتهى العمل المخبري. انتقل إلى صفحة <b>نتائجي</b> لترسم منحنياتك وتستخرج ثابت السطح <b>Csf</b> لجهازك بنفسك.',
      [h('button', { class: 'btn primary', onclick: () => this.app.go('analysis') }, 'افتح نتائجي')]);
  }
  _step_quiz() {
    this._focus([]);
    this._card('اختبر فهمك', 'أجب عن أسئلة الاختبار القصير لتكمل التجربة وتحصل على شهادتك.',
      [h('button', { class: 'btn primary', onclick: () => this.app.go('quiz') }, 'ابدأ الاختبار')]);
  }
  _finished() {
    this._focus([]);
    $('#dock-num').textContent = '✓';
    this._card('أكملت التجربة!', 'أنجزت كل الخطوات بنفسك. شهادتك جاهزة.',
      [h('button', { class: 'btn primary', onclick: () => this.app.go('cert') }, 'عرض الشهادة'),
       h('button', { class: 'btn ghost', onclick: () => this._newSession() }, 'جلسة جديدة')]);
  }
  _newSession() {
    modal(`<h2>بدء جلسة جديدة؟</h2><p>ستُحذف نتائج الجلسة الحالية وأوسمتها من هذا الجهاز. يمكنك تصدير نتائجك أولاً من صفحة «نتائجي».</p>
      <div class="row"><button class="btn danger" id="ns-yes">احذف وابدأ من جديد</button><button class="btn ghost" id="ns-no">إلغاء</button></div>`, {
      onMount: (c, closeM) => {
        $('#ns-no', c).onclick = closeM;
        $('#ns-yes', c).onclick = () => { closeM(); clearSession(); this.s = null; this.st = this._freshState(); this.said = {}; this._restoreWorld(); this._render(true); this._sessionModal(); this.app.refresh(); };
      },
    });
  }

  // ------------------------------------------------------- 3-D picking
  onPick(name) {
    if (this.app.view !== 'lab' || !this.s) return;
    const step = this.stepId, st = this.st, sc = this.scene;
    audio.unlock();
    if (st.busy) return;
    if (step === 'safety' && (name === 'goggles' || name === 'gloves') && !st.gear[name]) {
      audio.click(); st.busy = true;
      sc.wearItem(name === 'goggles' ? sc.goggles : sc.gloves, () => {
        st.busy = false; st.gear[name] = true;
        if (name === 'goggles') $('#goggle-overlay').classList.add('on');
        toast(name === 'goggles' ? 'ارتديت النظارة الواقية' : 'ارتديت القفازات', 'ok');
        if (st.gear.goggles && st.gear.gloves) { this.award('safety'); this.next(); } else this._step_safety();
      });
      return;
    }
    if (step === 'fill' && name === 'jug' && !st.jugOut) {
      audio.click(); st.busy = true; st.jugOut = true;
      sc.jugToPour(true, () => { st.busy = false; this._step_fill(); });
      sc.flyTo('pour', 1.1); return;
    }
    if (step === 'probes' && name in st.probes && !st.probes[name]) {
      audio.click(); st.busy = true;
      sc.insertProbe(name, () => {
        st.busy = false; st.probes[name] = true; toast('تم تركيب المزدوجة', 'ok');
        if (st.probes.probeWater && st.probes.probeSurface) this.next(); else this._step_probes();
      });
      return;
    }
    if (step === 'power' && name === 'power') {
      st.power = true; sc.setPower(true); audio.click(); audio.setHum(true); st.busy = true;
      sc.setDisplays({ Ts: '88.88', Tw: '88.88', V: '888.8', I: '8.888' }); sc.setStatus('SELF TEST', '#ffc44d');
      setTimeout(() => { st.busy = false; this.next(); }, 1000); return;
    }
    if (step === 'stove' && name === 'stoveKnob' && st.stove === 0) {
      st.stove = 0.6; sc.setStove(0.6); audio.ignite(); toast('اشتعل الموقد', 'ok'); this._step_stove(); sc.flyTo('beaker', 1.4); return;
    }
    if (step === 'shutdown') {
      if (name === 'stoveKnob' && st.stove > 0) { st.stove = 0; sc.setStove(0); audio.click(); this._step_shutdown(); return; }
      if (name === 'power' && st.stove === 0 && st.power) { st.power = false; sc.setPower(false); audio.click(); audio.setHum(false); audio.setBoil(0); this._step_shutdown(); return; }
    }
    if (name === 'notebook') { this._showSheet(); audio.click(); return; }
    if (name === 'console' || name === 'setKnob') { if (this.lay !== 'phone') this._hudTab('inst'); return; }
    const cur = this.scene.highlighted;
    if (cur.size && !cur.has(name)) {
      audio.bad(); this.hint('ليس هذا العنصر المطلوب الآن — اتبع العلامة النابضة.', 'bad');
      this.mascot.say(`هذا ${NAMES[name] || 'عنصر آخر'}… نحتاج الآن شيئاً غيره.`, 'oops');
    }
  }
  _bindDials() {
    const sc = this.scene;
    sc.setDial('setKnob', {
      enabled: () => this.app.view === 'lab' && ((this.stepId === 'measure' && !this.s.readings.some(r => !r.ok)) || (this.stepId === 'chf' && !this.st.runaway)),
      move: d => {
        if (this.stepId === 'measure') this._applySet(this.st.set - this.s.tsatRecorded + d * 12);
        else { const P0 = this.st.Pset; this._setP(P0 + d * this._Pmax() * 0.3); if (Math.round(this.st.Pset) !== Math.round(P0)) audio.tick(); }
      },
    });
    sc.setDial('stoveKnob', {
      enabled: () => this.app.view === 'lab' && this.stepId === 'stove' && this.st.stove > 0,
      move: d => {
        const st = this.st; st.stove = clamp(st.stove + d * 0.6, 0.1, 1); sc.setStove(st.stove);
        if (this.stoveUI) { this.stoveUI.rng.value = Math.round(st.stove * 100); this.stoveUI.out.textContent = Math.round(st.stove * 100) + '%'; }
      },
    });
    sc.setHold('jug', { enabled: () => this.app.view === 'lab' && this.stepId === 'fill' && this.st.jugOut && !this.st.busy,
      start: () => this._pourStart(), stop: () => this._pourStop() });
  }

  // ------------------------------------------------------- simulation
  _setAlarm(level) {           // 0 off · 1 tripped (quiet) · 2 burnout in progress (loud)
    if (level === this._alarmLevel) return;
    this._alarmLevel = level;
    document.body.classList.toggle('alarm', level > 0); document.body.classList.toggle('alarm-loud', level === 2);
    this.scene.setAlarm(level > 0); audio.alarm(level === 2);
    const b = $('#alarm-banner');
    b.querySelector('b').textContent = level === 2 ? 'تجاوزت الفيض الحرج — السطح يحترق!' : `فصل قاطع الأمان عند ${ltr('330 °C')}`;
    b.classList.toggle('show', level > 0);
  }
  _tick() {
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.2); this.last = now;
    if (this.app.view !== 'lab' || !this.s) return;
    const st = this.st, m = this.model, sc = this.scene, s = this.s, step = this.stepId;
    // pouring: the stream needs a moment to build up
    if (st.pouring) {
      st.pourT += dt;
      st.level = Math.min(st.level + dt * 1.25 * Math.min(1, 0.3 + st.pourT / 0.6), 15);
      st.jugLeft = Math.max(0.05, 1 - st.level / 15);
      sc.setWaterLevel(st.level); sc.setJugLevel(st.jugLeft); this._fillUI();
    }
    // water temperature (stove), time can be fast-forwarded while heating
    const TsatTrue = W.Tsat, k = st.ff && step === 'stove' ? 8 : 1;
    if (st.level > 0.5) {
      if (st.stove > 0 && st.Tw < TsatTrue) st.Tw = Math.min(TsatTrue, st.Tw + dt * k * st.stove * 3.2 * (1 - 0.6 * (st.Tw - s.Tamb) / (TsatTrue - s.Tamb + 1e-6)));
      if (st.stove === 0 && st.Tw > s.Tamb) st.Tw -= dt * 0.08 * (st.Tw - s.Tamb) / 10;
    }
    const saturated = st.Tw >= TsatTrue - 0.01;
    if (step === 'stove' && st.stove > 0 && saturated && !this._satNotified) {
      this._satNotified = true; st.ff = false; toast('وصل الماء إلى التشبع — الكأس كله يغلي', 'ok');
      this.mascot.say('الآن يغلي الماء كله: درجة حرارته ثابتة عند التشبع.', 'happy');
      setTimeout(() => { this._satNotified = false; if (this.stepId === 'stove') this.next(); }, 1600);
    }
    if (step === 'stove' && st.Tw > 88 && !saturated && !this.said.subcool) { this.said.subcool = 1; this.mascot.say('انظر! فقاعات صغيرة تولد عند القاع وتنهار — غليان تحت التبريد.', 'think'); }
    // test heater
    st.heaterOn = st.power && saturated && (st.mode === 'temp' || st.mode === 'power') && !st.tripped && st.probes.probeSurface;
    let TsTarget = st.Tw + (st.stove > 0 ? 0.3 : 0);
    if (st.heaterOn && st.mode === 'temp') {
      TsTarget = st.set;
      const dte = Math.max(st.Ts - 100, 0.01); st.P = m.q(dte) * m.A * (m.regime(dte) === 'nb' ? (st.jit || 1) : 1);
    } else if (st.heaterOn && st.mode === 'power') {
      const q = st.Pset / m.A; st.P = st.Pset;
      if (!st.onFilm && q > m.qmax) {
        st.onFilm = true;
        st.runaway = this._lastStable ? { ...this._lastStable } : { V: 0, I: 0, P: 0 };
        this._burnout();
      } else if (st.onFilm && q < m.qmin) {          // power cut in time: the liquid re-wets the surface
        st.onFilm = false; st.runaway = null; this._lastStable = null;
        this.mascot.say('خفّضت القدرة تحت q″min فعاد الماء يبلّل السطح! اقترب من الحد مجدداً بخطوات أصغر.', 'happy');
        if (this.stepId === 'chf') this._step_chf();
      }
      TsTarget = st.onFilm ? 100 + m.dteFromQfilm(q) : 100 + m.dteFromQnucleate(q);
    } else st.P = 0;
    // surface temperature: the film runaway is capped so the burnout is visible (~4 s)
    let dTs = (TsTarget - st.Ts) * Math.min(dt * (st.onFilm ? 1 : 2.2), 1);
    if (st.onFilm) dTs = Math.min(dTs, dt * 50);
    st.Ts += dTs;
    if (st.onFilm && st.Ts > 330 && !st.tripped) {
      st.tripped = true; st.tripT = now; st.heaterOn = false; st.onFilm = false;
      this.hint(`فصل قاطع الأمان السخان عند ${ltr('Ts > 330 °C')}`, 'bad');
      if (this.stepId === 'chf') this._step_chf();
    }
    this._setAlarm(st.onFilm ? 2 : st.tripped ? (now - st.tripT < 3500 ? 2 : 1) : 0);
    // steady detector
    const steadyNow = st.heaterOn && Math.abs(TsTarget - st.Ts) < 0.06 && !st.onFilm;
    st.steadyT = steadyNow ? st.steadyT + dt : 0; st.steady = st.steadyT > 1.2;
    if (this.measureUI && this.measureUI.rec.disabled === st.steady) this.measureUI.rec.disabled = !st.steady;
    const d = this._display();
    if (st.steady && st.mode === 'power') this._lastStable = { V: d.V, I: d.I, P: st.P };
    // scene state
    const dte = st.Ts - 100;
    const regime = st.heaterOn || st.onFilm ? m.regime(Math.max(dte, 0)) : 'none';
    const qNow = st.heaterOn ? st.P / m.A : 0;
    sc.setThermal({ Tw: st.Tw, Ts: st.Ts, Tamb: s.Tamb, regime, qRatio: qNow / m.qmax, dte, heaterOn: st.heaterOn,
      film: regime === 'tb' ? Math.log(Math.max(dte, 1e-6) / m.dteCHF) / Math.log(m.dteLeid / m.dteCHF) : regime === 'fb' ? 1 : 0,
      subcool: st.stove > 0 && st.Tw > 86 && !saturated ? (st.Tw - 86) / 14 : 0,
      bulk: saturated && st.stove > 0 ? 0.25 + 0.6 * st.stove : 0,
      preheat: st.stove > 0 && st.level > 0.5 ? Math.min((st.Tw - s.Tamb) / (100 - s.Tamb), 1) : 0 });
    sc.setLeds({ heat: st.heaterOn || st.stove > 0, steady: st.steady });
    audio.setBoil(regime === 'nb' ? 0.25 + 0.75 * Math.min(qNow / m.qmax, 1) : regime === 'tb' || regime === 'fb' ? 0.85 : saturated && st.stove > 0 ? 0.2 : (st.Tw > 86 && st.stove > 0 ? 0.08 : 0));
    // what «فُقاعة» notices, and the badges for looking closely
    if ((step === 'measure' || step === 'chf') && regime !== 'none') {
      const key = regime === 'nb' && qNow / m.qmax > 0.6 ? 'nbHigh' : regime;
      if (key !== this._lastRegime) { this._lastRegime = key; if (!this.said['r' + key] && REGIME_NOTE[key]) { this.said['r' + key] = 1; this.mascot.say(...REGIME_NOTE[key]); } }
    }
    const boiling = regime === 'nb' || regime === 'tb' || regime === 'fb' || (saturated && st.stove > 0) || st.Tw > 90;
    if (st.lens && boiling && now - (this._lensT || now) > 2000) this.award('lens');
    if (sc.thermalView && (st.heaterOn || st.Tw > 60)) this.award('thermal');
    // instruments (≈ 7 Hz)
    this._tickN = (this._tickN || 0) + 1;
    if (this._tickN % 3 === 0) {
      if (st.power && !st.busy) {
        sc.setDisplays({
          Ts: [st.probes.probeSurface ? d.Ts.toFixed(1) : '----', st.tripped || st.onFilm ? '#ff4d4d' : '#38f2a0'],
          Tw: [st.probes.probeWater ? d.Tw.toFixed(1) : '----', '#38f2a0'],
          V: [d.V.toFixed(2), '#ffc44d'], I: [d.I.toFixed(3), '#ffc44d'] });
        sc.setStatus(st.tripped ? 'BREAKER TRIPPED' : st.onFilm ? 'BURNOUT !' : st.mode === 'temp' ? 'TEMP CONTROL' : st.mode === 'power' ? 'POWER CONTROL' : st.stove > 0 ? 'HEATING BATH' : 'STANDBY',
          st.tripped || st.onFilm ? '#ff4d4d' : st.mode === 'off' ? '#7fa2b8' : '#38f2a0');
      }
      this._updateGauges(d, regime);
      if (this.stoveUI && document.body.contains(this.stoveUI.tw)) {
        this.stoveUI.tw.textContent = st.probes.probeWater ? d.Tw.toFixed(1) + ' °C' : '—';
        this.stoveUI.fill.style.width = clamp((st.Tw - s.Tamb) / (100 - s.Tamb) * 100, 0, 100) + '%';
      }
      if (this.measureUI && document.body.contains(this.measureUI.steadyOut)) {
        const u = this.measureUI;
        u.steadyOut.textContent = !st.heaterOn ? 'السخان متوقف' : st.steady ? 'القراءة مستقرة' : 'تستقر…';
        u.steadyOut.classList.toggle('on', st.steady);
        u.ring.style.setProperty('--p', st.heaterOn ? Math.min(st.steadyT / 1.2, 1) : 0);
        u.rec.disabled = !st.steady;
      }
    }
  }

  // ------------------------------------------------- side panel widgets
  _buildGauges() {
    const g = $('#gauges'), c = $('#chips'); g.innerHTML = ''; c.innerHTML = '';
    this.g = {}; this.chip = {};
    [['Ts', 'حرارة السطح', 'Ts', '°C'], ['Tw', 'حرارة الماء', 'Tw', '°C'], ['dTe', 'فرق الحرارة', 'ΔTe', '°C'],
     ['V', 'الجهد', 'V', 'V'], ['I', 'التيار', 'I', 'A'], ['t', 'زمن الجلسة', 't', 'min']].forEach(([k, l, sym, u]) => {
      const b = h('b', {}, '—'), el = h('div', { class: 'gauge' }, h('small', {}, l, ' ', h('span', { class: 'sym' }, sym)), b, h('i', {}, u));
      g.append(el); this.g[k] = { el, b };
      if (k !== 't') { const cb = h('b', {}, '—'); const ce = h('div', { class: 'chip-g', 'data-k': k }, h('small', {}, sym), cb, h('i', {}, u)); c.append(ce); this.chip[k] = { el: ce, b: cb }; }
    });
    this.g.regime = h('div', { class: 'regime-chip' }, '—'); g.append(this.g.regime);
    this.chip.regime = h('div', { class: 'chip-g reg' }, '—'); c.append(this.chip.regime);
    this._miniCurve();
  }
  _updateGauges(d, regime) {
    const st = this.st, s = this.s;
    const set = (k, v, cls = '') => {
      this.g[k].b.textContent = v; this.g[k].el.className = 'gauge ' + cls;
      if (this.chip[k]) { this.chip[k].b.textContent = v; this.chip[k].el.className = 'chip-g ' + cls; }
    };
    const hot = st.tripped || st.onFilm;
    set('Ts', st.probes.probeSurface && st.power ? d.Ts.toFixed(1) : '—', hot ? 'alarm' : st.Ts > 128 ? 'warn' : '');
    set('Tw', st.probes.probeWater && st.power ? d.Tw.toFixed(1) : '—');
    set('dTe', s.tsatRecorded && st.probes.probeSurface && st.power && d.Ts > s.tsatRecorded - 0.5 ? Math.max(d.Ts - s.tsatRecorded, 0).toFixed(1) : '—', hot ? 'alarm' : '');
    set('V', st.power ? d.V.toFixed(2) : '—'); set('I', st.power ? d.I.toFixed(3) : '—');
    set('t', ((Date.now() - s.stats.startedAt) / 60000).toFixed(1));
    const R = REGIMES[regime] || REGIMES.none;
    for (const el of [this.g.regime, this.chip.regime]) { el.textContent = R.name; el.style.setProperty('--c', R.color); }
    if (this.mc && this.model) {
      const dte = Math.max(st.Ts - 100, 1.01), q = this.model.q(dte), { X, Y } = this.mc;
      this.mcDot.setAttribute('transform', `translate(${X(Math.min(dte, 1000)).toFixed(1)} ${Y(clamp(q, 1e3, 1e7)).toFixed(1)})`);
      this.mcDot.setAttribute('opacity', regime === 'none' ? 0.25 : 1);
      this.mcDot.style.setProperty('--c', R.color);
    }
  }
  _miniCurve() {
    const el = $('#mini-curve'); el.innerHTML = '';
    const m = this.model || modelFor({ D: 0.025, Csf: 0.0128, chfFactor: 1 });
    const w = 300, hh = 172, pl = 34, pb = 24, pt = 22, pr = 10;
    const X = v => pl + Math.log10(v) / 3 * (w - pl - pr), Y = v => hh - pb - (Math.log10(v) - 3) / 4 * (hh - pb - pt);
    this.mc = { X, Y };
    [[1, m.dteONB, 'nc'], [m.dteONB, m.dteCHF, 'nb'], [m.dteCHF, m.dteLeid, 'tb'], [m.dteLeid, 1000, 'fb']].forEach(([a, b, k]) =>
      svg('rect', { x: X(a), y: pt, width: X(b) - X(a), height: hh - pb - pt, fill: REGIMES[k].color, opacity: .13 }, el));
    for (let e = 0; e <= 3; e++) { const t = svg('text', { x: X(10 ** e), y: hh - 8, fill: '#6f8796', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace' }, el); t.textContent = ['1', '10', '100', '1000'][e]; }
    let d = ''; for (let i = 0; i <= 160; i++) { const v = 10 ** (i / 160 * 3); d += (i ? 'L' : 'M') + X(v).toFixed(1) + ',' + Y(clamp(m.q(v), 1e3, 1e7)).toFixed(1); }
    svg('path', { d, fill: 'none', stroke: '#dfe8f0', 'stroke-width': 1.8, opacity: .9 }, el);
    if (this.s) for (const r of this.s.readings.filter(r => r.ok)) {
      const x = Math.max(r.student.dTe, 1.01), q = r.student.q * 1000;
      svg('circle', { cx: X(x), cy: Y(clamp(q, 1e3, 1e7)), r: 3.2, fill: '#ffd24a', stroke: '#061019', 'stroke-width': 1 }, el);
    }
    const t1 = svg('text', { x: w - pr, y: 13, fill: '#8ea9b8', 'font-size': 11, 'text-anchor': 'end' }, el); t1.textContent = 'موقعك على منحنى الغليان';
    const t2 = svg('text', { x: pl - 4, y: 13, fill: '#6f8796', 'font-size': 10, 'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace' }, el); t2.textContent = 'q″';
    const t3 = svg('text', { x: w / 2 + 10, y: hh - 8, fill: '#6f8796', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace' }, el); t3.textContent = '';
    this.mcDot = svg('g', { class: 'mc-dot', transform: 'translate(-20 -20)' }, el);
    svg('circle', { r: 9, class: 'pulse' }, this.mcDot); svg('circle', { r: 5.5, class: 'core' }, this.mcDot);
  }
  _renderSpec() {
    const s = this.s, el = $('#spec');
    if (!s) { el.innerHTML = '<div class="empty">ابدأ جلسة لعرض مواصفات جهازك</div>'; return; }
    const badges = Object.entries(BADGES).map(([k, b]) => `<li class="${s.badges[k] ? 'got' : ''}" title="${b.desc}"><i>${b.icon}</i><span>${b.name}</span></li>`).join('');
    el.innerHTML = `<div class="spec-grid">
      <div><span>الطالب</span><b class="txt">${escapeHtml(s.name)}</b></div>
      <div><span>رمز الجلسة</span><b>${s.code}</b></div>
      <div><span>قطر سطح التسخين D</span><b>${(s.D * 100).toFixed(1)} cm</b></div>
      <div><span>مادة السطح</span><b class="txt">نحاس — Csf مجهول</b></div>
      <div><span>مقاومة السخان R</span><b>${s.R} Ω</b></div>
      <div><span>حرارة الغرفة</span><b>${s.Tamb} °C</b></div>
      <div><span>الضغط</span><b>1 atm</b></div>
      <div><span>دقة المزدوجات</span><b>±0.1 °C</b></div>
      <div><span>مستوى الماء المطلوب</span><b>${s.waterTarget} cm</b></div></div>
      <h5 class="spec-h">أوسمتك <span class="num">${Object.keys(s.badges).length}/${Object.keys(BADGES).length}</span></h5>
      <ul class="badges">${badges}</ul>`;
  }
  _renderSheet(newRow) {
    const t = $('#sheet'), s = this.s;
    if (!s || !s.readings.length) { t.innerHTML = '<tbody><tr><td class="empty-row">لا توجد قراءات بعد — ستظهر هنا مع حساباتك.</td></tr></tbody>'; return; }
    t.innerHTML = '<thead><tr><th>#</th><th>Ts</th><th>V</th><th>I</th><th>ΔTe</th><th>q″ <small>kW/m²</small></th><th>h</th></tr></thead>';
    const tb = h('tbody');
    s.readings.forEach((r, i) => {
      const st = r.student || {}, R = REGIMES[r.regime] || REGIMES.nb;
      const tr = h('tr', { class: (r.ok ? 'ok' : 'pending') + (newRow && i === s.readings.length - 1 ? ' new' : '') },
        h('td', {}, h('i', { class: 'rdot', style: `--c:${R.color}`, title: R.name }), r.n), h('td', {}, r.Ts.toFixed(1)), h('td', {}, r.V.toFixed(2)), h('td', {}, r.I.toFixed(3)),
        h('td', {}, r.ok ? fmt(st.dTe, 1) : '…'), h('td', {}, r.ok ? fmt(st.q, 1) : '…'), h('td', {}, r.ok ? fmt(st.h, 0) : '…'));
      if (!r.ok) { tr.title = 'اضغط لإكمال حساب هذه القراءة'; tr.onclick = () => { if (this.stepId === 'measure') { this._pane('step'); this._calcCard(r); } }; }
      tb.append(tr);
    });
    t.append(tb);
  }
}
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// a nudge button that repeats while held (pointer or keyboard auto-repeat)
function holdRepeat(btn, fn, every = 110) {
  let d = null, t = null;
  const stop = () => { clearTimeout(d); clearInterval(t); d = t = null; };
  btn.addEventListener('pointerdown', e => {
    if (e.button) return; e.preventDefault(); stop(); fn();
    d = setTimeout(() => { t = setInterval(fn, every); }, 380);
  });
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(ev => btn.addEventListener(ev, stop));
  btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
  btn.addEventListener('contextmenu', e => e.preventDefault());
  return btn;
}
