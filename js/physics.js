// =====================================================================
//  physics.js — Pool-boiling engine (same equations as case01_pool_boiling.py)
//  Incropera et al., Fundamentals of Heat and Mass Transfer, 7th ed., Ch.10
// =====================================================================

export const W = {               // saturated water at 1 atm (Table A.6)
  g: 9.81, Tsat: 100.0, rhoL: 957.9, rhoV: 0.5955, hfg: 2257e3,
  sigma: 58.9e-3, muL: 279e-6, cpL: 4217, kL: 0.680, PrL: 1.76, beta: 750e-6,
};
export const SB = 5.67e-8;
export const CSF_BOOK = 0.0128;   // water – polished copper (Table 10.1)

// Rohsenow (Eq. 10.5)
export function qNucleate(dTe, Csf = CSF_BOOK, n = 1) {
  const t1 = W.muL * W.hfg;
  const t2 = Math.sqrt(W.g * (W.rhoL - W.rhoV) / W.sigma);
  const t3 = Math.pow(W.cpL * dTe / (Csf * W.hfg * Math.pow(W.PrL, n)), 3);
  return t1 * t2 * t3;
}
// the three terms separately (used by the step-by-step calculator)
export function rohsenowTerms(dTe, Csf = CSF_BOOK, n = 1) {
  const t1 = W.muL * W.hfg;
  const t2 = Math.sqrt(W.g * (W.rhoL - W.rhoV) / W.sigma);
  const inner = W.cpL * dTe / (Csf * W.hfg * Math.pow(W.PrL, n));
  return { t1, t2, inner, t3: inner ** 3, q: t1 * t2 * inner ** 3 };
}
// Zuber CHF (Eq. 10.7)
export function qMax(C = 0.149) {
  return C * W.hfg * W.rhoV * Math.pow(W.sigma * W.g * (W.rhoL - W.rhoV) / W.rhoV ** 2, 0.25);
}
// Zuber/Berenson minimum flux (Eq. 10.8)
export function qMin() {
  return 0.09 * W.rhoV * W.hfg * Math.pow(W.g * W.sigma * (W.rhoL - W.rhoV) / (W.rhoL + W.rhoV) ** 2, 0.25);
}
// free convection, upper face of heated horizontal disc (Eqs. 9.30/9.31)
export function qNatural(dT, D) {
  dT = Math.max(dT, 1e-6);
  const L = D / 4, nu = W.muL / W.rhoL, alpha = W.kL / (W.rhoL * W.cpL);
  const Ra = W.g * W.beta * dT * L ** 3 / (nu * alpha);
  const Nu = Ra < 1e7 ? 0.54 * Ra ** 0.25 : 0.15 * Math.cbrt(Ra);
  return Nu * W.kL / L * dT;
}
// vapour properties at film temperature (Table A.4), linear interpolation
const VT = [[380,.5863,2060,127.1e-7,.0246],[400,.5542,2014,134.4e-7,.0261],[450,.4902,1980,152.5e-7,.0299],
  [500,.4405,1985,170.4e-7,.0339],[550,.4005,1997,188.4e-7,.0379],[600,.3652,2026,206.7e-7,.0422],
  [650,.3380,2056,224.7e-7,.0464],[700,.3140,2085,242.6e-7,.0505],[750,.2931,2119,260.4e-7,.0549],
  [800,.2739,2152,278.6e-7,.0592],[850,.2579,2186,296.9e-7,.0637]];
function vap(TK) {
  if (TK <= VT[0][0]) return VT[0];
  for (let i = 1; i < VT.length; i++) if (TK <= VT[i][0]) {
    const a = VT[i - 1], b = VT[i], s = (TK - a[0]) / (b[0] - a[0]);
    return a.map((v, k) => v + s * (b[k] - v));
  }
  return VT[VT.length - 1];
}
// film boiling (Berenson + radiation)
export function qFilm(dT, eps = 0.05) {
  const Ts = W.Tsat + dT + 273.15, TsatK = W.Tsat + 273.15;
  const [, rho, cp, mu, k] = vap(0.5 * (Ts + TsatK));
  const Lc = Math.sqrt(W.sigma / (W.g * (W.rhoL - W.rhoV)));
  const hfgC = W.hfg + 0.8 * cp * dT;
  const hConv = 0.425 * Math.pow(k ** 3 * rho * W.g * (W.rhoL - rho) * hfgC / (mu * dT * Lc), 0.25);
  const hRad = eps * SB * (Ts ** 4 - TsatK ** 4) / dT;
  return (hConv + 0.75 * hRad) * dT;
}
export function bisect(f, a, b, n = 70) {
  let fa = f(a);
  for (let i = 0; i < n; i++) {
    const m = 0.5 * (a + b), fm = f(m);
    if (fa * fm <= 0) b = m; else { a = m; fa = fm; }
  }
  return 0.5 * (a + b);
}

// bubble dynamics
export const BUBBLE_D = 0.0208 * 45 * Math.sqrt(W.sigma / (W.g * (W.rhoL - W.rhoV)));          // Fritz, m
export const BUBBLE_F = 0.59 * Math.pow(W.sigma * W.g * (W.rhoL - W.rhoV) / W.rhoL ** 2, 0.25) / BUBBLE_D; // Hz
export const TAYLOR_L = 2 * Math.PI * Math.sqrt(3) * Math.sqrt(W.sigma / (W.g * (W.rhoL - W.rhoV)));   // m

// ---------------------------------------------------------------------
//  A complete boiling model for one apparatus (heater diameter D, surface Csf)
// ---------------------------------------------------------------------
export class BoilingModel {
  constructor(D = 0.1, Csf = CSF_BOOK, chfFactor = 1) {
    this.D = D; this.A = Math.PI * D * D / 4; this.Csf = Csf;
    this.qmax = qMax() * chfFactor; this.qmin = qMin();
    this.k1 = qNucleate(1, Csf);
    this.dteCHF = Math.cbrt(this.qmax / this.k1);
    this.dteONB = bisect(x => qNucleate(x, Csf) - qNatural(x, D), 0.3, this.dteCHF);
    this.dteLeid = bisect(x => qFilm(x) - this.qmin, 30, 600);
  }
  q(dT) {               // complete Nukiyama curve
    if (dT <= 0) return 0;
    if (dT < this.dteONB) return qNatural(dT, this.D);
    if (dT <= this.dteCHF) return qNucleate(dT, this.Csf);
    if (dT < this.dteLeid) {
      const s = Math.log(dT / this.dteCHF) / Math.log(this.dteLeid / this.dteCHF);
      return Math.exp(Math.log(this.qmax) + s * (Math.log(this.qmin) - Math.log(this.qmax)));
    }
    return qFilm(dT);
  }
  regime(dT) {
    if (dT < this.dteONB) return 'nc';
    if (dT <= this.dteCHF) return 'nb';
    if (dT < this.dteLeid) return 'tb';
    return 'fb';
  }
  dteFromQnucleate(q) {
    if (q <= 0) return 0;
    const d = Math.cbrt(q / this.k1);
    if (d >= this.dteONB) return d;
    return bisect(x => qNatural(x, this.D) - q, 1e-4, this.dteONB);
  }
  dteFromQfilm(q) {
    if (q <= qFilm(this.dteLeid)) return this.dteLeid;
    if (q >= qFilm(2500)) return 2500;
    return bisect(x => qFilm(x) - q, this.dteLeid, 2500);
  }
  siteDensity(q) { return q / (BUBBLE_F * Math.PI * BUBBLE_D ** 3 / 6 * W.rhoV * W.hfg); }
}

// Csf from one measured point (n = 1): inverse of Rohsenow
export function csfFromPoint(dTe, q) {
  const t1 = W.muL * W.hfg, t2 = Math.sqrt(W.g * (W.rhoL - W.rhoV) / W.sigma);
  return W.cpL * dTe / (W.hfg * W.PrL * Math.cbrt(q / (t1 * t2)));
}
// least-squares Csf in log space (slope fixed at 3)
export function fitCsf(points) {
  if (!points.length) return NaN;
  const logs = points.map(p => Math.log(csfFromPoint(p.dTe, p.q)));
  return Math.exp(logs.reduce((a, b) => a + b, 0) / logs.length);
}
// free power-law fit  q = a·dTe^m  (to show the student the exponent ≈ 3)
export function fitPowerLaw(points) {
  const n = points.length; if (n < 2) return { a: NaN, m: NaN, r2: NaN };
  const X = points.map(p => Math.log(p.dTe)), Y = points.map(p => Math.log(p.q));
  const mx = X.reduce((a, b) => a + b) / n, my = Y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (X[i] - mx) * (Y[i] - my); sxx += (X[i] - mx) ** 2; syy += (Y[i] - my) ** 2; }
  const m = sxy / sxx, a = Math.exp(my - m * mx);
  return { a, m, r2: (sxy * sxy) / (sxx * syy) };
}

// seeded random generator (each student gets a unique apparatus)
export function hashString(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
