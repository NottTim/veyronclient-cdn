// Veyron Cosmetics CDN (Node, no dependencies). public/ is the only copy of the files, catalog.full.json the only list.
//   node tools/build-index.mjs                 check everything and rewrite public/cosmetics/index.json
//   node tools/build-index.mjs <folder> [...]  add / update capes first; the folders can be anywhere, they stay out of the repo
//
// A cape folder is named like the cape id and holds: meta.json { id, type: "cape", name, public, price, rev, animation?: { frames, fps } },
// texture.png and optionally preview.png, model.geo.json, animation.png.
//
// Files are stored as public/cosmetics/<id>/<sha256>.<ext>: a changed file gets a new name, so nobody caches a stale version.
// Old files are never deleted here, the live API catalog may still point at them. catalog.full.json (ALL entries, read by the
// shop and loaded into the API) is not served by the CDN; public/cosmetics/index.json has the public entries only.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, extname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public', 'cosmetics');
const CATALOG = join(ROOT, 'catalog.full.json');
const CDN = 'https://cdn.veyronclient.net/';
const MAX_TEX = 256 * 1024;
const MAX_ANIM = 2 * 1024 * 1024;   // launcher + client accept 2 MB strips
const HD = [[64, 32], [128, 64], [256, 128], [512, 256]];   // allowed cape texture sizes (ratio 2:1)

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// minimal PNG reader: signature + IHDR width/height. Returns null if not a PNG.
function pngDims(buf) {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buf.length < 24 || sig.some((b, i) => buf[i] !== b)) return null;
    if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function die(msg) { console.error('build-index: ' + msg); process.exit(1); }

// Validates one cape folder, copies its files into public/ and returns its catalog entry. old = its current entry, if any.
function addCape(dir, old) {
    const id = basename(dir);
    if (!existsSync(join(dir, 'meta.json'))) die(`${dir}: no meta.json`);
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    if (!/^[a-zA-Z0-9_-]{1,96}$/.test(id) || meta.id !== id) die(`${id}/meta.json id "${meta.id}" != folder`);
    if (meta.type !== 'cape') die(`${id}: only type "cape"`);
    if (!existsSync(join(dir, 'texture.png'))) die(`${id}: no texture.png`);

    const files = [];   // written only when the whole cape is valid
    const emit = (file, validate) => {
        const buf = readFileSync(join(dir, file));
        const d = pngDims(buf);
        if (file.endsWith('.png') && !d) die(`${id}/${file}: not a PNG`);
        if (validate) validate(buf, d);
        const h = sha256(buf), name = h + extname(file);
        files.push([name, buf]);
        return { sha256: h, bytes: buf.length, url: `${CDN}cosmetics/${id}/${name}`, ...d };
    };

    const texture = emit('texture.png', (buf, d) => {
        if (buf.length > MAX_TEX) die(`${id}/texture.png: ${buf.length} bytes > 256 KB`);
        if (!HD.some(([w, h]) => d.w === w && d.h === h)) die(`${id}/texture.png: ${d.w}x${d.h} not an allowed cape size (64x32 or HD 2:1)`);
    });
    // name / public / price of a cape that is already listed are edited in catalog.full.json (shop), so those stay
    const entry = {
        id, type: 'cape', name: old?.name ?? meta.name, public: old?.public ?? !!meta.public, price: old?.price ?? meta.price ?? 0,
        rev: meta.rev ?? 1, texture,
    };
    if (existsSync(join(dir, 'preview.png'))) entry.preview = emit('preview.png');
    if (existsSync(join(dir, 'model.geo.json'))) entry.model = emit('model.geo.json');

    // animated capes: animation.png = the cape FRONT (texture (1,1), 10x16 units at the texture's scale) once per frame,
    // stacked top to bottom; meta.animation = { frames, fps }. The texture itself stays the still image (frame 1).
    if (existsSync(join(dir, 'animation.png'))) {
        const { frames, fps } = meta.animation ?? {};
        if (!Number.isInteger(frames) || frames < 2 || frames > 64) die(`${id}: meta.animation.frames must be 2..64`);
        if (!Number.isInteger(fps) || fps < 1 || fps > 30) die(`${id}: meta.animation.fps must be 1..30`);
        const fw = texture.w / 64 * 10, fh = texture.w / 64 * 16;
        entry.animation = emit('animation.png', (buf, d) => {
            if (buf.length > MAX_ANIM) die(`${id}/animation.png: ${buf.length} bytes > 2 MB`);
            if (d.w !== fw || d.h !== fh * frames) die(`${id}/animation.png: must be ${fw}x${fh * frames} (${frames} fronts of ${fw}x${fh})`);
        });
        Object.assign(entry.animation, { frames, fps });
    }

    mkdirSync(join(PUB, id), { recursive: true });
    for (const [name, buf] of files) writeFileSync(join(PUB, id, name), buf);
    return entry;
}

const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
const folders = process.argv.slice(2);
for (const folder of folders) {
    const dir = resolve(folder), i = catalog.cosmetics.findIndex((c) => c.id === basename(dir));
    const entry = addCape(dir, catalog.cosmetics[i]);
    if (i < 0) catalog.cosmetics.push(entry); else catalog.cosmetics[i] = entry;
    console.log(`  ${entry.id}: ${i < 0 ? 'added' : 'updated'} (${entry.public ? 'public' : 'private'}, price ${entry.price})`);
}

// every file the catalog names must exist with exactly these bytes, otherwise clients refuse it
const bad = [];
for (const c of catalog.cosmetics) for (const kind of ['texture', 'preview', 'model', 'animation']) {
    const f = c[kind];
    if (!f) continue;
    const path = f.url.startsWith(CDN) ? join(ROOT, 'public', f.url.slice(CDN.length)) : '';
    if (!path || !existsSync(path)) bad.push(`${c.id}: ${kind} is missing in public/`);
    else if (sha256(readFileSync(path)) !== f.sha256) bad.push(`${c.id}: ${kind} does not match its sha256`);
}
if (bad.length) die('\n  ' + bad.join('\n  '));

if (folders.length) { catalog.rev = Date.now(); writeFileSync(CATALOG, JSON.stringify(catalog, null, 2)); }
const list = catalog.cosmetics.filter((c) => c.public);
writeFileSync(join(PUB, 'index.json'), JSON.stringify({ rev: catalog.rev, cosmetics: list }, null, 2));
console.log(`build-index: ${catalog.cosmetics.length} cosmetics ok (${list.length} public in index.json)`);
