// カメラでの ISBN バーコード読取。ZXing は「カメラで読む」を押したときに CDN から読み込む。
// iOS Safari は BarcodeDetector API に未対応のため ZXing（JavaScript 実装）を使う。
import { parseIsbn } from "./lookup.js";

const ZXING_BROWSER_URL = "https://cdn.jsdelivr.net/npm/@zxing/browser@0.2.1/+esm";
const ZXING_LIBRARY_URL = "https://cdn.jsdelivr.net/npm/@zxing/library@0.23.0/+esm";

const VIDEO_CONSTRAINTS = {
  audio: false,
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
};

/* ---------- 読取結果の判定（純粋関数） ---------- */

/**
 * バーコードの文字列を判定する。
 * @returns {{ isbn: string } | { hint: string } | null}  isbn=採用 / hint=利用者への助言 / null=無視して読み続ける
 */
export function classifyBarcode(text) {
  const s = String(text ?? "").trim();
  if (/^19[12]\d{10}$/.test(s)) return { hint: "それは下段のバーコードです。上段（978…）を枠に合わせてください" };
  if (!/^97[89]\d{10}$/.test(s)) return null;
  const parsed = parseIsbn(s);
  return parsed.isbn ? { isbn: parsed.isbn } : null;
}

/* ---------- カメラ ---------- */

/** カメラを使える環境か。使えなければ理由の文字列、使えれば null */
export function cameraUnavailableReason() {
  if (!window.isSecureContext) return "カメラは https（公開版）または localhost で開いたときだけ使えます";
  if (!navigator.mediaDevices?.getUserMedia) return "このブラウザはカメラに対応していません";
  return null;
}

/** getUserMedia などのエラーを、利用者向けの文に直す */
export function cameraErrorMessage(err) {
  switch (err?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "カメラの使用が許可されていません。iPhone の「設定 →（アプリ →）Safari → カメラ」を「確認」か「許可」にして、もう一度お試しください";
    case "NotFoundError":
    case "OverconstrainedError":
      return "使えるカメラが見つかりませんでした";
    case "NotReadableError":
    case "AbortError":
      return "カメラを起動できませんでした。ほかのアプリがカメラを使っていないか確認してください";
    default:
      return `カメラを起動できませんでした（${err?.message || err}）`;
  }
}

let readerPromise = null;

async function createReader() {
  const [browser, library] = await Promise.all([import(ZXING_BROWSER_URL), import(ZXING_LIBRARY_URL)]);
  const hints = new Map([
    [library.DecodeHintType.POSSIBLE_FORMATS, [library.BarcodeFormat.EAN_13]],
    [library.DecodeHintType.TRY_HARDER, true],
  ]);
  return new browser.BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
}

function loadReader() {
  if (!readerPromise) {
    readerPromise = createReader().catch((err) => {
      readerPromise = null; // 次回やり直せるように
      throw new Error(`読み取り機能を読み込めませんでした。ネット接続を確認してください（${err.message}）`);
    });
  }
  return readerPromise;
}

/**
 * video 要素にカメラ映像を出して読取を始める。
 * onIsbn(isbn) は1回だけ呼ばれ、その時点で読取は止まる。onHint(text) は下段コードなどを読んだとき。
 * @returns {Promise<{ stop: () => void }>}
 */
export async function startScan(video, { onIsbn, onHint }) {
  const reader = await loadReader();
  let done = false;
  let controls = null;
  const stop = () => {
    done = true;
    controls?.stop();
  };
  const onResult = (result) => {
    if (done || !result) return;
    const r = classifyBarcode(result.getText());
    if (r?.hint) onHint?.(r.hint);
    if (!r?.isbn) return;
    stop();
    onIsbn(r.isbn);
  };
  try {
    controls = await reader.decodeFromConstraints(VIDEO_CONSTRAINTS, video, onResult);
  } catch (err) {
    throw new Error(cameraErrorMessage(err));
  }
  if (done) controls.stop(); // 起動中に閉じられた場合
  return { stop };
}
