// The machine photos a `gear` job fetches (coach/gear-photos.js): which page is read, which
// picture on it is taken, what is kept, and that nothing private is ever asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { previewImageOf, pageFor, createGearPhotos, guardedGet, PHOTO_HASH_RE, looksLikeLogo, imageSize, photoShaped, pageMentions } from '../coach/gear-photos.js';

// A PNG header with its size, plus padding: enough for the sniff, the size and the minimum bytes.
const png = (w, h, fill = 1) => {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4, 'latin1'); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.alloc(400, fill)]);
};
const PNG = png(800, 600);
const PAGE = img => Buffer.from(`<meta property="og:image" content="${img}"><h1>Advanced pec deck fly NT-A-PFRD</h1>`);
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
    if (url === 'https://maker.example/p') return { status: 200, type: 'text/html; charset=utf-8', body: PAGE('/pec.png'), url };
    if (url === 'https://maker.example/pec.png') return { status: 200, type: 'image/png', body: PNG, url };
    return { status: 404, type: '', body: Buffer.alloc(0), url };
  };
  const g = createGearPhotos({ dir, get, log: quiet });
  const out = await g.attach({ candidates: [{ machine: { name: 'Pec deck', model: 'NT-A-PFRD', page: 'https://maker.example/p' } }, { machine: { name: 'Other' } }], sources: [] });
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

test('falls back to the Coach\'s own address, and fills in a page it found', async () => {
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

test('reads logo, banner and stand-in addresses as no photo', () => {
  for (const u of ['https://s.example/img/logo.png', 'https://s.example/common/og_default.jpg', 'https://s.example/web/upload/ci/main.png', 'https://s.example/a/banner_01.jpg', 'https://s.example/no-image.gif', 'https://s.example/kakao_share.png']) assert.equal(looksLikeLogo(u), true, u);
  for (const u of ['https://s.example/goods/NT-A-PFRD_1.jpg', 'https://s.example/product/pec-deck/main.webp', 'https://s.example/silicone-grip.jpg']) assert.equal(looksLikeLogo(u), false, u);
});

test('reads the size of a photo, and keeps only photo shapes', () => {
  assert.deepEqual(imageSize(png(800, 600)), { w: 800, h: 600 });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20]), Buffer.alloc(30)]);
  assert.deepEqual(imageSize(jpeg), { w: 800, h: 600 });
  assert.equal(photoShaped({ w: 800, h: 600 }), true);
  assert.equal(photoShaped({ w: 1200, h: 630 }), true);
  assert.equal(photoShaped({ w: 900, h: 200 }), false);   // a logo strip
  assert.equal(photoShaped({ w: 120, h: 120 }), false);   // an icon
  assert.equal(photoShaped(null), false);
});

test('a page counts only when it mentions the machine', () => {
  assert.equal(pageMentions('<h1>뉴텍 어드반스 펙덱 플라이</h1>', { name: '어드반스 펙덱 플라이' }), true);
  assert.equal(pageMentions('<p>model: NT A PFRD</p>', { name: 'x', model: 'NT-A-PFRD' }), true);
  assert.equal(pageMentions('<title>Smart Sports</title><script>var m="NT-A-PFRD"</script>', { name: 'Pec', model: 'NT-A-PFRD' }), false);
});

test('skips the site-wide share image, a page about something else, and a stock image two machines share', async () => {
  const dir = tmp();
  const pages = {
    'https://shop.example/': '<meta property="og:image" content="https://shop.example/share.jpg">',
    'https://shop.example/p1': '<meta property="og:image" content="https://shop.example/share.jpg"><h1>Pec deck NT-A-PFRD</h1>',
    'https://other.example/p2': '<meta property="og:image" content="https://other.example/x.png"><h1>Gym equipment</h1>',
    'https://third.example/a': '<meta property="og:image" content="https://cdn.example/same.png"><h1>Pec deck AB-1111</h1>',
    'https://third.example/b': '<meta property="og:image" content="https://cdn.example/same.png"><h1>Pec deck AB-2222</h1>'
  };
  const get = async url => pages[url] != null
    ? { status: 200, type: 'text/html', body: Buffer.from(pages[url]), url }
    : { status: 200, type: 'image/png', body: PNG, url };
  const g = createGearPhotos({ dir, get, log: quiet });
  const out = await g.attach({ candidates: [
    { machine: { name: 'Pec deck', model: 'NT-A-PFRD', page: 'https://shop.example/p1' } },
    { machine: { name: 'Pec deck', model: 'XY-9999', page: 'https://other.example/p2' } },
    { machine: { name: 'Pec deck', model: 'AB-1111', page: 'https://third.example/a' } },
    { machine: { name: 'Pec deck', model: 'AB-2222', page: 'https://third.example/b' } }
  ] });
  for (const c of out.candidates) assert.equal(c.machine.photo, undefined, c.machine.model);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('keeps no strip-shaped picture', async () => {
  const dir = tmp();
  const g = createGearPhotos({ dir, get: async url => ({ status: 200, type: 'image/png', body: png(900, 200), url }), log: quiet });
  const out = await g.attach({ candidates: [{ machine: { name: 'X', image: 'https://cdn.example/a.png' } }] });
  assert.equal(out.candidates[0].machine.photo, undefined);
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
