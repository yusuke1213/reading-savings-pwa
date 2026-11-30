// 詳細・編集シート（下から出るモーダル）。保存・削除後は "books-changed" イベントを投げる。
import { deleteBook, getBook, putBook } from "../db.js";
import { DONE, updateBook, validateBook } from "../model.js";
import { icon } from "../icons.js";
import { coverHtml, esc, toast, yen } from "../ui.js";
import { bookFieldsHtml, readBookFields, setStatus, wireBookFields } from "./book-form.js";

export const BOOKS_CHANGED = "books-changed";
let lastFocus = null;

function headHtml(book) {
  const ids = [book.isbn ? `ISBN ${book.isbn}` : "ISBN なし", book.source === "manual" ? "手入力" : ""].filter(Boolean).join(" · ");
  return `
    <div class="sheet-head">
      <div class="sheet-cover">${coverHtml(book)}</div>
      <div class="sheet-title">
        <div class="ttl">${esc(book.title)}</div>
        <div class="muted small">${esc(book.author)}</div>
        <div class="muted small mono">${esc(ids)}</div>
        <div class="price-big">${yen(book.listPrice)}</div>
      </div>
      <button type="button" class="icon-btn" data-act="close" aria-label="閉じる">${icon("close", 20)}</button>
    </div>`;
}

function sheetHtml(book) {
  const finish = book.status === DONE ? "" : `<button type="button" class="btn finish wide" data-act="finish">${icon("check", 20)}読了にする（入金）</button>`;
  return `
    <div class="sheet" tabindex="-1" role="dialog" aria-modal="true" aria-label="${esc(book.title)}">
      <div class="grabber" aria-hidden="true"></div>
      ${headHtml(book)}
      <form class="book-form" novalidate>
        ${finish}
        ${bookFieldsHtml(book)}
        <p class="msg error" data-role="msg" role="alert"></p>
        <div class="actions">
          <button type="button" class="btn danger" data-act="delete">削除</button>
          <button type="submit" class="btn primary">保存する</button>
        </div>
      </form>
    </div>`;
}

function close(overlay) {
  overlay.remove();
  document.body.classList.remove("sheet-open");
  document.removeEventListener("keydown", overlay._onKey);
  lastFocus?.focus?.({ preventScroll: true });
}

function changed(message) {
  toast(message);
  window.dispatchEvent(new CustomEvent(BOOKS_CHANGED));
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
  close(overlay);
  changed(next.status === DONE && book.status !== DONE ? `「${next.title}」を入金しました` : "保存しました");
}

async function remove(overlay, form, book) {
  if (!confirm(`「${book.title}」を削除しますか？\nこの操作は取り消せません。`)) return;
  try {
    await deleteBook(book.id);
  } catch (err) {
    form.querySelector('[data-role="msg"]').textContent = `削除できませんでした: ${err.message}`;
    return;
  }
  close(overlay);
  changed("削除しました");
}

function finish(form) {
  setStatus(form, DONE);
  form.querySelector('[data-act="finish"]')?.remove();
  form.querySelector('[data-role="rating"]').scrollIntoView({ behavior: "smooth", block: "center" });
}

function wire(overlay, book) {
  const form = overlay.querySelector("form");
  wireBookFields(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    save(overlay, form, book);
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) return close(overlay);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close") close(overlay);
    if (act === "delete") remove(overlay, form, book);
    if (act === "finish") finish(form);
  });
  overlay._onKey = (e) => e.key === "Escape" && close(overlay);
  document.addEventListener("keydown", overlay._onKey);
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
  document.querySelector(".overlay")?.remove();
  lastFocus = document.activeElement;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = sheetHtml(book);
  document.body.append(overlay);
  document.body.classList.add("sheet-open");
  wire(overlay, book);
  overlay.querySelector(".sheet").focus({ preventScroll: true }); // 読み上げ用にシートへ。ボタンに枠を出さない
}
