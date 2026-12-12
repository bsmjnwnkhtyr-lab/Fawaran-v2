// =====================================================================
//  quiz.js — a short concept quiz, one question at a time
// =====================================================================
import { $, $$, toast, confetti } from './ui.js';
import { audio } from './audio.js';
import { saveSession } from './config.js';
import { STEPS } from './lab.js';

const Q = [
  ['إذا ضاعفنا فرق الحرارة ΔTe في الغليان النووي، يتضاعف الفيض الحراري q″ تقريباً:', ['مرتين', '4 مرات', '8 مرات', 'لا يتغير'], 2,
    'حسب Rohsenow: q″ ∝ ΔTe³، إذن 2³ = 8 مرات.'],
  ['معامل انتقال الحرارة h في الغليان النووي يتناسب مع:', ['ΔTe', 'ΔTe²', 'ΔTe³', '1/ΔTe'], 1, 'h = q″/ΔTe ∝ ΔTe³/ΔTe = ΔTe².'],
  ['ماذا يحدث لسطح سخان كهربائي (تحكم بالقدرة) عند تجاوز الفيض الحرج؟', ['تنخفض Ts', 'تبقى Ts ثابتة', 'تقفز Ts إلى الغليان الغشائي وقد يحترق السطح', 'يتوقف الغليان'], 2,
    'تغطي طبقة البخار السطح فينهار h وتقفز Ts مئات الدرجات (Burnout) — كما رأيت في تحدّي الفيض الحرج.'],
  ['الثابت Csf في معادلة Rohsenow يعتمد على:', ['الضغط فقط', 'نوع السطح والمائع وحالة السطح', 'قطر السخان', 'سرعة الماء'], 1,
    'Csf يمثل تركيبة السطح–المائع وخشونة السطح وعدد مواقع التنوّي.'],
  ['في النظام الانتقالي، زيادة ΔTe تؤدي إلى:', ['زيادة q″', 'نقصان q″', 'ثبات q″', 'بدء الحمل الطبيعي'], 1,
    'تغطية جزئية متزايدة بالبخار العازل تقلل الفيض حتى نقطة لايدنفروست.'],
  ['عند أي نقطة يبلغ الفيض الحراري أدنى قيمة له بين الغليان الانتقالي والغشائي؟', ['نقطة لايدنفروست', 'نقطة الفيض الحرج', 'بداية الغليان النووي', 'نقطة التشبع'], 0,
    'عند نقطة لايدنفروست يستقر غشاء البخار تماماً فيبلغ q″ أدنى قيمة له q″min.'],
  ['لماذا نحسب q″ = P/A في المختبر؟', ['لأن القدرة الكهربائية تتحول كلها حرارة تعبر السطح', 'لأن الجهد ثابت', 'لتقليل الخطأ في Ts', 'لأن A متغيرة'], 0,
    'بإهمال الفقد الجانبي، كل القدرة الكهربائية V·I تنتقل من السطح إلى الماء.'],
  ['ارتفاع Csf (مع ثبات ΔTe) يجعل الفيض الحراري:', ['أعلى', 'أقل', 'لا يتغير', 'سالباً'], 1, 'Csf في المقام ومرفوع للأس 3، فزيادته تقلل q″.'],
  ['لماذا لم تكن Tsat التي سجّلتها 100 °C تماماً؟', ['بسبب انحياز المزدوجة الحرارية ودقة القياس والضغط الجوي الفعلي', 'لأن الماء لم يغلِ', 'لأن السخان معطّل', 'لأن ΔTe سالب'], 0,
    'كل قياس حقيقي يحمل انحيازاً صغيراً؛ لذلك نحسب ΔTe من Tsat المقاسة بالجهاز نفسه فيُلغى الانحياز.'],
  ['أهمية الغليان النووي في الهندسة النفطية تظهر في:', ['مُعيدات الغليان في أبراج التقطير ومولدات البخار للحقن', 'ضخ النفط في الأنابيب فقط', 'قياس اللزوجة', 'حفر الآبار الضحلة'], 0,
    'مُعيدات الغليان ومولدات البخار (Steam flooding) تعمل في نظام الغليان النووي بعيداً عن الفيض الحرج.'],
];
const LETTERS = ['أ', 'ب', 'ج', 'د'];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let keyHandler = null;

export function renderQuiz(root, app) {
  const s = app.lab.s;
  let i = 0, score = 0, streak = 0, bestStreak = 0, locked = false;
  const log = [];
  root.innerHTML = `<h2>اختبر فهمك</h2><p class="lead">${Q.length} أسئلة قصيرة — تفسير فوري بعد كل إجابة. يمكنك الإجابة بالأرقام 1–4 من لوحة المفاتيح.</p><div id="qz"></div>`;
  const box = $('#qz', root);

  const show = () => {
    const [q, opts, , ] = Q[i], perm = shuffle([0, 1, 2, 3]);
    locked = false;
    box.innerHTML = `<div class="card quiz-shell">
      <div class="quiz-top"><span class="qcount num">${i + 1} / ${Q.length}</span>
        <div class="qbar" role="progressbar" aria-valuemin="0" aria-valuemax="${Q.length}" aria-valuenow="${i}"><span style="width:${i / Q.length * 100}%"></span></div>
        <span class="streak ${streak >= 2 ? 'hot' : ''}" title="إجابات صحيحة متتالية"><span aria-hidden="true">🔥</span><b>${streak}</b></span></div>
      <div class="quiz-q"><h4>${q}</h4>
        <div class="opts">${perm.map((j, k) => `<button class="opt" data-j="${j}"><i class="opt-k">${LETTERS[k]}</i><span>${opts[j]}</span></button>`).join('')}</div>
        <div class="why" role="status"></div></div>
      <div class="quiz-nav"></div></div>`;
    $$('.opt', box).forEach(b => b.onclick = () => answer(b));
    const first = $('.opt', box); first && first.focus({ preventScroll: true });
  };
  const answer = b => {
    if (locked) return; locked = true;
    const [, opts, ans, why] = Q[i], j = +b.dataset.j, ok = j === ans, d = $('.quiz-q', box);
    d.classList.add('answered');
    $$('.opt', box).forEach(o => { o.disabled = true; if (+o.dataset.j === ans) o.classList.add('right'); });
    if (ok) { score++; streak++; bestStreak = Math.max(bestStreak, streak); audio.ok(); if (streak >= 3) audio.chime(); }
    else { b.classList.add('wrong'); streak = 0; audio.bad(); }
    log.push({ q: Q[i][0], mine: opts[j], right: opts[ans], ok, why });
    $('.why', box).innerHTML = `<b>${ok ? (streak >= 3 ? `صحيح — ${streak} إجابات متتالية!` : 'صحيح!') : 'ليس تماماً.'}</b> ${why}`;
    const st = $('.streak', box); st.querySelector('b').textContent = streak; st.classList.toggle('hot', streak >= 2);
    $('.qbar span', box).style.width = (i + 1) / Q.length * 100 + '%';
    const last = i === Q.length - 1;
    const nx = document.createElement('button'); nx.className = 'btn primary'; nx.textContent = last ? 'عرض النتيجة' : 'السؤال التالي';
    nx.onclick = () => { if (last) finish(); else { i++; show(); } };
    $('.quiz-nav', box).append(nx); nx.focus({ preventScroll: true });
  };
  const finish = () => {
    const pct = Math.round(score / Q.length * 100);
    box.innerHTML = `<div class="card quiz-result">
      <div class="score-ring" style="--p:${score / Q.length}"><b>${score}/${Q.length}</b><small>${pct}%</small></div>
      <div><h4>${pct >= 90 ? 'ممتاز! فهمك للغليان متين.' : pct >= 75 ? 'أحسنت — فهم جيد جداً.' : 'جيد — راجع النظرية ثم أعد المحاولة.'}</h4>
        <p>أطول سلسلة إجابات صحيحة: <b class="num">${bestStreak}</b>.</p>
        <div class="noprint" style="margin-top:12px"><button class="btn" id="qz-again">إعادة الاختبار</button>
          ${pct < 75 ? '<button class="btn ghost" data-go="theory">مراجعة النظرية</button>' : ''}
          ${s ? '<button class="btn primary" data-go="cert">عرض الشهادة</button>' : ''}</div></div></div>
      <ol class="review">${log.map(r => `<li class="${r.ok ? 'ok' : 'bad'}"><b>${r.q}</b>
        <span>${r.ok ? 'إجابتك صحيحة: ' + r.mine : `إجابتك: ${r.mine} — الصحيح: ${r.right}`}</span><em>${r.why}</em></li>`).join('')}</ol>`;
    $('#qz-again', box).onclick = () => renderQuiz(root, app);
    if (pct >= 75) confetti(90);
    if (s) {
      s.quiz = Math.max(s.quiz || 0, pct);
      if (STEPS[s.step]?.id === 'quiz') s.step++;
      saveSession(s); toast(`نتيجتك ${pct}% حُفظت في جلستك`, 'ok');
      if (pct >= 75) app.lab.award('quiz');
    }
  };
  // number keys pick an option, Enter moves on
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = e => {
    if (app.view !== 'quiz' || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, select, .calc')) return;
    const k = '1234'.indexOf(e.key), opts = $$('.opt', box);
    if (k >= 0 && opts[k] && !locked) { e.preventDefault(); answer(opts[k]); }
  };
  document.addEventListener('keydown', keyHandler);
  show();
}
