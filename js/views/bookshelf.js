// 本棚画面: おすすめ（AI）/ 読了 / 読書中 / 積読 の段に表紙を並べる。本をタップすると詳細シート。
import { KIND_LABELS, REC_KINDS, getAiConfig, isAiReady, requestRecommendations } from "../ai.js";
import { getAllBooks, getAllRecs, replaceAllRecs } from "../db.js";
import { DONE, shelfBooks, sumPrice, totalSavings } from "../model.js";
import { icon } from "../icons.js";
import { coverHtml, esc, toast, yen } from "../ui.js";
import { openDetail } from "./detail.js";
import { openRecDetail } from "./rec-detail.js";

const SHELVES = [
  { status: "読了", note: "読み終えた本" },
  { status: "読書中", note: "いま読んでいる本" },
  { status: "積読", note: "これから読む本" },
];

function bookHtml(b) {
  const badge = b.status === DONE && b.rating ? `<span class="shelf-badge"><span class="star-mark">★</span>${b.rating}</span>` : "";
  const ribbon = b.status === "読書中" ? '<span class="shelf-ribbon"></span>' : "";
  return `
    <button type="button" class="shelf-book" data-id="${esc(b.id)}" aria-label="${esc(b.title)}">
      <span class="face">${coverHtml(b)}</span>${ribbon}${badge}
    </button>`;
}

function shelfHtml(shelf, books) {
  const list = shelfBooks(books, shelf.status);
  const body = list.length ? list.map(bookHtml).join("") : `<div class="shelf-empty">${shelf.note}はまだありません</div>`;
  return `
    <section class="shelf" aria-label="${shelf.status}の棚">
      <div class="shelf-inner">${body}</div>
      <div class="shelf-board">
        <span class="shelf-plate"><b>${shelf.status}</b><span>${list.length}冊・${yen(sumPrice(list))}</span></span>
      </div>
    </section>`;
}

/* ---------- おすすめの段 ---------- */

const KIND_SHORT = { 傾向: "傾向", 冒険枠: "冒険", 話題: "話題" };

function recBookHtml(r) {
  return `
    <button type="button" class="shelf-book rec" data-rec-id="${esc(r.id)}" aria-label="${esc(r.title)}（${esc(KIND_LABELS[r.kind] || "")}）">
      <span class="face">${coverHtml(r)}</span><span class="rec-tag">${esc(KIND_SHORT[r.kind] || r.kind)}</span>
    </button>`;
}

function recBodyHtml(recs, ready, loading) {
  if (loading) return '<div class="shelf-empty rec-loading"><span class="spinner"></span>あなたの読書記録から選んでいます…（30秒〜1分）</div>';
  if (!ready) return '<div class="shelf-empty">設定で AI を使えるようにすると、ここにおすすめが並びます<br><a href="#settings">設定を開く</a></div>';
  if (recs.length === 0) return "<div class=\"shelf-empty\">「更新」を押すと、あなたへのおすすめが並びます</div>";
  const order = (r) => REC_KINDS.indexOf(r.kind);
  return [...recs].sort((a, b) => order(a) - order(b)).map(recBookHtml).join("");
}

function recShelfHtml(recs, ready, loading = false) {
  const refresh = ready ? `<button type="button" class="shelf-refresh" data-act="refresh" ${loading ? "disabled" : ""}>${icon("refresh", 14)}更新</button>` : "";
  return `
    <section class="shelf rec-shelf" aria-label="おすすめの棚">
      <div class="shelf-inner">${recBodyHtml(recs, ready, loading)}</div>
      <div class="shelf-board">
        <span class="shelf-plate"><b>おすすめ</b><span>${recs.length ? `${recs.length}冊` : "AI"}</span></span>
        ${refresh}
      </div>
    </section>`;
}

async function refreshRecs(root, state) {
  root.querySelector(".rec-shelf").outerHTML = recShelfHtml(state.recs, true, true);
  try {
    const next = await requestRecommendations(state.books, state.recs);
    await replaceAllRecs(next);
    toast(`${next.length}冊のおすすめが届きました`);
  } catch (err) {
    toast(err.message);
  }
  render(root);
}

function headHtml(books) {
  return `
    <div class="shelf-head">
      <div><span>蔵書</span><b>${books.length}<small>冊</small></b></div>
      <div><span>読書貯金</span><b>${yen(totalSavings(books))}</b></div>
    </div>`;
}

function emptyHtml() {
  return `<div class="empty"><p>まだ本が登録されていません。</p><a class="btn primary" href="#register">${icon("bookPlus", 20)}最初の一冊を登録する</a></div>`;
}

export async function render(root) {
  let state;
  try {
    const [books, recs, cfg] = await Promise.all([getAllBooks(), getAllRecs(), getAiConfig()]);
    state = { books, recs, ready: isAiReady(cfg) };
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  const { books, recs, ready } = state;
  const shelves = `<div class="bookcase">${recShelfHtml(recs, ready)}${SHELVES.map((s) => shelfHtml(s, books)).join("")}</div>`;
  root.innerHTML = headHtml(books) + (books.length ? shelves : emptyHtml());
  root.onclick = (e) => {
    if (e.target.closest('[data-act="refresh"]:not([disabled])')) return refreshRecs(root, state);
    const rec = e.target.closest(".shelf-book[data-rec-id]");
    if (rec) return openRecDetail(rec.dataset.recId);
    const book = e.target.closest(".shelf-book[data-id]");
    if (book) openDetail(book.dataset.id);
  };
}
