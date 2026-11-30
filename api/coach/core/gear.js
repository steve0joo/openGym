/* Researching a machine (the `gear` job): which muscles it loads, grip by grip.
 *
 * Two machines that move the same way do not load the same muscles: the path of the handles, the
 * seat, the cam and the grip all shift the work. The catalogue knows the movement, not the
 * machine in front of you. So the lifter names the machine (what it is, the brand and model if
 * they know them, the grips they use), the Coach looks it up and answers with a muscle share per
 * grip, the sources it read and how sure it is. Nothing is saved until the lifter has read it and
 * said yes (frontend/src/lib/gear.js turns the answer into exercises of their own).
 *
 * The payload carries the machine and nothing else: no plan, no history, no body data. A
 * question about a leg press does not need to know what anyone squats.
 *
 * Pure, like the rest of core/: the request goes in bounded, the answer comes out judged.
 */

// The muscles the body map draws (frontend/src/lib/muscles.js MUSCLES, same order). Kept here
// because the api image cannot import the frontend; test/coach-gear.test.js compares the two.
export const GEAR_MUSCLES = [
  'trapezius', 'front-delts', 'side-delts', 'rear-delts', 'chest', 'lats', 'upper-back', 'serratus',
  'biceps', 'triceps', 'forearm',
  'abs', 'obliques', 'lower-back',
  'gluteal', 'quadriceps', 'hamstring', 'adductors', 'hip-flexors',
  'calves', 'tibialis',
];
// The body parts an exercise of your own is filed under (the `exercise` action's list).
export const GEAR_BODY_PARTS = ['waist', 'back', 'chest', 'upper legs', 'upper arms', 'shoulders', 'lower arms', 'lower legs', 'neck', 'full body'];
export const GEAR_CONFIDENCE = ['high', 'medium', 'low'];
export const MAX_GEAR_GRIPS = 6;
export const MAX_GEAR_MUSCLES = 8;
const MAX_FIELD = 120;
const MAX_NOTE = 400;

const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = v => typeof v === 'string' && v.trim().length > 0;
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** The request as the payload carries it: the machine, bounded. Null when there is nothing to look up. */
export function cleanGearRequest(g) {
  if (!isMap(g)) return null;
  const name = clip(g.name, MAX_FIELD);
  if (!name) return null;
  const grips = (Array.isArray(g.grips) ? g.grips : [])
    .map(x => clip(x, 60)).filter(Boolean)
    .filter((x, i, a) => a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i)
    .slice(0, MAX_GEAR_GRIPS);
  const out = { name };
  const brand = clip(g.brand, MAX_FIELD);
  const model = clip(g.model, MAX_FIELD);
  const note = clip(g.note, MAX_NOTE);
  if (brand) out.brand = brand;
  if (model) out.model = model;
  if (grips.length) out.grips = grips;
  if (note) out.note = note;
  return out;
}

const fail = errors => ({ ok: false, errors });

// A picture of the machine, so the lifter can see it is the one they meant. Only an https address
// is kept, and nothing that looks like it carries a session (no credentials in the address). A
// wrong or dead link costs nothing: the card falls back to a placeholder when it fails to load.
export function cleanImageUrl(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s.length > 600) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  return u.href;
}

// The answer is read on a phone between sets: every text has a ceiling, and an answer over it
// goes back for the one repair round with the field named, rather than being cut mid-word.
export const GEAR_LIMITS = Object.freeze({ name: 40, summary: 120, label: 40, why: 140, tagKey: 16, tagValue: 24, caution: 140 });
export const MAX_GEAR_CANDIDATES = 3;
export const MAX_GEAR_TAGS = 4;

// On the repair round a text still over its ceiling is shortened here, at a word, rather than
// failing a job whose muscles were fine: the first round asks, the second takes what came.
let lenient = false;
const tooLong = (errors, at, v, n) => {
  if (!lenient && typeof v === 'string' && v.replace(/\s+/g, ' ').trim().length > n) errors.push(`${at} is longer than ${n} characters; say it shorter`);
};
const short = (v, n) => {
  const s = clip(v, 4000);
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const at = cut.lastIndexOf(' ');
  return (at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:·(]+$/, '') + '…';
};

// One machine of the answer, judged on its own: its name, picture, what tells it apart, how sure
// the Coach is, and the muscles per grip.
function judgeCandidate(c, at, errors) {
  if (!isMap(c)) { errors.push(`${at} must be an object`); return null; }
  const machine = isMap(c.machine) ? c.machine : {};
  if (!isStr(machine.name)) errors.push(`${at}.machine.name is required`);
  tooLong(errors, `${at}.machine.name`, machine.name, GEAR_LIMITS.name);
  if (!isStr(c.summary)) errors.push(`${at}.summary is required: one short sentence on what it is and what it trains`);
  tooLong(errors, `${at}.summary`, c.summary, GEAR_LIMITS.summary);
  const confidence = GEAR_CONFIDENCE.includes(c.confidence) ? c.confidence : null;
  if (!confidence) errors.push(`${at}.confidence must be one of ${GEAR_CONFIDENCE.join(', ')}`);
  const tags = (Array.isArray(c.tags) ? c.tags : []).slice(0, MAX_GEAR_TAGS).map((t, j) => {
    if (!isMap(t) || !isStr(t.key) || !isStr(t.value)) { errors.push(`${at}.tags[${j}] needs a key and a value`); return null; }
    tooLong(errors, `${at}.tags[${j}].key`, t.key, GEAR_LIMITS.tagKey);
    tooLong(errors, `${at}.tags[${j}].value`, t.value, GEAR_LIMITS.tagValue);
    return { key: short(t.key, GEAR_LIMITS.tagKey), value: short(t.value, GEAR_LIMITS.tagValue) };
  }).filter(Boolean);
  const rawVariants = Array.isArray(c.variants) ? c.variants : [];
  if (!rawVariants.length) errors.push(`${at}.variants must have at least one grip`);
  if (rawVariants.length > MAX_GEAR_GRIPS) errors.push(`${at}: at most ${MAX_GEAR_GRIPS} variants`);
  const variants = [];
  rawVariants.slice(0, MAX_GEAR_GRIPS).forEach((v, i) => {
    const vat = `${at}.variants[${i}]`;
    if (!isMap(v)) { errors.push(`${vat} must be an object`); return; }
    const grip = clip(v.grip, 60);
    if (!grip) errors.push(`${vat}.grip is required (the grip or handle position, in the lifter's words when they gave one)`);
    const bp = GEAR_BODY_PARTS.includes(v.bp) ? v.bp : null;
    if (!bp) errors.push(`${vat}.bp must be one of ${GEAR_BODY_PARTS.join(', ')}`);
    tooLong(errors, `${vat}.label`, v.label, GEAR_LIMITS.label);
    tooLong(errors, `${vat}.why`, v.why, GEAR_LIMITS.why);
    const weights = {};
    (Array.isArray(v.muscles) ? v.muscles : []).forEach((m, j) => {
      const slug = isMap(m) && typeof m.muscle === 'string' ? m.muscle.trim().toLowerCase() : '';
      const w = isMap(m) ? Number(m.weight) : NaN;
      if (!GEAR_MUSCLES.includes(slug)) { errors.push(`${vat}.muscles[${j}].muscle "${slug}" is not one of ${GEAR_MUSCLES.join(', ')}`); return; }
      if (!(w > 0 && w <= 1)) { errors.push(`${vat}.muscles[${j}].weight must be above 0 and at most 1`); return; }
      weights[slug] = Math.max(weights[slug] || 0, w);
    });
    const slugs = Object.keys(weights);
    if (!slugs.length) errors.push(`${vat}.muscles must name at least one muscle`);
    if (slugs.length > MAX_GEAR_MUSCLES) errors.push(`${vat}.muscles: at most ${MAX_GEAR_MUSCLES}, keep the ones that do real work`);
    const top = Math.max(0, ...Object.values(weights));
    const scaled = Object.fromEntries(Object.entries(weights)
      .map(([k, w]) => [k, Math.round((w / top) * 20) / 20])
      .filter(([, w]) => w > 0)
      .sort((a, b) => b[1] - a[1] || GEAR_MUSCLES.indexOf(a[0]) - GEAR_MUSCLES.indexOf(b[0]))
      .slice(0, MAX_GEAR_MUSCLES));
    variants.push({ grip, label: short(v.label, GEAR_LIMITS.label) || grip, bp, weights: scaled, why: short(v.why, GEAR_LIMITS.why) });
  });
  const grips = variants.map(v => v.grip.toLowerCase());
  const dup = grips.find((g, i) => grips.indexOf(g) !== i);
  if (dup) errors.push(`${at}: the grip "${dup}" appears twice`);
  const cautions = (Array.isArray(c.cautions) ? c.cautions : []).filter(isStr).slice(0, 2);
  cautions.forEach((x, j) => tooLong(errors, `${at}.cautions[${j}]`, x, GEAR_LIMITS.caution));
  return {
    machine: {
      name: short(machine.name, GEAR_LIMITS.name),
      ...(clip(machine.brand, MAX_FIELD) ? { brand: clip(machine.brand, MAX_FIELD) } : {}),
      ...(clip(machine.model, MAX_FIELD) ? { model: clip(machine.model, MAX_FIELD) } : {}),
      ...(clip(machine.kind, 40) ? { kind: clip(machine.kind, 40) } : {}),
      ...(cleanImageUrl(machine.image) ? { image: cleanImageUrl(machine.image) } : {}),
      ...(cleanImageUrl(machine.page) ? { page: cleanImageUrl(machine.page) } : {})
    },
    summary: short(c.summary, GEAR_LIMITS.summary),
    confidence,
    tags,
    variants,
    cautions: cautions.map(x => short(x, GEAR_LIMITS.caution))
  };
}

/**
 * Judge the answer: up to three machines that go by the name the lifter gave (one plate-loaded
 * and one on a stack are both "pec deck", and they do not work the same muscles), each with what
 * tells it apart and its muscles per grip. The lifter picks the one in their gym.
 *
 * Returns { ok:true, proposal:{ candidates, request? } } or { ok:false, errors } for the one
 * repair round. Each variant's muscles become a weight map with the strongest at 1, so "chest 0.9,
 * triceps 0.45" and "chest 1, triceps 0.5" save the same thing.
 */
export function validateGear(data, request, { repair = false } = {}) {
  if (!isMap(data)) return fail(['the answer was not an object']);
  lenient = !!repair;
  const errors = [];
  const raw = Array.isArray(data.candidates) ? data.candidates : [];
  if (!raw.length) errors.push('candidates must list at least one machine');
  if (raw.length > MAX_GEAR_CANDIDATES) errors.push(`at most ${MAX_GEAR_CANDIDATES} candidates; keep the likeliest`);
  const candidates = raw.slice(0, MAX_GEAR_CANDIDATES).map((c, i) => judgeCandidate(c, `candidates[${i}]`, errors)).filter(Boolean);
  // Every grip they asked about is answered by at least one machine. Not by every one: a
  // plate-loaded fly has no reverse position, and saying so is the right answer.
  const asked = (request?.grips || []).map(x => x.toLowerCase());
  const answered = new Set(candidates.flatMap(c => c.variants.map(v => v.grip.toLowerCase())));
  asked.filter(g => !answered.has(g)).forEach(g => errors.push(`the lifter asked about the grip "${g}" and no candidate answers it`));
  if (errors.length) return fail(errors);
  return { ok: true, proposal: { candidates, ...(request ? { request } : {}) } };
}

const STR = { type: 'string' };
// Flat on purpose, like core/schemas.js: muscles and tags are lists of pairs, not maps with free keys.
const VARIANT = {
  type: 'object',
  properties: {
    grip: STR,
    label: STR,
    bp: { type: 'string', enum: GEAR_BODY_PARTS },
    muscles: {
      type: 'array',
      items: { type: 'object', properties: { muscle: { type: 'string', enum: GEAR_MUSCLES }, weight: { type: 'number' } }, required: ['muscle', 'weight'] }
    },
    why: STR
  },
  required: ['grip', 'bp', 'muscles']
};
export const GEAR_SCHEMA = {
  type: 'object',
  properties: {
    coach_contract: { type: 'integer' },
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          machine: { type: 'object', properties: { name: STR, brand: STR, model: STR, kind: STR, image: STR, page: STR } },
          summary: STR,
          confidence: { type: 'string', enum: GEAR_CONFIDENCE },
          tags: { type: 'array', items: { type: 'object', properties: { key: STR, value: STR }, required: ['key', 'value'] } },
          variants: { type: 'array', items: VARIANT },
          cautions: { type: 'array', items: STR }
        },
        required: ['machine', 'summary', 'confidence', 'variants']
      }
    }
  },
  required: ['coach_contract', 'candidates']
};
