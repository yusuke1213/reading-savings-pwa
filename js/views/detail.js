// 本の詳細シート（下から出るモーダル）。まず「閲覧」を見せ、「編集する」で入力フォームに切り替える。
// 保存・削除後は "books-changed" イベントを投げる。
import { requestBlurb } from "../ai.js";
import { deleteBook, getBook, putBook } from "../db.js";
import { DONE, coverCandidates, updateBook, validateBook } from "../model.js";
import { icon } from "../icons.js";
import { coverHtml, esc, toast, yen } from "../ui.js";
import { bookFieldsHtml, readBookFields, setStatus, wireBookFields } from "./book-form.js";

export const BOOKS_CHANGED = "books-changed";
let lastFocus = null;

const dotDate = (d) => (d ? d.replace(/-/g, ".") : "");

/* ---------- 閲覧 ---------- */

export function heroHtml(book) {
  const bg = coverCandidates(book)[0];
  return `
    <div class="bk-hero">
      ${bg ? `<div class="bk-hero-bg" style="background-image:url('${esc(bg)}')"></div>` : ""}
      <div class="grabber" aria-hidden="true"></div>
      <button type="button" class="icon-btn bk-close" data-act="close" aria-label="閉じる">${icon("close", 20)}</button>
      <div class="bk-cover">${coverHtml(book)}</div>
    </div>`;
}

function statusLineHtml(book) {
  const parts = [book.status === DONE && book.readOn ? `${dotDate(book.readOn)} 読了` : "", book.library ? "図書館で借りた本" : ""].filter(Boolean);
  return `<div class="bk-status"><span class="badge s-${esc(book.status)}">${esc(book.status)}</span>${parts.map((p) => `<span>${esc(p)}</span>`).join("")}</div>`;
}

function starsHtml(book) {
  if (book.status !== DONE) return "";
  if (!book.rating) return '<div class="bk-stars none">未評価</div>';
  const on = "★".repeat(book.rating);
  const off = "★".repeat(5 - book.rating);
  return `<div class="bk-stars" aria-label="評価 ${book.rating}"><span>${on}</span><span class="off">${off}</span></div>`;
}

export function factsHtml(book) {
  const perPage = Number.isInteger(book.listPrice) && book.pages > 0 ? `¥${(book.listPrice / book.pages).toFixed(2)}` : "—";
  const pages = book.pages ? `${book.pages.toLocaleString("ja-JP")}<small>p</small>` : "—";
  return `
    <dl class="bk-facts">
      <div><dt>定価（税抜）</dt><dd>${yen(book.listPrice)}</dd></div>
      <div><dt>ページ</dt><dd>${pages}</dd></div>
      <div><dt>1ページあたり</dt><dd>${perPage}</dd></div>
    </dl>`;
}

function reviewHtml(book) {
  if (!book.review) return "";
  return `<figure class="bk-review"><figcaption>感想</figcaption><blockquote>${esc(book.review)}</blockquote></figure>`;
}

/** AI のあらすじ・紹介文（あれば表示、なければ作るボタン） */
function aiHtml(book) {
  if (!book.aiPitch) {
    return `<button type="button" class="ai-btn" data-act="blurb">${icon("sparkle", 18)}<span>AIであらすじと紹介文を作る</span></button>`;
  }
  const low = book.aiConfidence === "low" ? "中身を確かめられなかったため、控えめな紹介にしています。" : "";
  return `
    <section class="ai-card">
      <header>${icon("sparkle", 16)}<span>AIによる紹介</span><button type="button" class="text-btn small" data-act="blurb">作り直す</button></header>
      ${book.aiSynopsis ? `<h4>あらすじ</h4><p>${esc(book.aiSynopsis)}</p>` : ""}
      <h4>紹介</h4><p class="ai-pitch">${esc(book.aiPitch)}</p>
      <p class="ai-note">AIが作成した文章です。${low}</p>
    </section>`;
}

function metaHtml(book) {
  const rows = [
    ["出版社", book.publisher],
    ["ジャンル", book.genre],
    ["ISBN", book.isbn],
    ["登録日", dotDate((book.createdAt || "").slice(0, 10))],
  ].filter(([, v]) => v);
  return `<dl class="bk-meta">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
}

function viewHtml(book) {
  const finish = book.status === DONE ? "" : `<button type="button" class="btn primary wide" data-act="finish">${icon("check", 20)}読了にする（入金）</button>`;
  return `
    ${heroHtml(book)}
    <div class="bk-body">
      ${statusLineHtml(book)}
      <h2 class="bk-title">${esc(book.title)}</h2>
      ${book.author ? `<p class="bk-author">${esc(book.author)}</p>` : ""}
      ${starsHtml(book)}
      ${factsHtml(book)}
      ${reviewHtml(book)}
      ${aiHtml(book)}
      ${metaHtml(book)}
      <div class="bk-actions">
        ${finish}
        <button type="button" class="btn wide" data-act="edit">編集する</button>
      </div>
      <button type="button" class="bk-delete" data-act="delete">${icon("trash", 16)}この本を削除</button>
      <p class="msg error" data-role="msg" role="alert"></p>
    </div>`;
}

/* ---------- 編集 ---------- */

function editHtml(book) {
  return `
    <form class="book-form bk-edit" novalidate>
      <div class="grabber" aria-hidden="true"></div>
      <header class="bk-edit-head">
        <button type="button" class="text-btn" data-act="view">キャンセル</button>
        <h2>編集</h2>
        <button type="submit" class="text-btn strong">保存</button>
      </header>
      ${bookFieldsHtml(book)}
      <p class="msg error" data-role="msg" role="alert"></p>
      <button type="submit" class="btn primary wide">保存する</button>
    </form>`;
}

/* ---------- 切り替え・保存・削除 ---------- */

export function close(overlay) {
  overlay.remove();
  document.body.classList.remove("sheet-open");
  document.removeEventListener("keydown", overlay._onKey);
  lastFocus?.focus?.({ preventScroll: true });
}

export function changed(message) {
  toast(message);
  window.dispatchEvent(new CustomEvent(BOOKS_CHANGED));
}

function showView(overlay, book) {
  const sheet = overlay.querySelector(".sheet");
  sheet.classList.remove("editing");
  sheet.innerHTML = viewHtml(book);
  sheet.scrollTop = 0;
}

/** 編集フォームを開く。finishing なら「読了」を選んだ状態で評価欄へ */
function showEdit(overlay, book, finishing = false) {
  const sheet = overlay.querySelector(".sheet");
  sheet.classList.add("editing");
  sheet.innerHTML = editHtml(book);
  const form = sheet.querySelector("form");
  wireBookFields(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    save(overlay, form, book);
  });
  sheet.scrollTop = 0;
  if (finishing) {
    setStatus(form, DONE);
    form.querySelector('[data-role="rating"]').scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

async function save(overlay, form, book) {
  const msg = form.querySelector('[data-role="msg"]');
  const next = updateBook(book, readBookFields(form));
  const errors = validateBook(next);
  if (errors.length) return (msg.textContent = errors.join(" / "));
  try {
    await putBook(next);
  } catch (err) {
    return (msg.textContent = `保存できませんでした: ${err.message}`);
  }
  changed(next.status === DONE && book.status !== DONE ? `「${next.title}」を入金しました` : "保存しました");
  overlay._book = next;
  showView(overlay, next); // 保存後は閲覧に戻る（シートは開いたまま）
}

async function makeBlurb(overlay, book, btn) {
  btn.disabled = true;
  btn.querySelector("span")?.replaceChildren("AIが書いています…（20〜40秒）");
  if (!btn.querySelector("span")) btn.textContent = "作成中…";
  try {
    const next = updateBook(book, await requestBlurb(book));
    await putBook(next);
    overlay._book = next;
    showView(overlay, next);
    changed("紹介文を作りました");
  } catch (err) {
    btn.disabled = false;
    toast(err.message);
    showView(overlay, book);
  }
}

async function remove(overlay, book) {
  if (!confirm(`「${book.title}」を削除しますか？\nこの操作は取り消せません。`)) return;
  try {
    await deleteBook(book.id);
  } catch (err) {
    overlay.querySelector('[data-role="msg"]').textContent = `削除できませんでした: ${err.message}`;
    return;
  }
  close(overlay);
  changed("削除しました");
}

function wire(overlay) {
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) return close(overlay);
    const act = e.target.closest("[data-act]")?.dataset.act;
    const book = overlay._book;
    if (act === "close") close(overlay);
    if (act === "edit") showEdit(overlay, book);
    if (act === "finish") showEdit(overlay, book, true);
    if (act === "view") showView(overlay, book);
    if (act === "delete") remove(overlay, book);
    if (act === "blurb") makeBlurb(overlay, book, e.target.closest("[data-act]"));
  });
}

/** 下から出るシートの枠を作る（本の詳細・おすすめの詳細で共通） */
export function mountSheet(label) {
  document.querySelector(".overlay")?.remove();
  lastFocus = document.activeElement;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `<div class="sheet book-sheet" tabindex="-1" role="dialog" aria-modal="true" aria-label="${esc(label)}"></div>`;
  document.body.append(overlay);
  document.body.classList.add("sheet-open");
  overlay._onKey = (e) => e.key === "Escape" && close(overlay);
  document.addEventListener("keydown", overlay._onKey);
  return overlay;
}

/** id の本の詳細シートを開く */
export async function openDetail(id) {
  let book;
  try {
    book = await getBook(id);
  } catch (err) {
    return toast(`読み込めませんでした: ${err.message}`);
  }
  if (!book) return toast("この本は見つかりませんでした");
  const overlay = mountSheet(book.title);
  overlay._book = book;
  showView(overlay, book);
  wire(overlay);
  overlay.querySelector(".sheet").focus({ preventScroll: true }); // 読み上げ用にシートへ。ボタンに枠を出さない
}
