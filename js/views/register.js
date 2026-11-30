// 登録画面: ISBN 入力 → 書誌の自動取得 → 確認・編集 → 保存。
import { getBook, putBook } from "../db.js";
import { lookupIsbn, parseIsbn } from "../lookup.js";
import { DONE, createBook, validateBook } from "../model.js";
import { coverHtml, esc, toast } from "../ui.js";
import { bookFieldsHtml, readBookFields, wireBookFields } from "./book-form.js";
import { icon } from "../icons.js";
import { openDetail } from "./detail.js";
import { openScanner } from "./scan-view.js";

const SOURCE_NOTE = {
  openbd: { cls: "ok", text: "openBD から書誌を取得しました。内容を確認してください。" },
  googlebooks: { cls: "warn", text: "openBD に情報がなかったため Google Books から取得しました。定価（税抜）は手で入力してください。" },
  notfound: { cls: "warn", text: "この ISBN の情報が見つかりませんでした。書名・定価などを手で入力してください。" },
  manual: { cls: "", text: "ISBN なしで手入力します。" },
};

function isbnStepHtml() {
  return `
    <section class="card">
      <button type="button" class="scan-btn" id="scanBtn">
        <span class="scan-ico">${icon("camera", 26)}</span>
        <span class="scan-text"><b>バーコードを読み取る</b><small>裏表紙の上段（978…）にカメラを向けます</small></span>
        ${icon("chevronRight", 20)}
      </button>
      <div class="or"><span>または番号を入力</span></div>
      <form id="isbnForm" class="isbn-form" autocomplete="off" novalidate>
        <label for="isbnInput">ISBN（13桁・裏表紙の 978… の番号）</label>
        <div class="isbn-row">
          <input id="isbnInput" name="isbn" inputmode="numeric" enterkeyhint="search" placeholder="9784062758574" maxlength="17">
          <button type="submit" class="btn primary">調べる</button>
        </div>
        <p class="msg" id="isbnMsg" role="status"></p>
      </form>
      <button type="button" class="link" id="manualBtn">ISBN なしで手入力する</button>
    </section>
    <div id="regResult"></div>`;
}

function confirmHtml(draft, sourceKey) {
  const note = SOURCE_NOTE[sourceKey];
  return `
    <form id="bookForm" class="card book-form" novalidate>
      <p class="note ${note.cls}">${note.text}</p>
      <div class="preview">${coverHtml(draft)}</div>
      <input type="hidden" name="isbn" value="${esc(draft.isbn)}">
      <input type="hidden" name="coverUrl" value="${esc(draft.coverUrl)}">
      <input type="hidden" name="source" value="${esc(draft.source)}">
      ${draft.isbn ? `<div class="field"><span class="lbl">ISBN</span><span class="mono">${esc(draft.isbn)}</span></div>` : ""}
      ${bookFieldsHtml(draft, { status: DONE })}
      <p class="msg error" id="formMsg" role="alert"></p>
      <div class="actions">
        <button type="button" class="btn" id="cancelBtn">やめる</button>
        <button type="submit" class="btn primary">登録する</button>
      </div>
    </form>`;
}

/* ---------- 状態ごとの処理 ---------- */

function setMsg(el, text, cls = "") {
  el.textContent = text;
  el.className = `msg ${cls}`;
}

function emptyDraft(isbn = "") {
  return { isbn, title: "", author: "", publisher: "", coverUrl: "", listPrice: null, pages: null, genre: "", source: "manual" };
}

function showDuplicate(msg, existing) {
  msg.className = "msg warn";
  msg.innerHTML = `「${esc(existing.title)}」は登録済みです。 <button type="button" class="link inline">開く</button>`;
  msg.querySelector("button").onclick = () => openDetail(existing.id);
}

async function onIsbnSubmit(root, ctx) {
  const input = root.querySelector("#isbnInput");
  const msg = root.querySelector("#isbnMsg");
  const parsed = parseIsbn(input.value);
  if (parsed.error) return setMsg(msg, parsed.error, "error");
  input.value = parsed.isbn;
  root.querySelector("#regResult").innerHTML = "";
  const existing = await getBook(parsed.isbn);
  if (existing) return showDuplicate(msg, existing);
  await fetchAndShow(root, ctx, parsed.isbn, msg);
}

async function fetchAndShow(root, ctx, isbn, msg) {
  setMsg(msg, "調べています…", "loading");
  try {
    const found = await lookupIsbn(isbn);
    setMsg(msg, "");
    showConfirm(root, ctx, found ? { ...emptyDraft(isbn), ...found } : emptyDraft(isbn), found ? found.source : "notfound");
  } catch (err) {
    setMsg(msg, err.message, "error");
    root.querySelector("#regResult").innerHTML = `<button type="button" class="btn wide" id="manualAfterError">このまま手入力で登録する</button>`;
    root.querySelector("#manualAfterError").onclick = () => showConfirm(root, ctx, emptyDraft(isbn), "manual");
  }
}

function showConfirm(root, ctx, draft, sourceKey) {
  const area = root.querySelector("#regResult");
  area.innerHTML = confirmHtml(draft, sourceKey);
  const form = area.querySelector("#bookForm");
  wireBookFields(form);
  form.querySelector("#cancelBtn").onclick = () => render(root, ctx);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveForm(form, ctx);
  });
  area.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function saveForm(form, ctx) {
  const msg = form.querySelector("#formMsg");
  const book = createBook(readBookFields(form));
  const errors = validateBook(book);
  if (errors.length) return setMsg(msg, errors.join(" / "), "error");
  try {
    await putBook(book);
  } catch (err) {
    return setMsg(msg, `保存できませんでした: ${err.message}`, "error");
  }
  toast(book.status === DONE ? `「${book.title}」を入金しました` : `「${book.title}」を登録しました`);
  ctx.navigate(book.status === DONE ? "passbook" : "shelf");
}

function submitIsbn(root, ctx) {
  onIsbnSubmit(root, ctx).catch((err) => setMsg(root.querySelector("#isbnMsg"), err.message, "error"));
}

/** カメラで読めたら ISBN 欄に入れて取得へ。使えなければ理由を出して手入力欄へ */
function scan(root, ctx) {
  const input = root.querySelector("#isbnInput");
  const msg = root.querySelector("#isbnMsg");
  setMsg(msg, "");
  openScanner({
    onIsbn: (isbn) => {
      input.value = isbn;
      submitIsbn(root, ctx);
    },
    onClose: (error) => {
      if (!error) return;
      setMsg(msg, `${error}。ISBN を手で入力してください。`, "error");
      input.focus({ preventScroll: true });
    },
  });
}

export function render(root, ctx) {
  root.innerHTML = isbnStepHtml();
  root.onclick = null;
  root.querySelector("#isbnForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitIsbn(root, ctx);
  });
  root.querySelector("#scanBtn").onclick = () => scan(root, ctx);
  root.querySelector("#manualBtn").onclick = () => showConfirm(root, ctx, emptyDraft(), "manual");
}
