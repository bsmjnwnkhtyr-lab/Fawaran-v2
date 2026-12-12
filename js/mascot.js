// =====================================================================
//  mascot.js — «فُقاعة», the lab companion: a vapour bubble with moods.
//  It perches on the step card, comments on what the student does and
//  tells a physics fact when tapped.
// =====================================================================
const MOUTH = {
  idle: 'M27 42.5 Q32 46 37 42.5',
  happy: 'M25.5 41 Q32 50 38.5 41 Z',
  oops: 'M26 44.5 Q29 41.8 32 44.5 Q35 47.2 38 44.5',
  hot: 'M27 44 Q32 41.2 37 44',
  shock: 'M29 44.5 a3 3.8 0 1 0 6 0 a3 3.8 0 1 0 -6 0',
  think: 'M28.5 43.5 L36 42.2',
};
export class Mascot {
  constructor(root) {
    this.root = root; this.mood = 'idle'; this.timer = 0;
    root.innerHTML = `
      <button class="mascot-btn" aria-label="فُقاعة — مساعدك في المختبر">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <defs><radialGradient id="mb-g" cx="38%" cy="30%" r="75%">
            <stop offset="0" stop-color="#f2fdff" stop-opacity=".97"/><stop offset=".42" stop-color="#8ddcff" stop-opacity=".62"/>
            <stop offset="1" stop-color="#2585c4" stop-opacity=".86"/></radialGradient></defs>
          <g class="mb-body">
            <circle class="mb-skin" cx="32" cy="34" r="26" fill="url(#mb-g)" stroke="#c8f2ff" stroke-width="1.6"/>
            <ellipse cx="21.5" cy="21.5" rx="7.5" ry="4.4" fill="#fff" opacity=".9" transform="rotate(-32 21.5 21.5)"/>
            <circle cx="45" cy="47" r="2.3" fill="#fff" opacity=".45"/>
            <g class="mb-eyes">
              <ellipse cx="25" cy="34" rx="3.3" ry="4.3" fill="#072436"/><ellipse cx="39" cy="34" rx="3.3" ry="4.3" fill="#072436"/>
              <circle cx="26.1" cy="32.4" r="1.2" fill="#fff"/><circle cx="40.1" cy="32.4" r="1.2" fill="#fff"/>
            </g>
            <ellipse cx="18.6" cy="41.5" rx="3.3" ry="2" fill="#ff6f86" opacity=".42"/><ellipse cx="45.4" cy="41.5" rx="3.3" ry="2" fill="#ff6f86" opacity=".42"/>
            <path class="mb-mouth" d="${MOUTH.idle}" stroke="#072436" stroke-width="2.2" fill="#072436" fill-opacity="0" stroke-linecap="round" stroke-linejoin="round"/>
            <path class="mb-sweat" d="M52 15 q3.6 5.8 0 8 q-3.6 -2.2 0 -8Z" fill="#a8e8ff"/>
          </g>
        </svg>
      </button>
      <div class="mascot-say" role="status" aria-live="polite"><span></span></div>`;
    this.btn = root.querySelector('.mascot-btn'); this.mouth = root.querySelector('.mb-mouth');
    this.bubble = root.querySelector('.mascot-say'); this.text = this.bubble.querySelector('span');
    this.btn.addEventListener('click', () => this.onTap && this.onTap());
    this.bubble.addEventListener('click', () => this.hide());
    const blink = () => { root.classList.add('blink'); setTimeout(() => root.classList.remove('blink'), 150); setTimeout(blink, 2600 + Math.random() * 3600); };
    setTimeout(blink, 2000);
  }
  setMood(m) {
    if (!MOUTH[m]) m = 'idle';
    this.root.classList.remove('m-' + this.mood); this.mood = m; this.root.classList.add('m-' + m);
    this.mouth.setAttribute('d', MOUTH[m]); this.mouth.setAttribute('fill-opacity', m === 'happy' || m === 'shock' ? 1 : 0);
  }
  say(text, mood = 'idle', ms) {
    clearTimeout(this.timer);
    this.text.textContent = text; this.setMood(mood);
    this.bubble.classList.remove('show'); void this.bubble.offsetWidth; this.bubble.classList.add('show');
    this.root.classList.remove('bounce'); void this.root.offsetWidth; this.root.classList.add('bounce');
    this.timer = setTimeout(() => this.hide(), ms || Math.min(9000, 2600 + text.length * 55));
  }
  hide() { clearTimeout(this.timer); this.bubble.classList.remove('show'); if (this.mood !== 'hot') this.setMood('idle'); }
}
