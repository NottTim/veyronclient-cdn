// Veyron Cosmetics CDN build (Node, no dependencies).
//   node tools/build-index.mjs
// Reads cosmetics-src/<id>/meta.json + raw files, validates cape textures, writes content-addressed files to
// public/cosmetics/<id>/<sha256>.<ext>, the public catalog public/cosmetics/index.json (public entries only), and
// catalog.full.json at the repo root (ALL entries, incl. non-public - loaded into the API, never served publicly).
//
// Content addressing means a changed file gets a new name, so clients and the CDN never cache a stale version.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'cosmetics-src');
const PUB = join(ROOT, 'public', 'cosmetics');
const CDN = 'https://cdn.veyronclient.net';
const MAX_TEX = 256 * 1024;
const MAX_ANIM = 1024 * 1024;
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

if (!existsSync(SRC)) die('cosmetics-src/ not found');
if (existsSync(join(ROOT, 'public'))) rmSync(join(ROOT, 'public'), { recursive: true, force: true });
mkdirSync(PUB, { recursive: true });

const publicList = [], fullList = [];

for (const id of readdirSync(SRC).filter((d) => statSync(join(SRC, d)).isDirectory())) {
    const dir = join(SRC, id);
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    if (meta.id !== id) die(`${id}/meta.json id "${meta.id}" != folder`);
    // wings: the same 2:1 canvas as a cape, only its right strip x 46..64 (of 64) is used - the Veyron launcher's Cape Physics
    // pack draws the wings from there, the client paints that strip into the wearer's cape texture
    if (meta.type !== 'cape' && meta.type !== 'wings') die(`${id}: type must be "cape" or "wings"`);

    const outDir = join(PUB, id);
    mkdirSync(outDir, { recursive: true });

    // one addressable file: hash -> public/cosmetics/<id>/<hash><ext>, returns the entry
    const emit = (file, validate) => {
        const buf = readFileSync(join(dir, file));
        if (validate) validate(buf, file);
        const h = sha256(buf);
        const ext = extname(file);
        writeFileSync(join(outDir, h + ext), buf);
        const e = { sha256: h, bytes: buf.length, url: `${CDN}/cosmetics/${id}/${h}${ext}` };
        const d = pngDims(buf);
        if (d) { e.w = d.w; e.h = d.h; }
        return e;
    };

    const texture = emit('texture.png', (buf, f) => {
        if (buf.length > MAX_TEX) die(`${id}/${f}: ${buf.length} bytes > 256 KB`);
        const d = pngDims(buf);
        if (!d) die(`${id}/${f}: not a PNG`);
        if (!HD.some(([w, h]) => d.w === w && d.h === h)) die(`${id}/${f}: ${d.w}x${d.h} not an allowed size (64x32 or HD 2:1, like a cape)`);
    });
    const preview = existsSync(join(dir, 'preview.png')) ? emit('preview.png') : null;
    const model = existsSync(join(dir, 'model.geo.json')) ? emit('model.geo.json') : null;

    // animated capes: animation.png = the cape FRONT (texture (1,1), 10x16 units at the texture's scale) once per frame,
    // stacked top to bottom; meta.animation = { frames, fps }. The texture itself stays the still image (frame 1).
    let animation = null;
    if (existsSync(join(dir, 'animation.png'))) {
        if (meta.type !== 'cape') die(`${id}: only capes can be animated`);
        const a = meta.animation ?? {};
        if (!Number.isInteger(a.frames) || a.frames < 2 || a.frames > 64) die(`${id}: meta.animation.frames must be 2..64`);
        if (!Number.isInteger(a.fps) || a.fps < 1 || a.fps > 30) die(`${id}: meta.animation.fps must be 1..30`);
        const fw = texture.w / 64 * 10, fh = texture.w / 64 * 16;
        animation = emit('animation.png', (buf, f) => {
            if (buf.length > MAX_ANIM) die(`${id}/${f}: ${buf.length} bytes > 1 MB`);
            const d = pngDims(buf);
            if (!d || d.w !== fw || d.h !== fh * a.frames) die(`${id}/${f}: must be ${fw}x${fh * a.frames} (${a.frames} fronts of ${fw}x${fh})`);
        });
        animation.frames = a.frames;
        animation.fps = a.fps;
    }

    // catalog key "price" (renamed from price_eur on main, 3ba4f75); old meta.json files still say price_eur
    const entry = { id, type: meta.type, name: meta.name, public: !!meta.public, price: meta.price ?? meta.price_eur ?? 0, rev: meta.rev ?? 1, texture };
    if (preview) entry.preview = preview;
    if (model) entry.model = model;
    if (animation) entry.animation = animation;

    fullList.push(entry);
    if (entry.public) publicList.push(entry);   // public index: no is_public/price needed, it's all public here
    console.log(`  ${id}: texture ${texture.w}x${texture.h} ${texture.sha256.slice(0, 8)}…${animation ? `, ${animation.frames} frames @ ${animation.fps} fps` : ''} (${entry.public ? 'public' : 'private'})`);
}

writeFileSync(join(PUB, 'index.json'), JSON.stringify({ rev: Date.now(), cosmetics: publicList }, null, 2));
writeFileSync(join(ROOT, 'catalog.full.json'), JSON.stringify({ rev: Date.now(), cosmetics: fullList }, null, 2));
// serve the content-addressed files forever; they never change under a given name
writeFileSync(join(ROOT, 'public', '_headers'), '/cosmetics/*/*\n  Cache-Control: public, max-age=31536000, immutable\n');

console.log(`build-index: ${fullList.length} cosmetics (${publicList.length} public) -> public/cosmetics/, catalog.full.json`);
