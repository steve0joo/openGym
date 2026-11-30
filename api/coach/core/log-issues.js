/* Numbers in the log that probably do not mean what they say, for the Coach to point out.
 *
 * The usual one: a plate-loaded machine with two independent arms, logged one side at a time for
 * months and then as the total of both. Nothing got stronger, the number doubled, and every chart,
 * 1RM and progression step after it reads a jump that never happened. The reverse switch halves.
 *
 * This only finds them. It never changes the log: the lifter knows which reading is right, so the
 * Coach asks. Each issue names the day, the exercise and both numbers, so the question can be
 * specific ("on 2026-09-09 your chest press reads 99.8 kg, about twice the 55 kg you usually log").
 *
 * Cardio gets one check of its own: a speed nobody walks or rides at (a 10 that meant minutes,
 * written where seconds go).
 *
 * Pure and clock-free like the rest of core/: the workouts go in, a bounded list comes out.
 */
import { LIB_BY_ID } from './library.js';

const list = v => (Array.isArray(v) ? v : []);
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = v => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));
const r1 = n => Math.round(n * 10) / 10;
const isWarm = s => {
  const ph = typeof s?.phase === 'string' ? s.phase.trim().toLowerCase() : '';
  if (ph) return ph === 'warmup' || ph === 'warm-up' || ph === 'warm_up';
  return s?.warmup === true;
};

export const MAX_LOG_ISSUES = 12;
// The usual weight is the heaviest top set of the last few sessions of the same exercise inside
// eight weeks. The heaviest, not the median: a light day in between is ordinary, and a median
// pulled down by one made a real doubling read as 2.4 times "usual" and slip through.
const BASELINE = 3;
const WINDOW_DAYS = 56;
// A doubling is 1.7 to 2.3 times the usual (a switch rarely lands on exactly 2.0: the side
// logged before was often a little lighter, and plate maths rounds).
const DOUBLE = [1.7, 2.3];
// A halving has to hold: every recent session at 1.7 times this one or more, and the next
// session low too. One light day is a deload, not a change in how the machine is logged.
const HALF = 1 / 1.7;
// Faster than this (km/h) is not a walk, a stepmill or a stationary ride.
const MAX_SPEED = 40;
const DAY = 86400000;
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);

// The work sets' loads of one entry. A per-side set counts its heavier side.
function topOf(entry) {
  let top = 0;
  for (const s of list(entry?.sets)) {
    if (!isMap(s) || isWarm(s) || s.done === false) continue;
    const w = isMap(s.sides) ? Math.max(fin(s.sides.L?.w) || 0, fin(s.sides.R?.w) || 0) : fin(s.w);
    if (w > 0 && w < 2000 && w > top) top = w;
  }
  return top;
}

/** One issue's identity, for remembering that the lifter already answered it. */
export const issueKey = x => [x?.d, x?.exId, x?.kind].join('|');

/**
 * `{ d, exId, name, kind, value, usual }` for each number that looks wrong, newest first.
 * `kind`: 'double' (about twice the usual top weight), 'half' (about half, and it stayed there),
 * 'speed' (a cardio speed in km/h no one does). A light set inside a session is not flagged:
 * warm-ups and back-off sets at half the weight are ordinary training.
 * Assisted machines are skipped for the weight checks: there the number is help, not load.
 * `names` maps an exercise id to its display name (the person's own exercises), optional.
 * `seen` lists issues the lifter already answered, as issueKey() strings: those stay quiet.
 */
export function logIssues(workouts, names, seen) {
  const quiet = new Set(list(seen).filter(k => typeof k === 'string'));
  const nameOf = id => (isMap(names) && typeof names[id] === 'string' ? names[id] : LIB_BY_ID.get(id)?.n) || id;
  const days = list(workouts).filter(w => isMap(w) && typeof w.d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(w.d))
    .slice().sort((a, b) => (a.d === b.d ? (fin(a.start) || 0) - (fin(b.start) || 0) : a.d < b.d ? -1 : 1));
  const series = new Map();
  const out = [];
  for (const w of days) {
    const d = w.d.slice(0, 10);
    for (const en of list(w.entries)) {
      const id = typeof en?.id === 'string' ? en.id : '';
      if (!id) continue;
      const lib = LIB_BY_ID.get(id);
      if (lib?.bp === 'cardio') {
        for (const s of list(en.sets)) {
          const v = fin(s?.speed);
          if (v > MAX_SPEED) out.push({ d, exId: id, name: nameOf(id), kind: 'speed', value: r1(v) });
        }
        continue;
      }
      if (/assisted/i.test(lib?.n || '')) continue;
      const top = topOf(en);
      if (!top) continue;
      if (!series.has(id)) series.set(id, []);
      series.get(id).push({ d, top });
    }
  }
  for (const [id, pts] of series) {
    for (let i = 0; i < pts.length; i++) {
      const { d, top } = pts[i];
      const recent = pts.slice(Math.max(0, i - BASELINE), i).filter(p => daysBetween(p.d, d) <= WINDOW_DAYS).map(p => p.top);
      if (recent.length < 2) continue;
      const usual = Math.max(...recent);
      const ratio = top / usual;
      if (ratio >= DOUBLE[0] && ratio <= DOUBLE[1]) {
        out.push({ d, exId: id, name: nameOf(id), kind: 'double', value: r1(top), usual: r1(usual) });
        continue;
      }
      const next = pts[i + 1];
      if (recent.every(t => top <= t * HALF) && next && next.top <= Math.min(...recent) * HALF) {
        out.push({ d, exId: id, name: nameOf(id), kind: 'half', value: r1(top), usual: r1(Math.min(...recent)) });
      }
    }
  }
  return out.filter(x => !quiet.has(issueKey(x))).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)).slice(0, MAX_LOG_ISSUES);
}
