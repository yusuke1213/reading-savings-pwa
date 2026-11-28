// バーコード読取の全画面ビュー（カメラ映像＋読取枠＋「手入力に戻る」）。
import { cameraUnavailableReason, startScan } from "../scanner.js";

function viewHtml() {
  return `
    <div class="scan" role="dialog" aria-modal="true" aria-label="バーコード読み取り">
      <video class="scan-video" playsinline muted autoplay></video>
      <div class="scan-frame" aria-hidden="true"><span class="scan-line"></span></div>
      <div class="scan-top">
        <p class="scan-msg" data-role="msg">カメラを起動しています…</p>
      </div>
      <div class="scan-bottom">
        <p class="scan-tip">本の裏表紙、<b>上段</b>のバーコード（978…）を枠に合わせてください</p>
        <button type="button" class="btn wide" data-act="close">閉じて手入力に戻る</button>
      </div>
    </div>`;
}

/**
 * 読取ビューを開く。
 * onIsbn(isbn): 読めたとき。onClose(errorMessage?): 閉じたとき（エラーなら理由つき）
 */
export function openScanner({ onIsbn, onClose }) {
  const reason = cameraUnavailableReason();
  if (reason) return onClose(reason);

  const el = document.createElement("div");
  el.className = "scan-overlay";
  el.innerHTML = viewHtml();
  document.body.append(el);
  document.body.classList.add("sheet-open");
  const msg = el.querySelector('[data-role="msg"]');
  let session = null;
  let closed = false;

  const teardown = () => {
    closed = true;
    session?.stop();
    document.removeEventListener("visibilitychange", onHidden);
    el.remove();
    document.body.classList.remove("sheet-open");
  };
  const close = (error) => {
    if (closed) return;
    teardown();
    onClose(error);
  };
  const onHidden = () => document.hidden && close(); // アプリ切替時はカメラを止める
  document.addEventListener("visibilitychange", onHidden);
  el.querySelector('[data-act="close"]').onclick = () => close();

  startScan(el.querySelector("video"), {
    onIsbn: (isbn) => {
      if (closed) return;
      navigator.vibrate?.(80);
      teardown();
      onIsbn(isbn);
    },
    onHint: (text) => (msg.textContent = text),
  })
    .then((s) => {
      session = s;
      if (closed) s.stop();
      else msg.textContent = "バーコードを探しています…";
    })
    .catch((err) => close(err.message));
}
