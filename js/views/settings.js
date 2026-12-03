// 設定画面: データの状況、バックアップの書き出し / 読み込み（マージ・上書き）、全削除、アプリ情報。
import { getAiConfig, isAiReady, pingAi, saveAiConfig } from "../ai.js";
import { backupFileName, buildBackup, parseBackup, planMerge } from "../backup.js";
import { clearBooks, getAllBooks, getMeta, putBooks, replaceAllBooks, setMeta } from "../db.js";
import { countByStatus } from "../model.js";
import { icon } from "../icons.js";
import { esc, toast } from "../ui.js";
import { APP_VERSION } from "../version.js";
import { BOOKS_CHANGED } from "./detail.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_WARN_DAYS = 30;

let pendingImport = null; // 選択済みで、まだ読み込んでいないファイルの解析結果

/* ---------- 表示 ---------- */

async function isPersisted() {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  } catch {
    return false;
  }
}

function countsText(books) {
  const c = countByStatus(books);
  return `${books.length} 冊（読了 ${c["読了"]} / 読書中 ${c["読書中"]} / 積読 ${c["積読"]}）`;
}

function dataHtml(books, persisted) {
  const storage = persisted ? "保護されています" : `未保護<span class="kv-hint">ホーム画面に追加すると保護されやすくなります</span>`;
  return `
    <section class="card">
      <h2>データ</h2>
      <dl class="kv">
        <dt>登録冊数</dt><dd>${countsText(books)}</dd>
        <dt>保存場所</dt><dd>この端末のブラウザ内</dd>
        <dt>削除からの保護</dt><dd>${storage}</dd>
      </dl>
    </section>`;
}

function lastBackupHtml(books, lastBackupAt) {
  const when = lastBackupAt ? new Date(lastBackupAt).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" }) : "まだありません";
  const stale = !lastBackupAt || Date.now() - new Date(lastBackupAt).getTime() > BACKUP_WARN_DAYS * DAY_MS;
  const why = lastBackupAt ? `${BACKUP_WARN_DAYS}日以上バックアップしていません` : "まだバックアップしていません";
  const warn = books.length > 0 && stale ? `<p class="note warn">${why}。書き出しておきましょう。</p>` : "";
  return `<p class="small muted">最終バックアップ: ${esc(when)}</p>${warn}`;
}

function exportHtml(books, lastBackupAt) {
  return `
    <section class="card">
      <h2>バックアップ</h2>
      ${lastBackupHtml(books, lastBackupAt)}
      <button type="button" class="btn primary wide" data-act="export" ${books.length ? "" : "disabled"}>${icon("download", 20)}バックアップを書き出す</button>
      <p class="hint">iPhone では共有メニューが開きます。「"ファイル"に保存」や AirDrop で保存してください。</p>
    </section>`;
}

function importHtml() {
  return `
    <section class="card">
      <h2>バックアップを読み込む</h2>
      <label class="btn wide file-btn">${icon("upload", 20)}ファイルを選ぶ<input type="file" accept="application/json,.json" data-role="file" hidden></label>
      <div data-role="preview"></div>
    </section>`;
}

function previewHtml(fileName, { books, skipped }) {
  const skip = skipped ? `<br><span class="warn-text">読み込めない行 ${skipped} 件はスキップします。</span>` : "";
  return `
    <p class="note">${esc(fileName)}<br><b>${countsText(books)}</b> を読み込めます。${skip}</p>
    <div class="field"><span class="lbl">読み込み方</span>
      <label class="radio"><input type="radio" name="importMode" value="merge" checked> <span><b>マージ</b>：今のデータに追加。同じ本は更新日時が新しい方を残す</span></label>
      <label class="radio"><input type="radio" name="importMode" value="replace"> <span><b>上書き</b>：今のデータを全部消して、ファイルの内容に置き換える</span></label>
    </div>
    <button type="button" class="btn primary wide" data-act="import">読み込む</button>`;
}

function dangerHtml(books) {
  return `
    <section class="card">
      <h2>データの削除</h2>
      <button type="button" class="btn danger wide" data-act="clear" ${books.length ? "" : "disabled"}>すべての本を削除する</button>
    </section>`;
}

function aboutHtml() {
  return `
    <section class="card">
      <h2>このアプリについて</h2>
      <p class="small">読み終えた本の定価（税抜）を「貯金」として記録するアプリです。図書館で借りた本も定価で計上します。</p>
      <p class="small"><b>データはこの端末にのみ保存されます。</b>機種変更や削除に備えて、定期的にバックアップしてください。</p>
      <dl class="kv">
        <dt>バージョン</dt><dd class="mono">${APP_VERSION}</dd>
        <dt>書誌・定価</dt><dd><a href="https://openbd.jp/" target="_blank" rel="noopener">openBD</a>（予備: Google Books）</dd>
        <dt>表紙画像</dt><dd>openBD / <a href="https://www.hanmoto.com/" target="_blank" rel="noopener">版元ドットコム</a></dd>
      </dl>
    </section>`;
}

/* ---------- 書き出し ---------- */

function download(file) {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** スマホでファイル共有に対応していれば共有シート、それ以外はダウンロード。キャンセルなら false */
async function shareOrDownload(file) {
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return true;
    } catch (err) {
      if (err.name === "AbortError") return false;
      // 共有に失敗したらダウンロードに切り替える
    }
  }
  download(file);
  return true;
}

/** ボタン操作の直後に共有を呼ぶため、books は表示時に読んだものを同期的に使う */
async function exportBackup(root, books) {
  const now = new Date();
  const file = new File([JSON.stringify(buildBackup(books, now), null, 2)], backupFileName(now), { type: "application/json" });
  if (!(await shareOrDownload(file))) return;
  try {
    await setMeta("lastBackupAt", now.toISOString());
  } catch {
    // 日時の記録に失敗しても書き出し自体は成功している
  }
  toast(`${books.length} 冊を書き出しました`);
  render(root);
}

/* ---------- 読み込み ---------- */

async function onFileChosen(root, input) {
  const box = root.querySelector('[data-role="preview"]');
  const file = input.files?.[0];
  input.value = ""; // 同じファイルを選び直せるように
  pendingImport = null;
  if (!file) return (box.innerHTML = "");
  try {
    const result = parseBackup(await file.text());
    if (result.books.length === 0) throw new Error("読み込める本が1冊もありませんでした");
    pendingImport = result;
    box.innerHTML = previewHtml(file.name, result);
  } catch (err) {
    box.innerHTML = `<p class="msg error">${esc(err.message)}</p>`;
  }
}

async function mergeImport(books) {
  const plan = planMerge(await getAllBooks(), books);
  await putBooks(plan.toPut);
  return `追加 ${plan.added} 冊・更新 ${plan.updated} 冊・変更なし ${plan.kept} 冊`;
}

async function replaceImport(books, current) {
  if (!confirm(`今の ${current} 冊をすべて削除して、ファイルの ${books.length} 冊に置き換えます。\nよろしいですか？`)) return null;
  await replaceAllBooks(books);
  return `${books.length} 冊に置き換えました`;
}

async function runImport(root, current) {
  if (!pendingImport) return;
  const mode = root.querySelector('input[name="importMode"]:checked')?.value;
  try {
    const message = mode === "replace" ? await replaceImport(pendingImport.books, current) : await mergeImport(pendingImport.books);
    if (!message) return;
    pendingImport = null;
    toast(`読み込みました：${message}`);
    window.dispatchEvent(new CustomEvent(BOOKS_CHANGED));
  } catch (err) {
    toast(`読み込めませんでした: ${err.message}`);
  }
}

/* ---------- 全削除 ---------- */

async function clearAll(books) {
  if (!confirm(`${books.length} 冊の本をすべて削除します。この操作は取り消せません。`)) return;
  if (!confirm("本当に削除しますか？ 先にバックアップを書き出すことをおすすめします。")) return;
  try {
    await clearBooks();
  } catch (err) {
    return toast(`削除できませんでした: ${err.message}`);
  }
  toast("すべての本を削除しました");
  window.dispatchEvent(new CustomEvent(BOOKS_CHANGED));
}

/* ---------- 画面 ---------- */

/* ---------- AI（Claude） ---------- */

function aiHtml(cfg) {
  const status = isAiReady(cfg) ? '<span class="pill ok">設定済み</span>' : '<span class="pill">未設定</span>';
  return `
    <section class="card">
      <h2>AI（Claude）${status}</h2>
      <p class="small muted">おすすめの本の提案と、あらすじ・紹介文の作成に使います。合言葉はこの端末にだけ保存されます。</p>
      <form class="ai-form" data-role="ai-form" autocomplete="off">
        <label class="field">接続先 URL<input name="endpoint" type="url" inputmode="url" placeholder="https://reading-savings-ai.book-bank-pnct.workers.dev" value="${esc(cfg.endpoint)}"></label>
        <label class="field">合言葉<input name="code" type="password" autocomplete="off" value="${esc(cfg.code)}"></label>
        <div class="actions">
          <button type="button" class="btn" data-act="ai-test">接続テスト</button>
          <button type="submit" class="btn primary">保存する</button>
        </div>
        <p class="msg" data-role="ai-msg" role="status"></p>
      </form>
    </section>`;
}

function aiFormValues(root) {
  const form = root.querySelector('[data-role="ai-form"]');
  return { endpoint: form.elements.endpoint.value, code: form.elements.code.value };
}

async function saveAi(root) {
  try {
    await saveAiConfig(aiFormValues(root));
    toast("AI の設定を保存しました");
    render(root);
  } catch (err) {
    toast(`保存できませんでした: ${err.message}`);
  }
}

async function testAi(root) {
  const msg = root.querySelector('[data-role="ai-msg"]');
  msg.className = "msg loading";
  msg.textContent = "接続しています…";
  try {
    await saveAiConfig(aiFormValues(root));
    const res = await pingAi();
    msg.className = "msg ok-text";
    msg.textContent = `接続できました（${res.model}）`;
  } catch (err) {
    msg.className = "msg error";
    msg.textContent = err.message;
  }
}

function wire(root, books) {
  root.onclick = (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "export") exportBackup(root, books);
    if (act === "import") runImport(root, books.length);
    if (act === "clear") clearAll(books);
    if (act === "ai-test") testAi(root);
  };
  root.querySelector('[data-role="file"]').addEventListener("change", (e) => onFileChosen(root, e.target));
}

export async function render(root) {
  root.onclick = null;
  pendingImport = null;
  let books, lastBackupAt, aiCfg;
  try {
    [books, lastBackupAt, aiCfg] = await Promise.all([getAllBooks(), getMeta("lastBackupAt"), getAiConfig()]);
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  root.innerHTML = dataHtml(books, await isPersisted()) + aiHtml(aiCfg) + exportHtml(books, lastBackupAt) + importHtml() + dangerHtml(books) + aboutHtml();
  root.querySelector('[data-role="ai-form"]').addEventListener("submit", (e) => {
    e.preventDefault();
    saveAi(root);
  });
  wire(root, books);
}
