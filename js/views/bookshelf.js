// 本棚画面: 読了 / 読書中 / 積読 の3段に表紙を並べる。本をタップすると詳細シート。
import { getAllBooks } from "../db.js";
import { DONE, shelfBooks, sumPrice, totalSavings } from "../model.js";
import { icon } from "../icons.js";
import { coverHtml, esc, yen } from "../ui.js";
import { openDetail } from "./detail.js";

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
  const body = list.length ? list.map(bookHtml).join("") : '<div class="shelf-empty">まだありません</div>';
  return `
    <section class="shelf">
      <header class="shelf-title">
        <h2>${shelf.status}<small>${shelf.note}</small></h2>
        <span class="shelf-meta">${list.length}冊・${yen(sumPrice(list))}</span>
      </header>
      <div class="shelf-inner">${body}</div>
      <div class="shelf-board" aria-hidden="true"></div>
    </section>`;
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
  let books;
  try {
    books = await getAllBooks();
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  const shelves = `<div class="bookcase">${SHELVES.map((s) => shelfHtml(s, books)).join("")}</div>`;
  root.innerHTML = headHtml(books) + (books.length ? shelves : emptyHtml());
  root.onclick = (e) => {
    const book = e.target.closest(".shelf-book[data-id]");
    if (book) openDetail(book.dataset.id);
  };
}
