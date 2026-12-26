#!/usr/bin/env node
// Builds the chrome / edge / firefox packages into dist/ from the same code.
// Usage: node scripts/build.js [chrome|edge|firefox|all]   (no dependencies)
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const FILES = ["background.js", "content.js", "search.js", "options.js", "options.html", "style.css", "tmdb-logo.svg",
    "icon.png", "icon16.png", "icon48.png", "icon128.png", "_locales"];
const GECKO_ID = "letterboxd-localized@kuwagoo.github.io";

function manifestFor(target) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
    if (target === "firefox") {
        // Firefox MV3: no service worker, background declared as "scripts" (event page)
        m.background = { scripts: ["background.js"] };
        m.browser_specific_settings = {
            gecko: {
                id: GECKO_ID,
                strict_min_version: "142.0",
                data_collection_permissions: { required: ["none"], optional: ["technicalAndInteraction", "searchTerms"] }
            }
        };
    }
    return JSON.stringify(m, null, 2) + "\n";
}

function walk(rel) {
    const abs = path.join(ROOT, rel);
    if (fs.statSync(abs).isDirectory()) {
        return fs.readdirSync(abs).sort().flatMap(f => walk(path.join(rel, f)));
    }
    return [rel];
}

// --- minimal zip writer (deflate), to avoid depending on any external tool ---
const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return buf => { let c = 0xFFFFFFFF; for (const b of buf) c = t[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
})();

function zip(entries) { // entries: [{name, data: Buffer}]
    const locals = [], centrals = [];
    let offset = 0;
    for (const { name, data } of entries) {
        const nameBuf = Buffer.from(name.replace(/\\/g, "/"));
        const comp = zlib.deflateRawSync(data);
        const crc = CRC(data);
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6);
        lh.writeUInt16LE(8, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
        lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
        lh.writeUInt16LE(nameBuf.length, 26);
        locals.push(lh, nameBuf, comp);
        const ch = Buffer.alloc(46);
        ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
        ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14);
        ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
        ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
        centrals.push(ch, nameBuf);
        offset += lh.length + nameBuf.length + comp.length;
    }
    const cd = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cd, end]);
}

function build(target) {
    const manifest = manifestFor(target);
    const entries = [{ name: "manifest.json", data: Buffer.from(manifest) }];
    for (const rel of FILES.flatMap(walk)) entries.push({ name: rel, data: fs.readFileSync(path.join(ROOT, rel)) });
    fs.mkdirSync(DIST, { recursive: true });
    const out = path.join(DIST, `letterboxd-localized-${target}-${JSON.parse(manifest).version}.zip`);
    fs.writeFileSync(out, zip(entries));
    console.log(`✓ ${path.relative(ROOT, out)} (${entries.length} fichiers)`);
}

const arg = process.argv[2] || "all";
const targets = arg === "all" ? ["chrome", "edge", "firefox"] : [arg];
for (const t of targets) {
    if (!["chrome", "edge", "firefox"].includes(t)) { console.error("Cible inconnue : " + t); process.exit(1); }
    build(t);
}
