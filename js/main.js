// =====================================================================
//  main.js — application shell: loader, router, layout, home page, tools
// =====================================================================
import { PROJECT, REGIMES } from './config.js';
import { $, $$, toast, icon } from './ui.js';
import { audio } from './audio.js';
import { BoilingModel, CSF_BOOK } from './physics.js';

const VIEWS = ['home', 'lab', 'theory', 'analysis', 'quiz', 'cert'];
const loaderFill = $('#loader-fill'), loaderMsg = $('#loader-msg');
const progress = (p, msg) => { loaderFill.style.width = p + '%'; if (msg) loaderMsg.textContent = msg; };
const QLABEL = { high: 'HD', medium: 'MD', low: 'SD' }, QNAME = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };

// retry images that failed to load (slow local servers drop the odd request)
document.querySelectorAll('img').forEach(img => {
  let n = 0; const retry = () => { if (n++ < 3) setTimeout(() => { img.src = img.getAttribute('src').split('?')[0] + '?r=' + n; }, 400 * n); };
  img.addEventListener('error', retry); if (img.complete && !img.naturalWidth) retry();
});
function bindIdentity() { $$('[data-bind]').forEach(el => { const v = PROJECT[el.dataset.bind]; if (v) el.textContent = v; }); }

/** position of an element ignoring CSS transforms (entrance animations must not skew the framing) */
function boxOf(el) {
  let x = 0, y = 0;
  for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
  return { left: x, top: y, right: x + el.offsetWidth, bottom: y + el.offsetHeight, w: el.offsetWidth, h: el.offsetHeight };
}

// ------------------------------------------------ home: the live strip
function liveStrip(scene) {
  const M = new BoilingModel(0.025, CSF_BOOK, 1), MAX = 150, LMAX = Math.log10(MAX);
  const svgEl = $('#lv-curve'), W = 220, H = 64, y0 = 3, y1 = Math.log10(M.qmax * 1.3);
  const X = d => Math.log10(Math.max(d, 1)) / LMAX * W, Y = q => H - 5 - (Math.log10(Math.max(q, 1e3)) - y0) / (y1 - y0) * (H - 12);
  let d = ''; for (let i = 0; i <= 120; i++) { const t = 10 ** (LMAX * i / 120); d += (i ? 'L' : 'M') + X(t).toFixed(1) + ' ' + Y(M.q(t)).toFixed(1); }
  svgEl.innerHTML = `<defs><linearGradient id="lvg" x1="0" x2="1"><stop offset="0" stop-color="${REGIMES.nc.color}"/><stop offset=".42" stop-color="${REGIMES.nb.color}"/>
    <stop offset=".7" stop-color="${REGIMES.tb.color}"/><stop offset="1" stop-color="${REGIMES.fb.color}"/></linearGradient></defs>
    <path d="${d}" fill="none" stroke="url(#lvg)" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/><circle id="lv-dot" r="4.5" fill="#fff"/>`;
  const dot = $('#lv-dot'), sl = $('#lv-slider'), e = { d: $('#lv-dte'), q: $('#lv-q'), h: $('#lv-h'), r: $('#lv-reg') };
  let dragging = false;
  const toDte = v => 10 ** (v / 1000 * LMAX), toV = dte => Math.round(Math.log10(Math.max(dte, 1)) / LMAX * 1000);
  sl.addEventListener('input', () => { dragging = true; scene.setDemoDte(toDte(+sl.value)); audio.unlock(); });
  sl.addEventListener('change', () => { dragging = false; });
  sl.addEventListener('pointerup', () => { dragging = false; });
  setInterval(() => {
    if (!document.body.classList.contains('view-home')) return;
    const th = scene.thermal, dte = Math.max(th.dte || 0, 0.5), q = M.q(dte), R = REGIMES[th.regime] || REGIMES.none;
    e.d.textContent = dte.toFixed(1); e.q.textContent = (q / 1000).toFixed(0); e.h.textContent = (q / dte / 1000).toFixed(1);
    e.r.textContent = R.name; e.r.style.setProperty('--c', R.color);
    dot.setAttribute('cx', X(dte).toFixed(1)); dot.setAttribute('cy', Y(q).toFixed(1)); dot.style.filter = `drop-shadow(0 0 5px ${R.color})`;
    if (!dragging && document.activeElement !== sl) sl.value = toV(scene.demoDte);
  }, 200);
}

async function boot() {
  bindIdentity();
  progress(10, 'تحميل الخطوط العربية');
  try { await Promise.race([Promise.all([document.fonts.load('700 40px "Reem Kufi"', 'مختبر'), document.fonts.load('700 40px "Plex Arabic"', 'كلية'), document.fonts.load('500 40px "Plex Arabic"', 'كلية'), document.fonts.load('700 40px Cairo', 'منحنى'), document.fonts.load('500 40px "JetBrains Mono"')]), new Promise(r => setTimeout(r, 2500))]); } catch (e) { /* fonts are optional */ }
  progress(30, 'تحميل المحرك ثلاثي الأبعاد');
  let LabScene, Lab;
  // a dropped request can leave a module import pending forever: reload (twice at most) if it stalls
  const stall = setTimeout(() => {
    const n = +(sessionStorage.getItem('fawaran-reload') || 0);
    if (n < 2) { sessionStorage.setItem('fawaran-reload', n + 1); location.reload(); }
    else progress(100, 'تعذّر تحميل بعض الملفات — أعد تحميل الصفحة');
  }, 25000);
  for (let attempt = 0; attempt < 3 && !Lab; attempt++) {
    try {
      ({ LabScene } = await import('./scene.js'));
      ({ Lab } = await import('./lab.js'));
      clearTimeout(stall); sessionStorage.removeItem('fawaran-reload');
    } catch (e) {
      console.error(e);
      if (attempt === 2) { clearTimeout(stall); progress(100, 'تعذّر تحميل المحرك: ' + e.message + ' — أعد تحميل الصفحة'); return; }
      await new Promise(r => setTimeout(r, 800));
    }
  }
  progress(55, 'بناء المختبر: الطاولة، الكأس، الموقد، وحدة التحكم');
  await new Promise(r => setTimeout(r, 30));
  let scene;
  try { scene = new LabScene($('#world')); }
  catch (e) {
    console.error(e);
    progress(100, 'المتصفح لا يدعم WebGL على هذا الجهاز. حدّث تعريف كرت الشاشة أو استخدم Chrome أو Edge.');
    return;
  }
  progress(68, 'تجهيز المؤثرات والظلال');
  try { scene.showcase(true); await scene.renderer.compileAsync(scene.scene, scene.camera); } catch (e) { /* older browsers */ }
  progress(85, 'تجهيز التجربة والمعادلات');
  const [{ renderTheory }, { renderAnalysis }, { renderQuiz }, { renderCert }] = await Promise.all([
    import('./theory.js'), import('./analysis.js'), import('./quiz.js'), import('./cert.js')]);

  const body = document.body;
  const app = {
    view: null, scene, free: null,
    go(v, push = true) {
      if (!VIEWS.includes(v)) v = 'home';
      const prev = this.view;
      if (prev === 'lab' && v !== 'lab') this.lab.leave();
      this.view = v;
      VIEWS.forEach(x => body.classList.toggle('view-' + x, x === v));
      $$('#nav button, .drawer-nav button').forEach(b => b.classList.toggle('active', b.dataset.go === v));
      this.drawer(false);
      if (v === 'home') { scene.showcase(true); scene.setMode('showcase'); }
      else if (v === 'lab') { scene.showcase(false); this.lab.enter(); }
      else scene.setMode('paused');
      if (v === 'theory') renderTheory($('#theory'), this);
      if (v === 'analysis') renderAnalysis($('#analysis'), this);
      if (v === 'quiz') renderQuiz($('#quiz'), this);
      if (v === 'cert') renderCert($('#cert'), this);
      const page = $('#view-' + v); if (page.classList.contains('page')) page.scrollTop = 0;
      if (push && location.hash !== '#' + v) history.pushState(null, '', '#' + v);
      if (prev && prev !== v) audio.click();
      this.layout(true);
      setTimeout(() => this.layout(), 760);      // after the panels' entrance
    },
    refresh() {
      if (this.view === 'analysis') renderAnalysis($('#analysis'), this);
      if (this.view === 'cert') renderCert($('#cert'), this);
    },
    /** the free rectangle between the panels: the 3-D view is framed inside it */
    layout(force) {
      cancelAnimationFrame(this._lr);
      this._lr = requestAnimationFrame(() => {
        const cw = $('#world').clientWidth || innerWidth, ch = $('#world').clientHeight || innerHeight;
        const top = $('.topbar').offsetHeight;
        let x0 = 0, y0 = top, x1 = cw, y1 = ch;
        const m = 10;
        if (this.view) for (const el of $$(`#view-${this.view} [data-edge]`)) {
          const edge = getComputedStyle(el).getPropertyValue('--edge').trim();
          if (!edge || edge === 'none' || !el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
          const r = boxOf(el); if (r.w < 2 || r.h < 2) continue;
          if (edge === 'left') x0 = Math.max(x0, r.right + m);
          else if (edge === 'right') x1 = Math.min(x1, r.left - m);
          else if (edge === 'top') y0 = Math.max(y0, r.bottom + m);
          else if (edge === 'bottom') y1 = Math.min(y1, r.top - m);
        }
        if (x1 - x0 < 140) { x0 = 0; x1 = cw; }
        if (y1 - y0 < 110) { y0 = top; y1 = ch; }
        const f = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, o = this.free;
        // small changes (a hint line in the step card) do not move the camera
        if (!force && o && Math.abs(o.x - f.x) < 4 && Math.abs(o.w - f.w) < 4 && Math.abs(o.y - f.y) < 4 && Math.abs(o.h - f.h) < 36) return;
        this.free = f;
        const st = body.style;
        st.setProperty('--fx', x0 + 'px'); st.setProperty('--fy', y0 + 'px'); st.setProperty('--fw', f.w + 'px'); st.setProperty('--fh', f.h + 'px');
        st.setProperty('--fr', (cw - x1) + 'px'); st.setProperty('--fb', (ch - y1) + 'px');
        scene.setFreeRect(f);
      });
    },
    toggleThermal(force) {
      const on = force ?? !scene.thermalView;
      scene.setThermalView(on);
      body.classList.toggle('thermal-on', on);
      $('#btn-thermal').classList.toggle('on', on); $('#btn-thermal').setAttribute('aria-pressed', String(on));
      $('#fab-thermal').classList.toggle('on', on);
      $('.drawer [data-act=thermal]').classList.toggle('on', on);
      toast(on ? 'الكاميرا الحرارية: اللون يمثّل درجة الحرارة' : 'عدت إلى العرض الطبيعي', 'info');
      audio.click(); legend();
    },
    setQuality(q, byUser) {
      if (scene.quality !== q) scene.setQuality(q);
      if (byUser) scene.lockQuality = true;
      body.classList.toggle('lowfx', q === 'low');
      const b = $('#btn-quality'); b.textContent = QLABEL[q]; b.dataset.tip = 'جودة العرض: ' + QNAME[q];
      $('#drawer-q').textContent = QLABEL[q];
    },
    cycleQuality() {
      const order = ['high', 'medium', 'low'], q = order[(order.indexOf(scene.quality) + 1) % 3];
      this.setQuality(q, true); toast('جودة العرض: ' + QNAME[q], 'info'); audio.click();
    },
    toggleSound() { audio.unlock(); audio.toggle(); syncSound(); audio.click(); },
    drawer(on) {
      body.classList.toggle('drawer-open', on);
      $('#drawer').setAttribute('aria-hidden', String(!on)); $('#btn-menu').setAttribute('aria-expanded', String(on));
      if (on) setTimeout(() => $('#drawer-x').focus(), 50);
    },
  };
  const syncSound = () => {
    const on = audio.enabled, b = $('#btn-sound');
    b.innerHTML = icon(on ? 'sound' : 'mute'); b.setAttribute('aria-pressed', String(on)); b.dataset.tip = on ? 'كتم الصوت' : 'تشغيل الصوت';
    $('.drawer [data-act=sound]').classList.toggle('on', on);
  };
  const legend = () => {
    if (!scene.thermalView) return;
    const [lo, hi] = scene.thermalRange; $('#tl-lo').textContent = Math.round(lo); $('#tl-hi').textContent = Math.round(hi);
  };
  setInterval(legend, 400);

  app.lab = new Lab(scene, app);
  window.app = app;   // handy for debugging in the console

  // navigation
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    e.preventDefault(); audio.unlock(); app.go(b.dataset.go);
  });
  window.addEventListener('popstate', () => app.go(location.hash.slice(1) || 'home', false));
  // tools & the mobile menu
  $('#btn-sound').onclick = () => app.toggleSound();
  $('#btn-thermal').onclick = () => app.toggleThermal();
  $('#btn-quality').onclick = () => app.cycleQuality();
  $('#btn-menu').onclick = () => app.drawer(true);
  $('#drawer-x').onclick = () => app.drawer(false);
  $('#scrim').onclick = () => app.drawer(false);
  $$('.drawer [data-act]').forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === 'thermal') app.toggleThermal(); else if (a === 'sound') app.toggleSound(); else app.cycleQuality();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('drawer-open')) app.drawer(false); });
  scene.onAutoQuality = (q, fps) => { app.setQuality(q); toast(`خُفّضت جودة العرض إلى «${QNAME[q]}» لتبقى الحركة سلسة (${fps.toFixed(0)} إطار/ث)`, 'warn'); };
  app.setQuality(scene.quality); syncSound();

  // keep the 3-D framing in step with the panels
  const ro = new ResizeObserver(() => app.layout());
  $$('[data-edge]').forEach(el => ro.observe(el));
  ro.observe($('.topbar'));
  addEventListener('resize', () => app.layout(true));
  addEventListener('orientationchange', () => setTimeout(() => app.layout(true), 300));
  document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

  liveStrip(scene);
  progress(100, 'جاهز!');
  setTimeout(() => $('#loader').classList.add('done'), 350);
  app.go(location.hash.slice(1) || 'home', false);
}
boot();
