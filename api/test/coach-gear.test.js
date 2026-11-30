/* Researching a machine (the `gear` job, core/gear.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanGearRequest, validateGear, GEAR_SCHEMA, MAX_GEAR_GRIPS } from '../coach/core/gear.js';
import { build, TASKS } from '../coach/core/payload.js';
import { buildPromptParts } from '../coach/core/prompt.js';
import { SCHEMAS } from '../coach/core/schemas.js';
import { waitingProposal } from '../coach/core/pending.js';
import { runPipeline } from '../coach/core/pipeline.js';

const CAND = (m = {}) => ({
  machine: { name: 'Shoulder press', brand: 'Arsenal', kind: 'plate-loaded', ...m },
  summary: 'A plate-loaded shoulder press.',
  confidence: 'medium',
  tags: [{ key: 'Loading', value: 'Plates' }],
  variants: [
    { grip: 'neutral', label: 'Shoulder press, neutral', bp: 'shoulders', muscles: [{ muscle: 'front-delts', weight: 0.9 }, { muscle: 'triceps', weight: 0.45 }], why: 'w' },
    { grip: 'overhand', label: 'Shoulder press, overhand', bp: 'shoulders', muscles: [{ muscle: 'front-delts', weight: 1 }, { muscle: 'side-delts', weight: 0.6 }], why: 'w' }
  ],
  cautions: ['Set the seat so the handles start at shoulder height.']
});
const ANSWER = { coach_contract: 1, candidates: [CAND()] };
const REQUEST = { name: 'Shoulder press', brand: 'Arsenal', grips: ['neutral', 'overhand'] };

test('the request is bounded and needs a name', () => {
  assert.equal(cleanGearRequest({ brand: 'x' }), null);
  assert.equal(cleanGearRequest('press'), null);
  const r = cleanGearRequest({ name: '  leg   press ', grips: ['a', 'A', 'b', 'c', 'd', 'e', 'f', 'g'], note: 'n'.repeat(900) });
  assert.equal(r.name, 'leg press');
  assert.deepEqual(r.grips, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, MAX_GEAR_GRIPS));
  assert.equal(r.note.length, 400);
});

test('the payload carries the machine and no training data', () => {
  const S = { workouts: [{ d: '2026-11-01', entries: [{ id: '0025', sets: [{ w: 100, r: 5, done: true }] }] }], bodyweight: [{ d: '2026-11-01', w: 76 }], routines: [{ id: 'r', name: 'A' }] };
  const p = build(S, { handle: 'h'.repeat(16), kind: 'gear', gear: REQUEST, web: true, lang: 'ko' });
  assert.ok(TASKS.includes('gear'));
  assert.equal(p.task, 'gear');
  assert.deepEqual(p.gear, REQUEST);
  assert.equal(p.meta.web, true);
  assert.equal(p.meta.lang, 'ko');
  for (const k of ['plan', 'window', 'bodyweight', 'library', 'muscles', 'records']) assert.equal(p[k], undefined, k);
});

test('it has its own prompt and schema', () => {
  const parts = buildPromptParts('gear', { task: 'gear' });
  assert.equal(parts.task, 'gear');
  assert.match(parts.system, /research a machine/i);
  assert.match(parts.system, /Reddit/);
  assert.equal(SCHEMAS.gear, GEAR_SCHEMA);
});

test('an answer becomes weights per grip, the strongest at 1', () => {
  const r = validateGear(ANSWER, REQUEST);
  assert.equal(r.ok, true);
  const [c] = r.proposal.candidates;
  assert.deepEqual(c.variants[0].weights, { 'front-delts': 1, triceps: 0.5 });
  assert.deepEqual(c.variants[1].weights, { 'front-delts': 1, 'side-delts': 0.6 });
  assert.equal(c.confidence, 'medium');
  assert.equal(c.machine.brand, 'Arsenal');
  assert.deepEqual(c.tags, [{ key: 'Loading', value: 'Plates' }]);
});

test('machines of the same name come back as candidates, a grip answered by one of them is enough', () => {
  const plate = { ...CAND({ name: 'Pec deck', kind: 'plate-loaded' }), variants: [CAND().variants[0]] };
  const stack = { ...CAND({ name: 'Pec deck', kind: 'selectorized' }), variants: [CAND().variants[1]] };
  const r = validateGear({ candidates: [plate, stack] }, REQUEST);
  assert.equal(r.ok, true);
  assert.equal(r.proposal.candidates.length, 2);
  const four = validateGear({ candidates: [CAND(), CAND(), CAND(), CAND()] }, REQUEST);
  assert.ok(four.errors.some(e => /at most 3 candidates/.test(e)));
});

test('a text over its ceiling goes back once, then is shortened at a word', () => {
  const long = { candidates: [{ ...CAND({ name: 'Newtech Advance line pec deck fly with reverse position NT-A-PFRD' }), summary: 'word '.repeat(40) }] };
  const first = validateGear(long, REQUEST);
  assert.equal(first.ok, false);
  assert.ok(first.errors.some(e => /machine\.name is longer than 40/.test(e)));
  assert.ok(first.errors.some(e => /summary is longer than 120/.test(e)));
  const second = validateGear(long, REQUEST, { repair: true });
  assert.equal(second.ok, true);
  const c = second.proposal.candidates[0];
  assert.ok(c.machine.name.length <= 40 && c.machine.name.endsWith('…'));
  assert.ok(c.summary.length <= 120);
  // and the next answer is judged strictly again
  assert.equal(validateGear(long, REQUEST).ok, false);
});

test('unknown muscles, a missing grip and bad confidence go back for repair', () => {
  const bad = { candidates: [{ ...CAND(), confidence: 'certain', variants: [{ grip: 'neutral', bp: 'shoulders', muscles: [{ muscle: 'pecs', weight: 1 }] }] }] };
  const r = validateGear(bad, REQUEST);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => /confidence/.test(e)));
  assert.ok(r.errors.some(e => /"pecs" is not one of/.test(e)));
  assert.ok(r.errors.some(e => /"overhand" and no candidate answers it/.test(e)));
});

test('the pipeline judges a gear answer and keeps the pages it read', async () => {
  const adapter = {
    spawns: false,
    invoke: async () => ({ code: 0, text: JSON.stringify(ANSWER), sources: [{ url: 'https://www.reddit.com/r/weightroom/a', title: 't' }] })
  };
  const r = await runPipeline({ adapter, cfg: {}, kind: 'gear', payload: { task: 'gear', gear: REQUEST } });
  assert.equal(r.ok, true);
  assert.equal(r.result.candidates[0].variants.length, 2);
  assert.equal(r.result.sources[0].url, 'https://www.reddit.com/r/weightroom/a');
});

test('a researched machine gives back the proposal it was asked beside', () => {
  const plan = { kind: 'create', id: 'p' };
  assert.equal(waitingProposal({ kind: 'gear', prev: plan }), plan);
});

test('a photo of the machine is kept only as an https address', () => {
  const answer = m => validateGear({ candidates: [CAND(m)] }, REQUEST).proposal.candidates[0].machine;
  assert.equal(answer({ image: 'https://maker.example/press.jpg', page: 'https://maker.example/press' }).image, 'https://maker.example/press.jpg');
  assert.equal(answer({ image: 'http://maker.example/press.jpg' }).image, undefined);
  assert.equal(answer({ image: 'javascript:alert(1)' }).image, undefined);
  assert.equal(answer({ image: 'https://user:pw@maker.example/a.jpg' }).image, undefined);
  assert.equal(answer({ image: 'not a url' }).image, undefined);
});

test('the prompt keeps the answer short and asks for a photo it saw', () => {
  const { system } = buildPromptParts('gear', { task: 'gear' });
  assert.match(system, /machine\.image/);
  assert.match(system, /never build or guess one/);
  assert.match(system, /one sentence/);
});

test('the fixture provider answers a research job in the shape the validator takes', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const cli = fileURLToPath(new URL('../coach/fixture-cli.mjs', import.meta.url));
  const payload = { task: 'gear', gear: REQUEST };
  const r = spawnSync(process.execPath, [cli], { input: 'Research it.\n```json\n' + JSON.stringify(payload) + '\n```\n', encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const v = validateGear(JSON.parse(r.stdout), REQUEST);
  assert.equal(v.ok, true, (v.errors || []).join('; '));
  assert.deepEqual(v.proposal.candidates[0].variants.map(x => x.grip), ['neutral', 'overhand']);
});
