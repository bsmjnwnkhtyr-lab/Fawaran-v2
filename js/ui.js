// =====================================================================
//  ui.js — DOM helpers: icons, toasts, modal, numbers, confetti,
//  SVG charts and the pocket calculator
// =====================================================================
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ icons
const P = {
  lens: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8M8 10.5h5M10.5 8v5"/>',
  thermal: '<path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z"/><path d="M12 9v7"/>',
  recenter: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><circle cx="12" cy="12" r="2.2"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5v.01"/>',
  focus: '<path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/>',
  sound: '<path d="M4 10v4h3l5 4V6L7 10H4Z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 10v4h3l5 4V6L7 10H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  ff: '<path d="M4 6l8 6-8 6V6ZM12 6l8 6-8 6V6Z"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  steps: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  drop: '<path d="M12 3.5s6 6.4 6 10.6a6 6 0 0 1-12 0C6 9.9 12 3.5 12 3.5Z"/>',
  hd: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 9.5v5M10 9.5v5M7 12h3M13.5 9.5v5h1.6a2.5 2.5 0 0 0 0-5h-1.6Z"/>',
  play: '<path d="M8 5.5v13l10-6.5-10-6.5Z"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5"/>',
  medal: '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 3h7l-2 6.2M8.5 3l2 6.2"/><path d="m12 12 .9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 14.1l2-.3Z"/>',
  bolt: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
export const iconEl = (name, cls) => { const t = document.createElement('template'); t.innerHTML = icon(name, cls); return t.content.firstChild; };

// ----------------------------------------------------------------- toasts
export function toast(msg, kind = 'ok', ic) {
  const mark = ic ?? { ok: '✓', bad: '✕', warn: '!', info: 'i' }[kind] ?? '';
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, h('i', { class: 'toast-ic' }, mark), h('span', {}, msg));
  $('#toasts').append(t); setTimeout(() => t.remove(), 3600);
}
export function badgeToast(b) {
  const t = h('div', { class: 'toast badge', role: 'status' }, h('i', { class: 'medal' }, b.icon),
    h('span', {}, h('small', {}, 'وسام جديد'), h('b', {}, b.name), h('em', {}, b.desc)));
  $('#toasts').append(t); setTimeout(() => t.remove(), 5200);
}

// ------------------------------------------------------------------ modal
let modalKey = null;
export function modal(html, { onMount, dismiss = true, wide = false } = {}) {
  const m = $('#modal'), c = $('#modal-card');
  c.innerHTML = html; c.classList.toggle('wide', wide); m.classList.remove('hidden');
  const close = () => { m.classList.add('hidden'); document.removeEventListener('keydown', modalKey); };
  m.onclick = e => { if (dismiss && e.target === m) close(); };
  document.removeEventListener('keydown', modalKey);
  modalKey = e => { if (e.key === 'Escape' && dismiss) close(); };
  document.addEventListener('keydown', modalKey);
  onMount && onMount(c, close);
  const first = c.querySelector('input, button'); first && setTimeout(() => first.focus({ preventScroll: true }), 60);
  return close;
}

// ---------------------------------------------------------------- numbers
export const fmt = (v, d = 2) => (v == null || !isFinite(v)) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const sig = (v, s = 4) => (v == null || !isFinite(v)) ? '—' : Number(v.toPrecision(s)).toLocaleString('en-US', { maximumFractionDigits: 8 });
const AR = '٠١٢٣٤٥٦٧٨٩', FA = '۰۱۲۳۴۵۶۷۸۹', SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** reads what a student types: Arabic digits, ٫ decimal mark, 4.91×10⁻⁴, 4.91x10^-4, 4.91e-4 */
export function parseNum(str) {
  if (str == null) return NaN;
  let s = String(str).trim()
    .replace(/[٠-٩]/g, d => AR.indexOf(d)).replace(/[۰-۹]/g, d => FA.indexOf(d))
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, c => SUP.indexOf(c)).replace(/⁻/g, '-').replace(/⁺/g, '')
    .replace(/٫/g, '.').replace(/[,،٬\s]/g, '').replace(/[−–]/g, '-');
  s = s.replace(/[×xX*]10\^?/, 'e').replace(/^10\^/, '1e');
  return s === '' ? NaN : Number(s);
}
export function close(a, b, tol = 0.015) { return isFinite(a) && isFinite(b) && Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12); }
/** compact number for an input box */
export function numStr(v) {
  if (!isFinite(v)) return '';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-4 || a >= 1e9)) return v.toExponential(5).replace(/\.?0+e/, 'e');
  return String(+v.toPrecision(10));
}

// --------------------------------------------------------------- confetti
export function confetti(n = 110) {
  if (reducedMotion()) return;
  const cols = ['#ffd24a', '#ff8a1f', '#ff3b2f', '#4cc3ff', '#44e08a', '#eaf2f6'];
  for (let i = 0; i < n; i++) {
    const c = h('div', { class: 'confetti' });
    c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % cols.length];
    c.style.animationDuration = 2.4 + Math.random() * 2.4 + 's'; c.style.animationDelay = Math.random() * .5 + 's';
    c.style.borderRadius = Math.random() > .5 ? '50%' : '2px';
    document.body.append(c); setTimeout(() => c.remove(), 5800);
  }
}
export function countUp(el, to, dec = 0, dur = 1400, suffix = '') {
  const t0 = performance.now();
  const step = t => { const k = Math.min((t - t0) / dur, 1), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(to * e, dec) + suffix; if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
export function observeReveal(root) {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .1, root: root.closest('.page') });
  root.querySelectorAll('.reveal').forEach(el => io.observe(el));
}

// ------------------------------------------------------------- SVG charts
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.append(el); return el;
}
/** series = [{pts:[[x,y]], color, width, dash, dots, label, line}] ; legend: 'tr' | 'tl' | 'br' | 'bl' | false */
export function chart(el, { w = 760, h = 420, xlog = false, ylog = false, xr, yr, xlab = '', ylab = '', series = [], bands = [], marks = [], grid = true, animate = true, pad = [62, 22, 30, 58], legend = 'tl' }) {
  const cw = el.clientWidth || el.parentElement?.clientWidth || w;
  if (cw > 200 && cw < w) { h = Math.round(h * Math.max(cw, 400) / w); w = Math.max(cw, 400); }
  el.innerHTML = ''; el.setAttribute('viewBox', `0 0 ${w} ${h}`); el.style.direction = 'ltr';
  const [pl, pr, pt, pb] = pad, W = w - pl - pr, H = h - pt - pb;
  const tx = xlog ? v => Math.log10(v) : v => v, ty = ylog ? v => Math.log10(v) : v => v;
  const [x0, x1] = xr.map(tx), [y0, y1] = yr.map(ty);
  const X = v => pl + (tx(v) - x0) / (x1 - x0) * W, Y = v => pt + H - (ty(v) - y0) / (y1 - y0) * H;
  const g = svg('g', {}, el);
  for (const b of bands) svg('rect', { x: X(b.from), y: pt, width: Math.max(X(b.to) - X(b.from), 0), height: H, fill: b.color, opacity: b.opacity ?? .13 }, g);
  for (const b of bands) if (b.label && X(b.to) - X(b.from) > 34) { const t = svg('text', { x: (X(b.from) + X(b.to)) / 2, y: pt + 17, fill: b.color, 'font-size': 12.5, 'text-anchor': 'middle', 'font-weight': 700 }, g); t.textContent = b.label; }
  // ticks: majors are decades on log axes; short log ranges also get 2 and 5
  const ticks = (a, b, log) => {
    const major = [], minor = [];
    if (log) {
      const short = b - a < 1.7;
      for (let e = Math.floor(a) - 1; e <= Math.ceil(b); e++) for (let k = 1; k < 10; k++) {
        const v = k * 10 ** e, lv = Math.log10(v); if (lv < a - 1e-9 || lv > b + 1e-9) continue;
        if (k === 1 || (short && (k === 2 || k === 5))) major.push(v); else minor.push(v);
      }
    } else { const step = niceStep((b - a) / 6); for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) major.push(+v.toFixed(10)); }
    return { major, minor };
  };
  const xt = ticks(x0, x1, xlog), yt = ticks(y0, y1, ylog);
  if (grid) {
    for (const v of xt.minor) svg('line', { x1: X(v), x2: X(v), y1: pt, y2: pt + H, stroke: '#fff', 'stroke-opacity': .035 }, g);
    for (const v of yt.minor) svg('line', { y1: Y(v), y2: Y(v), x1: pl, x2: pl + W, stroke: '#fff', 'stroke-opacity': .035 }, g);
    for (const v of xt.major) svg('line', { x1: X(v), x2: X(v), y1: pt, y2: pt + H, stroke: '#fff', 'stroke-opacity': .08 }, g);
    for (const v of yt.major) svg('line', { y1: Y(v), y2: Y(v), x1: pl, x2: pl + W, stroke: '#fff', 'stroke-opacity': .08 }, g);
  }
  svg('rect', { x: pl, y: pt, width: W, height: H, fill: 'none', stroke: '#2c4659' }, g);
  const lab = (v, log) => log ? fmtLog(v) : (Math.abs(v) >= 1e4 ? (Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(2) + 'M' : +(v / 1e3).toFixed(1) + 'k') : String(+v.toFixed(3)));
  for (const v of xt.major) { const t = svg('text', { x: X(v), y: pt + H + 19, fill: '#8ea9b8', 'font-size': 12, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace' }, g); t.textContent = lab(v, xlog); }
  for (const v of yt.major) { const t = svg('text', { x: pl - 8, y: Y(v) + 4, fill: '#8ea9b8', 'font-size': 12, 'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace' }, g); t.textContent = lab(v, ylog); }
  const xl = svg('text', { x: pl + W / 2, y: h - 8, fill: '#c9d7e2', 'font-size': 13, 'text-anchor': 'middle', 'font-weight': 700 }, g); xl.textContent = xlab;
  const yl = svg('text', { x: 15, y: pt + H / 2, fill: '#c9d7e2', 'font-size': 13, 'text-anchor': 'middle', 'font-weight': 700, transform: `rotate(-90 15 ${pt + H / 2})` }, g); yl.textContent = ylab;
  const clip = 'c' + Math.random().toString(36).slice(2);
  const defs = svg('defs', {}, el); const cp = svg('clipPath', { id: clip }, defs); svg('rect', { x: pl, y: pt, width: W, height: H }, cp);
  const sg = svg('g', { 'clip-path': `url(#${clip})` }, el);
  const anim = animate && !reducedMotion();
  for (const s of series) {
    const pts = s.pts.filter(p => (!xlog || p[0] > 0) && (!ylog || p[1] > 0));
    if (s.line !== false && pts.length > 1) {
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
      const path = svg('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2.5, 'stroke-dasharray': s.dash || '', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, sg);
      if (anim && !s.dash) { const L = path.getTotalLength(); path.style.strokeDasharray = L; path.style.strokeDashoffset = L;
        path.getBoundingClientRect(); path.style.transition = 'stroke-dashoffset 1.5s cubic-bezier(.2,.8,.2,1)'; requestAnimationFrame(() => path.style.strokeDashoffset = 0); }
    }
    if (s.dots) pts.forEach((p, i) => { const c = svg('circle', { cx: X(p[0]), cy: Y(p[1]), r: s.r || 5, fill: s.color, stroke: '#061019', 'stroke-width': 1.5 }, sg);
      if (anim) { c.style.opacity = 0; c.style.transition = `opacity .4s ${0.25 + i * .05}s`; requestAnimationFrame(() => c.style.opacity = 1); } });
  }
  for (const m of marks) {
    svg('circle', { cx: X(m.x), cy: Y(m.y), r: m.r || 7, fill: m.color, stroke: '#fff', 'stroke-width': 2 }, el);
    if (m.label) { const t = svg('text', { x: X(m.x) + (m.dx ?? 10), y: Y(m.y) + (m.dy ?? -10), fill: m.color, 'font-size': 12.5, 'font-weight': 800, 'text-anchor': m.anchor || 'start' }, el); t.textContent = m.label; }
  }
  // legend in its own box, in the corner that the data leaves free
  const items = series.filter(s => s.label);
  if (legend && items.length) {
    const lg = svg('g', {}, el), rowH = 20, bw = Math.min(250, W * 0.55), bh = items.length * rowH + 12;
    const bx = legend.includes('l') ? pl + 10 : pl + W - bw - 10, by = legend.includes('t') ? pt + 10 : pt + H - bh - 10;
    svg('rect', { x: bx, y: by, width: bw, height: bh, rx: 8, fill: '#061019', 'fill-opacity': .82, stroke: '#2c4659' }, lg);
    items.forEach((s, i) => {
      const y = by + 16 + i * rowH;
      if (s.line !== false) svg('line', { x1: bx + 10, x2: bx + 32, y1: y, y2: y, stroke: s.color, 'stroke-width': 3, 'stroke-dasharray': s.dash || '' }, lg);
      if (s.dots) svg('circle', { cx: bx + 21, cy: y, r: 4.5, fill: s.color }, lg);
      const t = svg('text', { x: bx + 40, y: y + 4, fill: '#dfe8f0', 'font-size': 12 }, lg); t.textContent = s.label;
    });
  }
  return { X, Y };
}
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const pow10 = e => '10' + String(e).replace('-', '⁻').split('').map(c => SUPS[+c] ?? c).join('');
export function fmtLog(v) {
  const e = Math.floor(Math.log10(v) + 1e-9), m = Math.round(v / 10 ** e);
  if (e >= 0 && e <= 3) return String(Math.round(v));
  return m === 1 ? pow10(e) : `${m}·${pow10(e)}`;
}

// ------------------------------------------------------------- calculator
// a small, safe expression evaluator (no eval): + − × ÷ ^ ( ) √ π ANS and ×10ⁿ
let lastInput = null, ans = 0;
document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches('input.inp')) lastInput = e.target; });
function evaluate(src) {
  const s = src.replace(/\s/g, ''); let i = 0;
  const peek = () => s[i], eat = c => { if (s[i] === c) { i++; return true; } return false; };
  const num = () => { let j = i; while (/[0-9.]/.test(s[i] || '')) i++; if (j === i) throw 0; const v = parseFloat(s.slice(j, i)); if (!isFinite(v)) throw 0; return v; };
  const primary = () => {
    if (eat('(')) { const v = expr(); eat(')'); return v; }
    if (eat('π')) return Math.PI;
    if (s.startsWith('ANS', i)) { i += 3; return ans; }
    if (eat('√')) return Math.sqrt(unary());
    if (eat('∛')) return Math.cbrt(unary());
    return num();
  };
  const postfix = () => {
    let v = primary();
    for (;;) {
      if (eat('E')) { const neg = eat('-') || eat('−'); v *= 10 ** ((neg ? -1 : 1) * num()); }
      else if (eat('²')) v = v * v;
      else if (eat('³')) v = v * v * v;
      else break;
    }
    return v;
  };
  const unary = () => (eat('-') || eat('−')) ? -unary() : (eat('+') ? unary() : postfix());
  const power = () => { const b = unary(); return eat('^') ? Math.pow(b, power()) : b; };
  const term = () => {
    let v = power();
    for (;;) {
      if (eat('×') || eat('*')) v *= power();
      else if (eat('÷') || eat('/')) v /= power();
      else if (peek() && /[0-9(π√∛A]/.test(peek())) v *= power();     // implicit 2π, 3(4)
      else return v;
    }
  };
  const expr = () => { let v = term(); for (;;) { if (eat('+')) v += term(); else if (eat('-') || eat('−')) v -= term(); else return v; } };
  const v = expr(); if (i < s.length) throw 0; return v;
}
const KEYS = [['C', 'C', 'fn'], ['⌫', '⌫', 'fn'], ['(', '(', 'fn'], [')', ')', 'fn'], ['÷', '÷', 'op'],
  ['7', '7'], ['8', '8'], ['9', '9'], ['π', 'π', 'fn'], ['×', '×', 'op'],
  ['4', '4'], ['5', '5'], ['6', '6'], ['^', 'xʸ', 'fn'], ['−', '−', 'op'],
  ['1', '1'], ['2', '2'], ['3', '3'], ['√', '√', 'fn'], ['+', '+', 'op'],
  ['0', '0'], ['.', '.'], ['E', '×10ⁿ', 'fn'], ['ANS', 'ANS', 'fn'], ['=', '=', 'eq']];
export function calculator(force) {
  let el = $('#calc');
  if (el) { const open = force ?? !el.classList.contains('open'); el.classList.toggle('open', open); if (open) el.querySelector('.calc-screen').focus(); return open; }
  el = h('div', { id: 'calc', class: 'calc open', role: 'dialog', 'aria-label': 'آلة حاسبة' });
  el.innerHTML = `<div class="calc-head"><b>آلة حاسبة</b><button class="calc-x" aria-label="إغلاق">${icon('close')}</button></div>
    <div class="calc-screen" tabindex="0"><div class="calc-expr"></div><div class="calc-out">0</div></div>
    <div class="calc-keys">${KEYS.map(([k, l, c]) => `<button data-k="${k}" class="${c || ''}">${l}</button>`).join('')}</div>
    <button class="btn primary calc-ins">${icon('check')}أدخل الناتج في الحقل</button>`;
  document.body.append(el);
  let expr = '', out = 0, fresh = false;
  const ex = $('.calc-expr', el), ou = $('.calc-out', el);
  const show = () => { ex.textContent = expr.replace(/E/g, '×10^') || ' '; ou.textContent = numStr(out) || '0'; };
  const press = k => {
    if (k === 'C') { expr = ''; out = 0; }
    else if (k === '⌫') expr = expr.endsWith('ANS') ? expr.slice(0, -3) : expr.slice(0, -1);
    else if (k === '=') { if (!expr) return; try { out = evaluate(expr); ans = out; fresh = true; ou.classList.remove('err'); } catch (e) { ou.classList.add('err'); ou.textContent = 'خطأ في الصيغة'; return; } }
    else { if (fresh && /[0-9.π√(A]/.test(k[0])) expr = ''; fresh = false; expr += k; try { out = evaluate(expr); ou.classList.remove('err'); } catch (e) { /* incomplete */ } }
    show();
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('calc-x')) { el.classList.remove('open'); return; }
    if (b.classList.contains('calc-ins')) {
      if (!lastInput || !document.body.contains(lastInput)) { ou.textContent = 'اضغط أولاً على الحقل المطلوب'; return; }
      lastInput.value = numStr(out); lastInput.dispatchEvent(new Event('input', { bubbles: true })); lastInput.focus(); return;
    }
    if (b.dataset.k) press(b.dataset.k);
  });
  el.addEventListener('keydown', e => {
    const map = { '*': '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: '⌫', Escape: 'X' };
    const k = map[e.key] || e.key;
    if (k === 'X') { el.classList.remove('open'); return; }
    if (/^[0-9.+()^]$/.test(k) || ['×', '÷', '−', '=', '⌫'].includes(k)) { e.preventDefault(); press(k); }
    else if (k === 'e' || k === 'E') { e.preventDefault(); press('E'); }
  });
  show(); $('.calc-screen', el).focus();
  return true;
}
