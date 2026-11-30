/* A photo for each machine the Coach researched (the `gear` job), fetched by this server.
 *
 * Web search answers carry pages, not image files, so the Coach rarely has a photo address to
 * give, and a maker's server often refuses to show its pictures on another site. So once a
 * research job is done, this server opens each candidate's product page itself, reads the photo
 * the page names for link previews (og:image, twitter:image, image_src), downloads it once and
 * keeps it under DATA_DIR/coach/gear-photos/<sha256>.<ext>. The card then shows it from here.
 *
 * Where the page comes from: the one the Coach named for that machine, otherwise one of the pages
 * it read (the job's sources) whose address or title carries the machine's model code.
 *
 * Many pages name a picture that is not the machine: the shop's logo, a banner, one share image
 * for the whole site. So a picture is only kept when
 *   - its address does not read like a logo, icon, banner or placeholder,
 *   - the page it came from mentions the machine (its model code, or its name),
 *   - it is not the picture the site's front page names too (the site-wide default),
 *   - it is a real photo size and shape (not tiny, not a long strip), and
 *   - no other machine in the same answer got the same picture.
 * A wrong photo can still slip through, so the card opens the page (or a photo search) on a tap.
 *
 * Outbound rules are the integrations' own (net-guard.js): https only, no private, loopback or
 * link-local address, judged in the connection's own lookup so DNS rebinding cannot step around
 * them, and again on every redirect. Each download is capped in size and time, and only a real
 * JPEG, PNG, WebP or GIF (sniffed from its bytes, media.js) is kept. Anything that goes wrong
 * leaves the machine without a photo: the card already shows a link in its place.
 *
 * The stored files are public product photos named by their own hash, so the route that serves
 * them asks for no session: an <img> on a paired phone cannot send one.
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import crypto from 'node:crypto';
import { outboundLookup, outboundUrlError } from '../net-guard.js';
import { sniffMedia } from '../media.js';

export const PHOTO_HASH_RE = /^[0-9a-f]{64}$/;
const PAGE_BYTES = 1024 * 1024;        // the head of a product page is enough
const IMAGE_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const MAX_FILES = 400;                 // oldest go first past this
const UA = 'Mozilla/5.0 (compatible; openGym machine research)';

/** GET over https with the guarded lookup, following a few redirects. Resolves { status, type, body, url } or rejects. */
export function guardedGet(raw, { maxBytes, accept = '*/*', timeoutMs = TIMEOUT_MS, agent } = {}) {
  const ag = agent || new https.Agent({ lookup: outboundLookup(), keepAlive: false });
  const go = (u, left) => new Promise((resolve, reject) => {
    const bad = outboundUrlError(u);
    if (bad) return reject(Object.assign(new Error(bad), { code: 'EBLOCKED' }));
    const req = https.request(u, { method: 'GET', agent: ag, timeout: timeoutMs, headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'ko,en;q=0.8' } }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (left <= 0) return reject(Object.assign(new Error('too many redirects'), { code: 'EREDIRECT' }));
        let next;
        try { next = new URL(res.headers.location, u).href; } catch { return reject(new Error('bad redirect')); }
        return go(next, left - 1).then(resolve, reject);
      }
      const chunks = [];
      let size = 0;
      res.on('data', c => {
        size += c.length;
        if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); res.destroy(); return; }
        chunks.push(c);
      });
      res.on('close', () => resolve({ status, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks).subarray(0, maxBytes), url: u }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
  return go(raw, MAX_REDIRECTS);
}

const ATTR = (tag, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
};
const unescapeHtml = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The photo a page names for link previews, as an absolute address, or null. */
export function previewImageOf(html, base) {
  const head = String(html || '').slice(0, PAGE_BYTES);
  const want = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  const found = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = (ATTR(tag, 'property') || ATTR(tag, 'name') || ATTR(tag, 'itemprop')).toLowerCase();
    const content = ATTR(tag, 'content');
    if (content && (want.includes(key) || key === 'image') && !found[key]) found[key] = content;
  }
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    if (/\bimage_src\b/i.test(ATTR(tag, 'rel')) && ATTR(tag, 'href') && !found.image_src) found.image_src = ATTR(tag, 'href');
  }
  const pick = [...want, 'image', 'image_src'].map(k => found[k]).find(Boolean);
  if (!pick) return null;
  try {
    const u = new URL(unescapeHtml(pick.trim()), base);
    return u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

// Addresses that name a logo, an icon or a stand-in rather than a product photo.
const NOT_A_PHOTO = /(^|[\/_.-])(logo|logos|favicon|icon|icons|sprite|banner|bnr|placeholder|no[-_]?image|noimg|default[-_]?(og|share|img|image|thumb)?|og[-_]?(default|image[-_]?default)|share[-_]?(img|image)|sns|kakao(talk)?|ci|bi)([\/_.-]|\d|$)/i;
export function looksLikeLogo(url) {
  try { return NOT_A_PHOTO.test(decodeURIComponent(new URL(url).pathname)); } catch { return true; }
}

/** Width and height of a PNG, JPEG, GIF or WebP from its bytes, or null. */
export function imageSize(b) {
  if (!Buffer.isBuffer(b) || b.length < 30) return null;
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}
// A product photo: big enough to see the machine, and no long strip (a logo or a banner).
export function photoShaped(size) {
  if (!size || !size.w || !size.h) return false;
  const r = size.w / size.h;
  return Math.min(size.w, size.h) >= 240 && r >= 0.5 && r <= 2;
}

const squash = s => String(s || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');

/** The page to read for one candidate: its own, or a source that carries its model code. */
export function pageFor(candidate, sources) {
  const m = candidate?.machine || {};
  if (m.page) return m.page;
  const model = squash(m.model);
  if (model.length < 4) return null;
  const hit = (Array.isArray(sources) ? sources : []).find(s => s && /^https:\/\//i.test(s.url || '') &&
    (squash(s.url).includes(model) || squash(s.title).includes(model)));
  return hit ? hit.url : null;
}

/** Whether a page is about this machine: it carries the model code, or the name. */
export function pageMentions(html, machine) {
  const text = squash(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '));
  const model = squash(machine?.model);
  if (model.length >= 4 && text.includes(model)) return true;
  const name = squash(machine?.name);
  return name.length >= 4 && text.includes(name);
}

/** The store: fetch and keep photos, and hand back a stored one. */
export function createGearPhotos({ dir, get = guardedGet, log = console } = {}) {
  const ensure = () => fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const prune = () => {
    try {
      const files = fs.readdirSync(dir).filter(f => /^[0-9a-f]{64}\.\w+$/.test(f))
        .map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => a.t - b.t);
      for (const { f } of files.slice(0, Math.max(0, files.length - MAX_FILES))) fs.rmSync(path.join(dir, f), { force: true });
    } catch { /* a prune that fails waits for the next save */ }
  };

  async function keepImage(url) {
    if (looksLikeLogo(url)) return null;
    const r = await get(url, { maxBytes: IMAGE_BYTES + 1, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' });
    if (r.status !== 200 || r.body.length > IMAGE_BYTES || r.body.length < 200) return null;
    const sn = sniffMedia(r.body.subarray(0, 64));
    if (!sn || sn.category !== 'still') return null;
    if (!photoShaped(imageSize(r.body))) return null;
    const hash = crypto.createHash('sha256').update(r.body).digest('hex');
    ensure();
    const file = path.join(dir, `${hash}.${sn.ext}`);
    if (!fs.existsSync(file)) {
      const tmp = file + '.' + crypto.randomBytes(4).toString('hex');
      fs.writeFileSync(tmp, r.body, { mode: 0o600 });
      fs.renameSync(tmp, file);
      prune();
    } else {
      const t = new Date(); fs.utimesSync(file, t, t);
    }
    return hash;
  }

  const readPage = async url => {
    const r = await get(url, { maxBytes: PAGE_BYTES, accept: 'text/html,application/xhtml+xml' });
    if (r.status !== 200 || !/html/i.test(r.type)) return null;
    return { html: r.body.toString('utf8'), url: r.url };
  };

  // The picture a site's front page names: the share image it puts on every page.
  const siteDefault = (cache, pageUrl) => {
    let origin;
    try { origin = new URL(pageUrl).origin; } catch { return Promise.resolve(null); }
    if (!cache.has(origin)) {
      cache.set(origin, readPage(origin + '/').then(p => (p ? previewImageOf(p.html, p.url) : null)).catch(() => null));
    }
    return cache.get(origin);
  };

  /** A stored photo for this candidate, as its hash, or null. Never throws. */
  async function photoFor(candidate, sources, cache = new Map()) {
    const m = candidate?.machine || {};
    const page = pageFor(candidate, sources);
    const keep = async url => {
      try { return url ? await keepImage(url) : null; }
      catch (e) { log.warn?.(`coach: machine photo not fetched (${e.code || e.message})`); return null; }
    };
    let hash = null;
    if (page) {
      try {
        const p = await readPage(page);
        if (p && pageMentions(p.html, m)) {
          const url = previewImageOf(p.html, p.url);
          if (url && url !== await siteDefault(cache, p.url)) hash = await keep(url);
        }
      } catch (e) {
        log.warn?.(`coach: product page not read (${e.code || e.message})`);
      }
    }
    if (!hash && m.image) hash = await keep(m.image);
    return hash ? { hash, ...(page ? { page } : {}) } : page ? { page } : null;
  }

  /** Every candidate of a gear answer with `photo` (a path on this server) and `page` filled in where found. */
  async function attach(proposal) {
    const list = Array.isArray(proposal?.candidates) ? proposal.candidates : [];
    const cache = new Map();
    const got = await Promise.all(list.map(c => photoFor(c, proposal.sources, cache)));
    // One picture for two different machines is a page's stock image, right for neither.
    const seen = new Map();
    for (const g of got) if (g?.hash) seen.set(g.hash, (seen.get(g.hash) || 0) + 1);
    for (const g of got) if (g?.hash && seen.get(g.hash) > 1) delete g.hash;
    return {
      ...proposal,
      candidates: list.map((c, i) => !got[i] ? c : {
        ...c,
        machine: {
          ...c.machine,
          ...(got[i].hash ? { photo: `/api/coach/gear/photo/${got[i].hash}` } : {}),
          ...(got[i].page && !c.machine?.page ? { page: got[i].page } : {})
        }
      })
    };
  }

  /** The stored file for a hash: { path, mime } or null. */
  function file(hash) {
    if (!PHOTO_HASH_RE.test(String(hash || ''))) return null;
    let names;
    try { names = fs.readdirSync(dir); } catch { return null; }
    const name = names.find(n => n.startsWith(hash + '.'));
    if (!name) return null;
    const ext = name.slice(65);
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[ext];
    return mime ? { path: path.join(dir, name), mime } : null;
  }

  return { photoFor, attach, file };
}
