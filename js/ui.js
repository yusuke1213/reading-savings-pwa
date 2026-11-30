// 画面共通の小さな部品: エスケープ、金額表示、トースト、表紙画像。
import { coverCandidates } from "./model.js";

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function yen(n) {
  return Number.isInteger(n) ? "¥" + n.toLocaleString("ja-JP") : "—";
}

export function stars(n) {
  return Number.isInteger(n) && n > 0 ? "★".repeat(n) + "☆".repeat(5 - n) : "";
}

let toastTimer = null;
export function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

/* ---------- 表紙 ---------- */

const SPINE_COLORS = ["#2b3a52", "#5b4a39", "#3d5547", "#6a3f3a", "#4a5868", "#57506a"]; // 落ち着いた布装の色

function colorFor(id) {
  const h = [...String(id)].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return SPINE_COLORS[h % SPINE_COLORS.length];
}

function spineHtml(book) {
  return `<div class="spine" style="background:${colorFor(book.id || book.title)}"><span>${esc(book.title)}</span></div>`;
}

/** 表紙の候補を順に試し、全部ダメなら背表紙風プレースホルダにする */
export function coverHtml(book) {
  const list = coverCandidates(book);
  if (list.length === 0) return spineHtml(book);
  return `<img class="cover-img" alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(list[0])}" data-next="${esc(list.slice(1).join("|"))}" data-title="${esc(book.title)}" data-id="${esc(book.id)}">`;
}

function fallback(img) {
  const [next, ...rest] = (img.dataset.next || "").split("|").filter(Boolean);
  if (next) {
    img.dataset.next = rest.join("|");
    img.src = next;
    return;
  }
  img.outerHTML = spineHtml({ id: img.dataset.id, title: img.dataset.title });
}

/** 画像エラーと「1px のダミー画像」をまとめて拾う（document に1回だけ登録） */
export function installCoverFallback() {
  document.addEventListener("error", (e) => e.target.matches?.("img.cover-img") && fallback(e.target), true);
  document.addEventListener("load", (e) => e.target.matches?.("img.cover-img") && e.target.naturalWidth < 20 && fallback(e.target), true);
}
