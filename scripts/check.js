#!/usr/bin/env node
// Static checks run by CI (no dependencies): node scripts/check.js
// - manifest.json is valid and every file it references exists
// - every __MSG_x__ used in the manifest exists in the default locale
// - every locale is valid JSON with well-formed entries
// - missing locale keys are reported as warnings (Chrome falls back to the default locale), except the
//   interface strings, which only exist in the languages the UI is translated into (UI_LOCALES)
// - every i18n key used by options.html / options.js / content.js exists in the default locale and in UI_LOCALES
// - every JS file parses
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const UI_LOCALES = ["ru", "pt_BR", "pt_PT"];
const errors = [];
const warnings = [];
const err = m => errors.push(m);

function readJson(rel) {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); }
    catch (e) { err(`${rel}: ${e.message}`); return null; }
}
const exists = rel => fs.existsSync(path.join(ROOT, rel));

// --- manifest ---
const manifest = readJson("manifest.json");
if (manifest) {
    if (manifest.manifest_version !== 3) err("manifest.json: manifest_version must be 3");
    if (!/^\d+(\.\d+){0,3}$/.test(manifest.version || "")) err(`manifest.json: invalid version "${manifest.version}"`);
    const refs = [
        manifest.options_page,
        manifest.background && manifest.background.service_worker,
        ...Object.values((manifest.action && manifest.action.default_icon) || {}),
        ...Object.values(manifest.icons || {}),
        ...(manifest.content_scripts || []).flatMap(c => [...(c.js || []), ...(c.css || [])]),
        manifest.action && manifest.action.default_popup,
    ].filter(Boolean);
    for (const f of refs) if (!exists(f)) err(`manifest.json references a missing file: ${f}`);
}

// --- locales ---
const localesDir = path.join(ROOT, "_locales");
const defaultLocale = (manifest && manifest.default_locale) || "en";
const base = readJson(`_locales/${defaultLocale}/messages.json`);
if (base) {
    const baseKeys = Object.keys(base);
    const used = JSON.stringify(manifest || {}).match(/__MSG_(\w+)__/g) || [];
    for (const u of used) {
        const key = u.slice(6, -2);
        if (!base[key]) err(`manifest.json uses ${u}, missing from ${defaultLocale}`);
    }
    const manifestKeys = new Set(used.map(u => u.slice(6, -2)));
    // Keys referenced from the code must exist in the default locale
    const usedInCode = new Set();
    for (const rel of ["options.html", "options.js", "content.js", "search.js"]) {
        if (!exists(rel)) continue;
        const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
        for (const m of src.matchAll(/data-i18n(?:-\w+)?="(\w+)"|(?:\bt|getMessage)\('(\w+)'/g)) usedInCode.add(m[1] || m[2]);
    }
    for (const k of usedInCode) if (!base[k]) err(`i18n key "${k}" is used in the code but missing from ${defaultLocale}`);
    for (const loc of fs.readdirSync(localesDir).sort()) {
        const rel = `_locales/${loc}/messages.json`;
        if (!exists(rel)) { err(`${rel} is missing`); continue; }
        const msgs = readJson(rel);
        if (!msgs) continue;
        for (const [k, v] of Object.entries(msgs)) {
            if (!v || typeof v.message !== "string" || !v.message.trim()) err(`${rel}: "${k}" has no message`);
        }
        const required = UI_LOCALES.includes(loc) ? baseKeys : baseKeys.filter(k => manifestKeys.has(k));
        const missing = required.filter(k => !(k in msgs));
        const extra = Object.keys(msgs).filter(k => !(k in base));
        if (missing.length) warnings.push(`${rel}: ${missing.length} key(s) missing vs ${defaultLocale} (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", ..." : ""})`);
        if (extra.length) warnings.push(`${rel}: ${extra.length} key(s) not in ${defaultLocale} (${extra.slice(0, 5).join(", ")})`);
    }
}

// --- display languages: background.js list must match the options.html selector ---
if (exists("background.js") && exists("options.html")) {
    const bg = fs.readFileSync(path.join(ROOT, "background.js"), "utf8");
    const html = fs.readFileSync(path.join(ROOT, "options.html"), "utf8");
    const list = (bg.match(/SUPPORTED_LANGUAGES = \[([^\]]*)\]/) || [])[1];
    if (!list) err("background.js: SUPPORTED_LANGUAGES not found");
    else {
        const inJs = list.match(/'([a-z]{2,3}-[A-Z]{2})'/g).map(x => x.slice(1, -1)).sort();
        const sel = (html.match(/<select id="language"[\s\S]*?<\/select>/) || [""])[0];
        const inHtml = [...sel.matchAll(/option value="([^"]+)"/g)].map(m => m[1]).sort();
        if (JSON.stringify(inJs) !== JSON.stringify(inHtml)) err("background.js SUPPORTED_LANGUAGES and the options.html language selector differ");
    }
}

// --- JS syntax ---
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "lbxd-check-"));
for (const rel of ["background.js", "content.js", "search.js", "options.js", "scripts/build.js", "scripts/check.js", "proxy/worker.js"]) {
    if (!exists(rel)) continue;
    // Copy as .mjs for the ES-module worker, .js (CommonJS/script) for the rest
    const target = rel.startsWith("proxy/") ? path.join(tmp, "worker.mjs") : path.join(tmp, path.basename(rel));
    let src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    if (src.startsWith("#!")) src = "//" + src;
    fs.writeFileSync(target, src);
    try { execFileSync(process.execPath, ["--check", target], { stdio: "pipe" }); }
    catch (e) { err(`${rel}: syntax error\n${String(e.stderr).split("\n").slice(0, 6).join("\n")}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });

for (const w of warnings) console.log(`::warning::${w}`);
for (const e of errors) console.log(`::error::${e}`);
console.log(`${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
