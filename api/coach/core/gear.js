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

/**
 * Judge the answer. Returns { ok:true, proposal:{ summary, machine, confidence, variants, cautions } }
 * or { ok:false, errors } for the one repair round.
 *
 * Each variant's muscles become a weight map: the strongest muscle is 1 and the rest are scaled
 * against it, so "chest 0.9, triceps 0.45" and "chest 1, triceps 0.5" save the same thing.
 */
export function validateGear(data, request) {
  if (!isMap(data)) return fail(['the answer was not an object']);
  const errors = [];
  if (!isStr(data.summary)) errors.push('summary is required: two or three sentences on what this machine trains and how sure you are');
  const confidence = GEAR_CONFIDENCE.includes(data.confidence) ? data.confidence : null;
  if (!confidence) errors.push(`confidence must be one of ${GEAR_CONFIDENCE.join(', ')}`);
  const machine = isMap(data.machine) ? data.machine : {};
  const rawVariants = Array.isArray(data.variants) ? data.variants : [];
  if (!rawVariants.length) errors.push('variants must have at least one grip');
  if (rawVariants.length > MAX_GEAR_GRIPS) errors.push(`at most ${MAX_GEAR_GRIPS} variants`);
  const asked = (request?.grips || []).map(x => x.toLowerCase());
  const variants = [];
  rawVariants.slice(0, MAX_GEAR_GRIPS).forEach((v, i) => {
    const at = `variants[${i}]`;
    if (!isMap(v)) { errors.push(`${at} must be an object`); return; }
    const grip = clip(v.grip, 60);
    if (!grip) errors.push(`${at}.grip is required (the grip or handle position, in the lifter's words when they gave one)`);
    const bp = GEAR_BODY_PARTS.includes(v.bp) ? v.bp : null;
    if (!bp) errors.push(`${at}.bp must be one of ${GEAR_BODY_PARTS.join(', ')}`);
    const list = Array.isArray(v.muscles) ? v.muscles : [];
    const weights = {};
    list.forEach((m, j) => {
      const slug = isMap(m) && typeof m.muscle === 'string' ? m.muscle.trim().toLowerCase() : '';
      const w = isMap(m) ? Number(m.weight) : NaN;
      if (!GEAR_MUSCLES.includes(slug)) { errors.push(`${at}.muscles[${j}].muscle "${slug}" is not one of ${GEAR_MUSCLES.join(', ')}`); return; }
      if (!(w > 0 && w <= 1)) { errors.push(`${at}.muscles[${j}].weight must be above 0 and at most 1`); return; }
      weights[slug] = Math.max(weights[slug] || 0, w);
    });
    const slugs = Object.keys(weights);
    if (!slugs.length) errors.push(`${at}.muscles must name at least one muscle`);
    if (slugs.length > MAX_GEAR_MUSCLES) errors.push(`${at}.muscles: at most ${MAX_GEAR_MUSCLES}, keep the ones that do real work`);
    const top = Math.max(0, ...Object.values(weights));
    const scaled = Object.fromEntries(Object.entries(weights)
      .map(([k, w]) => [k, Math.round((w / top) * 20) / 20])
      .filter(([, w]) => w > 0)
      .sort((a, b) => b[1] - a[1] || GEAR_MUSCLES.indexOf(a[0]) - GEAR_MUSCLES.indexOf(b[0]))
      .slice(0, MAX_GEAR_MUSCLES));
    variants.push({ grip, label: clip(v.label, MAX_FIELD) || grip, bp, weights: scaled, why: clip(v.why, 600) });
  });
  // Every grip they asked about gets an answer; a missing one would be saved as nothing.
  const answered = variants.map(v => v.grip.toLowerCase());
  asked.filter(g => !answered.includes(g)).forEach(g => errors.push(`the lifter asked about the grip "${g}" and it has no variant; answer it, or say in its "why" that it is the same as another`));
  const dup = answered.find((g, i) => answered.indexOf(g) !== i);
  if (dup) errors.push(`the grip "${dup}" appears twice`);
  if (errors.length) return fail(errors);
  return {
    ok: true,
    proposal: {
      summary: clip(data.summary, 2000),
      machine: {
        name: clip(machine.name, MAX_FIELD) || request?.name || '',
        ...(clip(machine.brand, MAX_FIELD) || request?.brand ? { brand: clip(machine.brand, MAX_FIELD) || request.brand } : {}),
        ...(clip(machine.model, MAX_FIELD) || request?.model ? { model: clip(machine.model, MAX_FIELD) || request.model } : {}),
        ...(clip(machine.kind, 40) ? { kind: clip(machine.kind, 40) } : {}),
        ...(cleanImageUrl(machine.image) ? { image: cleanImageUrl(machine.image) } : {}),
        ...(cleanImageUrl(machine.page) ? { page: cleanImageUrl(machine.page) } : {})
      },
      confidence,
      variants,
      cautions: (Array.isArray(data.cautions) ? data.cautions : []).filter(isStr).map(x => clip(x, 400)).slice(0, 3),
      ...(request ? { request } : {})
    }
  };
}

const STR = { type: 'string' };
// Flat on purpose, like core/schemas.js: muscles are a list of pairs, not a map with free keys.
export const GEAR_SCHEMA = {
  type: 'object',
  properties: {
    coach_contract: { type: 'integer' },
    summary: STR,
    confidence: { type: 'string', enum: GEAR_CONFIDENCE },
    machine: { type: 'object', properties: { name: STR, brand: STR, model: STR, kind: STR, image: STR, page: STR } },
    variants: {
      type: 'array',
      items: {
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
      }
    },
    cautions: { type: 'array', items: STR }
  },
  required: ['coach_contract', 'summary', 'confidence', 'variants']
};
