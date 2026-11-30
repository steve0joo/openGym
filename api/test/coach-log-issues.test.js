/* Numbers in the log the Coach should ask about (core/log-issues.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { logIssues, issueKey } from '../coach/core/log-issues.js';
import { build } from '../coach/core/payload.js';

const set = (w, r = 10) => ({ w, r, done: true });
const session = (d, id, ...ws) => ({ id: 'w' + d + id, d, entries: [{ id, sets: ws.map(w => set(w)) }] });
const CHEST = '0576'; // lever chest press

test('a machine logged one side at a time, then both: the doubling is flagged once', () => {
  const W = [
    session('2026-08-17', CHEST, 50, 55),
    session('2026-08-26', CHEST, 40.8, 40.8),
    session('2026-09-02', CHEST, 55, 50),
    session('2026-09-09', CHEST, 99.8, 86.2),
    session('2026-09-16', CHEST, 100, 100)
  ];
  const out = logIssues(W);
  assert.equal(out.length, 1);
  assert.deepEqual({ d: out[0].d, kind: out[0].kind, value: out[0].value, usual: out[0].usual }, { d: '2026-09-09', kind: 'double', value: 99.8, usual: 55 });
});

test('steady progress and one light day are not issues', () => {
  const W = [
    session('2026-08-01', CHEST, 40), session('2026-08-08', CHEST, 45), session('2026-08-15', CHEST, 50),
    session('2026-08-22', CHEST, 25), session('2026-08-29', CHEST, 52.5)
  ];
  assert.deepEqual(logIssues(W), []);
});

test('a halving counts only when it stays low', () => {
  const base = [session('2026-08-01', CHEST, 100), session('2026-08-08', CHEST, 100), session('2026-08-15', CHEST, 100)];
  assert.equal(logIssues([...base, session('2026-08-22', CHEST, 50), session('2026-08-29', CHEST, 50)])[0]?.kind, 'half');
  assert.deepEqual(logIssues([...base, session('2026-08-22', CHEST, 50), session('2026-08-29', CHEST, 100)]), []);
});

test('the usual weight comes from the last eight weeks only', () => {
  const W = [session('2026-02-01', CHEST, 20), session('2026-02-08', CHEST, 20), session('2026-07-01', CHEST, 40)];
  assert.deepEqual(logIssues(W), []);
});

test('an assisted machine is not checked, a cardio speed nobody does is', () => {
  const W = [
    session('2026-08-01', '0017', 28), session('2026-08-08', '0017', 28), session('2026-08-15', '0017', 60),
    { d: '2026-08-15', entries: [{ id: '3666', sets: [{ min: 0.2, speed: 201, done: true }] }] }
  ];
  const out = logIssues(W);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'speed');
});

test('an answered issue stays quiet', () => {
  const W = [session('2026-08-01', CHEST, 50), session('2026-08-08', CHEST, 50), session('2026-08-15', CHEST, 100)];
  const [issue] = logIssues(W);
  assert.deepEqual(logIssues(W, {}, [issueKey(issue)]), []);
});

test('the review payload carries the issues, a debrief only its own day', () => {
  const W = [session('2026-08-01', CHEST, 50), session('2026-08-08', CHEST, 50), session('2026-08-15', CHEST, 100), session('2026-08-22', CHEST, 100)];
  const S = { workouts: W, routines: [], week: {} };
  const now = Date.parse('2026-08-23T12:00:00Z');
  assert.equal(build(S, { handle: 'h'.repeat(16), kind: 'review', now }).logIssues?.[0]?.d, '2026-08-15');
  assert.equal(build(S, { handle: 'h'.repeat(16), kind: 'debrief', now, workoutId: W[3].id }).logIssues, undefined);
  assert.equal(build(S, { handle: 'h'.repeat(16), kind: 'debrief', now, workoutId: W[2].id }).logIssues?.length, 1);
});
