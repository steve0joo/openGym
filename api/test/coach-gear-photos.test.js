// The machine photos a `gear` job fetches (coach/gear-photos.js): which page is read, which
// picture on it is taken, what is kept, and that nothing private is ever asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { previewImageOf, pageFor, createGearPhotos, guardedGet, PHOTO_HASH_RE } from '../coach/gear-photos.js';

// A real PNG header plus padding: enough for the sniff and the minimum size.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 1)]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gear-photos-'));
const quiet = { warn() {} };

test('reads the picture a page names for link previews, against the page address', () => {
  const html = `<head><meta name="description" content="x"><meta property="og:image" content="/img/pec.jpg?a=1&amp;b=2"></head>`;
  assert.equal(previewImageOf(html, 'https://maker.example/p/pec'), 'https://maker.example/img/pec.jpg?a=1&b=2');
  assert.equal(previewImageOf(`<meta content='https://cdn.example/a.png' name='twitter:image'>`, 'https://m.example/'), 'https://cdn.example/a.png');
  assert.equal(previewImageOf(`<link rel="image_src" href="https://cdn.example/b.webp">`, 'https://m.example/'), 'https://cdn.example/b.webp');
  // secure_url is preferred over a plain og:image
  assert.equal(previewImageOf(`<meta property="og:image" content="https://a.example/1.jpg"><meta property="og:image:secure_url" content="https://a.example/2.jpg">`, 'https://a.example/'), 'https://a.example/2.jpg');
});

test('takes no picture over plain http, and none from a page that names none', () => {
  assert.equal(previewImageOf(`<meta property="og:image" content="http://maker.example/a.jpg">`, 'https://maker.example/'), null);
  assert.equal(previewImageOf('<html><body><img src="/a.jpg"></body></html>', 'https://maker.example/'), null);
});

test('reads the machine\'s own page, or a source that carries its model code', () => {
  const sources = [{ url: 'https://reddit.com/r/gym/x', title: 'pec deck?' }, { url: 'https://newtech.example/product/nt-t-pfrd', title: 'Rear delt' }];
  assert.equal(pageFor({ machine: { page: 'https://maker.example/p' } }, sources), 'https://maker.example/p');
  assert.equal(pageFor({ machine: { model: 'NT-T-PFRD' } }, sources), 'https://newtech.example/product/nt-t-pfrd');
  assert.equal(pageFor({ machine: { model: 'R1' } }, sources), null);   // too short to match on
  assert.equal(pageFor({ machine: { name: 'Pec deck' } }, sources), null);
});

test('keeps the image under its hash, fills in photo and page, and serves it back', async () => {
  const dir = tmp();
  const calls = [];
  const get = async (url) => {
    calls.push(url);
    if (url === 'https://maker.example/p') return { status: 200, type: 'text/html; charset=utf-8', body: Buffer.from('<meta property="og:image" content="/pec.png">'), url };
    if (url === 'https://maker.example/pec.png') return { status: 200, type: 'image/png', body: PNG, url };
    return { status: 404, type: '', body: Buffer.alloc(0), url };
  };
  const g = createGearPhotos({ dir, get, log: quiet });
  const out = await g.attach({ candidates: [{ machine: { name: 'Pec deck', page: 'https://maker.example/p' } }, { machine: { name: 'Other' } }], sources: [] });
  const photo = out.candidates[0].machine.photo;
  assert.match(photo, /^\/api\/coach\/gear\/photo\/[0-9a-f]{64}$/);
  assert.equal(out.candidates[1].machine.photo, undefined);
  const hash = photo.split('/').pop();
  assert.ok(PHOTO_HASH_RE.test(hash));
  const f = g.file(hash);
  assert.equal(f.mime, 'image/png');
  assert.deepEqual(fs.readFileSync(f.path), PNG);
  assert.equal(g.file('../' + hash), null);
  assert.equal(g.file('b'.repeat(64)), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('tries the Coach\'s own address first, and fills in a page it found', async () => {
  const dir = tmp();
  const get = async (url) => url === 'https://cdn.example/a.png'
    ? { status: 200, type: 'image/png', body: PNG, url }
    : { status: 200, type: 'text/html', body: Buffer.from(''), url };
  const g = createGearPhotos({ dir, get, log: quiet });
  const out = await g.attach({ candidates: [{ machine: { name: 'Press', model: 'AB-1234', image: 'https://cdn.example/a.png' } }], sources: [{ url: 'https://maker.example/ab-1234', title: 'x' }] });
  assert.ok(out.candidates[0].machine.photo);
  assert.equal(out.candidates[0].machine.page, 'https://maker.example/ab-1234');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('keeps nothing that is not really an image, and never throws', async () => {
  const dir = tmp();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(400) + '</svg>');
  const gets = [
    async url => ({ status: 200, type: 'image/svg+xml', body: svg, url }),
    async url => ({ status: 403, type: 'image/png', body: PNG, url }),
    async () => { throw Object.assign(new Error('nope'), { code: 'ECONNRESET' }); }
  ];
  for (const get of gets) {
    const g = createGearPhotos({ dir, get, log: quiet });
    const out = await g.attach({ candidates: [{ machine: { name: 'X', image: 'https://cdn.example/a' } }] });
    assert.equal(out.candidates[0].machine.photo, undefined);
  }
  assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an answer with no candidates comes back as it was', async () => {
  const g = createGearPhotos({ dir: tmp(), get: async () => { throw new Error('not called'); }, log: quiet });
  assert.deepEqual(await g.attach({ request: { name: 'x' } }), { request: { name: 'x' }, candidates: [] });
});

test('asks for nothing private, plain http or a raw address', async () => {
  for (const u of ['http://maker.example/a.jpg', 'https://127.0.0.1/a.jpg', 'https://10.0.0.5/a', 'https://[::1]/a', 'https://user:pw@maker.example/a']) {
    await assert.rejects(guardedGet(u, { maxBytes: 100 }), `refused ${u}`);
  }
});
