// PWA の設定ミス（バージョン不一致・キャッシュ漏れ・manifest の欠け）を検出する
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "../js/version.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(ROOT, p), "utf8");
const sw = read("sw.js");

function listFiles(dir, ext) {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name).split(path.sep).join("/")] : [],
  );
}

function shellFiles() {
  const block = sw.match(/const SHELL_FILES = \[([\s\S]*?)\];/)[1];
  return [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

test("sw.js の VERSION と js/version.js の APP_VERSION が同じ", () => {
  assert.equal(sw.match(/const VERSION = "([^"]+)"/)[1], APP_VERSION);
});

test("SHELL_FILES にアプリの全ファイルが入っていて、すべて実在する", () => {
  const listed = new Set(shellFiles());
  const required = ["index.html", "style.css", "app.js", "manifest.json", ...listFiles("js", ".js"), ...listFiles("icons", ".png")];
  for (const f of required) assert.ok(listed.has(f), `sw.js の SHELL_FILES に ${f} がありません`);
  for (const f of listed) if (f !== "./") assert.ok(existsSync(path.join(ROOT, f)), `${f} が存在しません`);
});

test("manifest.json: 名前・縦固定・テーマカラー・アイコン", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.name, "読書貯金");
  assert.equal(m.display, "standalone");
  assert.equal(m.orientation, "portrait");
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
  assert.equal(m.start_url, "./");
  for (const size of ["192x192", "512x512"]) assert.ok(m.icons.some((i) => i.sizes === size), `${size} のアイコンがありません`);
  assert.ok(m.icons.some((i) => i.purpose === "maskable"));
  for (const i of m.icons) assert.ok(existsSync(path.join(ROOT, i.src)), `${i.src} が存在しません`);
});

test("index.html: manifest と iOS 向けの設定", () => {
  const html = read("index.html");
  for (const s of ['rel="manifest"', 'rel="apple-touch-icon"', 'name="apple-mobile-web-app-capable" content="yes"', 'name="apple-mobile-web-app-title"', "viewport-fit=cover"]) {
    assert.ok(html.includes(s), `index.html に ${s} がありません`);
  }
});
