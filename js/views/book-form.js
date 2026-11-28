// 登録画面と詳細・編集シートで共通の入力欄（書誌・ステータス・読了情報）。
import { DONE, GENRES, STATUSES, todayLocal } from "../model.js";
import { esc } from "../ui.js";

function optionList(values, selected, emptyLabel) {
  const empty = emptyLabel ? `<option value="">${emptyLabel}</option>` : "";
  return empty + values.map((v) => `<option ${v === selected ? "selected" : ""}>${esc(v)}</option>`).join("");
}

function statusRadios(selected) {
  return STATUSES.map(
    (s) => `<label class="seg-item"><input type="radio" name="status" value="${s}" ${s === selected ? "checked" : ""}><span>${s}</span></label>`,
  ).join("");
}

function ratingButtons() {
  return [1, 2, 3, 4, 5].map((n) => `<button type="button" class="star" data-v="${n}" aria-label="評価${n}">★</button>`).join("");
}

function num(v) {
  return Number.isInteger(v) ? String(v) : "";
}

/** 入力欄の HTML。book は Book かその下書き */
export function bookFieldsHtml(book, { status = book.status || DONE } = {}) {
  return `
    <label class="field">書名 <em>必須</em><input name="title" value="${esc(book.title)}" required></label>
    <label class="field">著者<input name="author" value="${esc(book.author)}"></label>
    <label class="field">出版社<input name="publisher" value="${esc(book.publisher)}"></label>
    <div class="two">
      <label class="field">定価（税抜・円）<input name="listPrice" type="number" inputmode="numeric" min="0" value="${num(book.listPrice)}"></label>
      <label class="field">ページ数<input name="pages" type="number" inputmode="numeric" min="1" value="${num(book.pages)}"></label>
    </div>
    <p class="hint">定価が空のままだと、貯金額に計上されません。</p>
    <label class="field">ジャンル<select name="genre">${optionList(GENRES, book.genre, "（未設定）")}</select></label>
    <div class="field"><span class="lbl">ステータス</span><div class="seg">${statusRadios(status)}</div></div>
    <div class="done-fields" data-role="done">
      <label class="field">読了日<input name="readOn" type="date" value="${esc(book.readOn)}"></label>
      <div class="field"><span class="lbl">評価</span><div class="rating" data-role="rating">${ratingButtons()}</div><input type="hidden" name="rating" value="${num(book.rating)}"></div>
    </div>
    <label class="field">感想<textarea name="review" rows="4" placeholder="ひとこと感想（任意）">${esc(book.review)}</textarea></label>
    <label class="check"><input type="checkbox" name="library" ${book.library ? "checked" : ""}> 図書館で借りた本</label>`;
}

function setRating(form, value) {
  form.elements.rating.value = value ? String(value) : "";
  form.querySelectorAll(".star").forEach((s) => s.classList.toggle("on", Number(s.dataset.v) <= value));
}

/** ステータスを反映。読了にしたとき読了日が空なら今日を入れる */
export function setStatus(form, status) {
  const radio = form.querySelector(`input[name="status"][value="${status}"]`);
  if (radio) radio.checked = true;
  form.querySelector('[data-role="done"]').classList.toggle("hidden", status !== DONE);
  if (status === DONE && !form.elements.readOn.value) form.elements.readOn.value = todayLocal();
}

/** ステータス切替で読了欄を出し入れし、★ボタンを動かす */
export function wireBookFields(form) {
  form.addEventListener("change", (e) => e.target.name === "status" && setStatus(form, e.target.value));
  form.querySelector('[data-role="rating"]').addEventListener("click", (e) => {
    const star = e.target.closest(".star");
    if (!star) return;
    const v = Number(star.dataset.v);
    setRating(form, Number(form.elements.rating.value) === v ? 0 : v); // 同じ星をもう一度押すと解除
  });
  setRating(form, Number(form.elements.rating.value) || 0);
  setStatus(form, form.elements.status.value);
}

/** フォームの値を createBook / updateBook に渡す形にする。読了以外では読了日・評価を空にする */
export function readBookFields(form) {
  const data = Object.fromEntries(new FormData(form));
  const done = data.status === DONE;
  return { ...data, library: form.elements.library.checked, readOn: done ? data.readOn : "", rating: done ? data.rating : "" };
}
