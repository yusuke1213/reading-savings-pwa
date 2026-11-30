// Claude に渡す指示文・出力スキーマ・入力の検証。SDK に依存しない純粋関数（node --test でテスト）。

export const MODEL = "claude-opus-5-5";

/** おすすめの種類（キーはアプリと共通） */
export const KINDS = {
  傾向: "あなたの読書傾向から",
  冒険枠: "冒険枠（普段読まないジャンル）",
  話題: "世間で話題",
};

const LIMITS = { historyBooks: 150, reviewChars: 400, excludeItems: 400, text: 200 };

/* ---------- 出力スキーマ（structured outputs） ---------- */

export const RECOMMEND_SCHEMA = {
  type: "object",
  properties: {
    recommendations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: Object.keys(KINDS) },
          title: { type: "string" },
          author: { type: "string" },
          isbn13: { type: "string" },
          reason: { type: "string" },
          synopsis: { type: "string" },
          pitch: { type: "string" },
        },
        required: ["kind", "title", "author", "isbn13", "reason", "synopsis", "pitch"],
        additionalProperties: false,
      },
    },
  },
  required: ["recommendations"],
  additionalProperties: false,
};

export const BLURB_SCHEMA = {
  type: "object",
  properties: {
    synopsis: { type: "string" },
    pitch: { type: "string" },
    confidence: { type: "string", enum: ["high", "low"] },
  },
  required: ["synopsis", "pitch", "confidence"],
  additionalProperties: false,
};

/* ---------- 入力の検証 ---------- */

export class InputError extends Error {}

const str = (v, max = LIMITS.text) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function historyItem(b) {
  return {
    title: str(b?.title),
    author: str(b?.author),
    genre: str(b?.genre, 40),
    status: str(b?.status, 10),
    rating: Number.isInteger(b?.rating) ? b.rating : null,
    // 感想は長いとコストが増えるので1冊あたり先頭400字までにする
    review: str(b?.review, LIMITS.reviewChars),
    readOn: str(b?.readOn, 10),
  };
}

/** /recommend の入力: { history: Book[], exclude: string[], kinds: string[], perKind: number } */
export function parseRecommendBody(body) {
  if (!body || !Array.isArray(body.history)) throw new InputError("history（読書の記録）がありません");
  const history = body.history.slice(-LIMITS.historyBooks).map(historyItem).filter((b) => b.title);
  if (history.length === 0) throw new InputError("読書の記録が空です。先に本を登録してください");
  const kinds = (Array.isArray(body.kinds) ? body.kinds : Object.keys(KINDS)).filter((k) => k in KINDS);
  if (kinds.length === 0) throw new InputError("おすすめの種類が不正です");
  const exclude = (Array.isArray(body.exclude) ? body.exclude : []).slice(0, LIMITS.excludeItems).map((t) => str(t)).filter(Boolean);
  const perKind = Number.isInteger(body.perKind) && body.perKind >= 1 && body.perKind <= 4 ? body.perKind : 2;
  return { history, exclude, kinds, perKind };
}

/** /blurb の入力: { book: { title, author, publisher, isbn, genre, description } } */
export function parseBlurbBody(body) {
  const b = body?.book;
  const book = {
    title: str(b?.title),
    author: str(b?.author),
    publisher: str(b?.publisher, 80),
    isbn: str(b?.isbn, 13),
    genre: str(b?.genre, 40),
    description: str(b?.description, 3000),
  };
  if (!book.title) throw new InputError("書名がありません");
  return { book };
}

/* ---------- 指示文 ---------- */

const PERSONA =
  "あなたは日本の書店で長く働く書店員で、読者一人ひとりに合う本を見つけるブックアドバイザーです。答えはすべて日本語で書きます。";

const RECOMMEND_RULES = `
# 提案のルール
- 日本で入手できる、実在する書籍だけを挙げてください。存在や書誌に自信がない本は挙げず、自信のある別の本に替えてください。
- isbn13 は 978 または 979 で始まる13桁の数字（ハイフンなし）。いま入手しやすい版（文庫があれば文庫）のISBNにしてください。
- 「読書の記録」と「除外リスト」にある本は挙げないでください。同じ著者に偏らないようにしてください。
- 種類の意味:
  - 傾向: 評価の高い本や感想から好みを読み取り、その延長で気に入りそうな本
  - 冒険枠: 普段あまり読まないジャンルだが、この読者の好みと接点がある本
  - 話題: 受賞作やベストセラーなど、近年話題になった本（あなたの知識の範囲で）
- reason: この読者が読んだ具体的な本や感想に触れて、なぜ合うと思うかを80〜120字で。
- synopsis: ネタバレなしのあらすじを120〜180字で。結末や犯人・トリックには触れないでください。
- pitch: 思わず手に取りたくなる紹介文を60〜100字で。大げさな宣伝文句は避けてください。`;

/** おすすめ用の指示文。確認で外れる本があるので、種類ごとに多めに候補を出してもらう */
export function recommendPrompt({ history, exclude, kinds, perKind }) {
  const candidates = perKind + 2;
  const kindList = kinds.map((k) => `「${k}」（${KINDS[k]}）`).join("、");
  const user = [
    `次の読者に本をおすすめしてください。種類は ${kindList} で、種類ごとに${candidates}冊ずつ候補を挙げてください。`,
    "（あとでISBNを書誌データベースで確認し、確認できた本だけを使います）",
    "",
    "## 読書の記録（JSON）",
    JSON.stringify(history),
    "",
    "## 除外リスト（書名）",
    exclude.length ? exclude.join(" / ") : "（なし）",
  ].join("\n");
  return { system: PERSONA + "\n" + RECOMMEND_RULES, user };
}

const BLURB_RULES = `
# 書き方のルール
- synopsis: ネタバレなしのあらすじを150〜220字で。結末や犯人・トリック・重要な展開には触れないでください。
- pitch: 思わず読みたくなる紹介文を70〜120字で。大げさな宣伝文句は避け、この本ならではの魅力を具体的に。
- 「出版社の内容紹介」があれば、それを主な根拠にしてください。
- 内容紹介がなく、この本の中身を確かに知らない場合は confidence を "low" にし、書名・ジャンル・著者から言えることだけを書いてください。登場人物や筋書きを作り上げてはいけません。
- 中身をよく知っている、または内容紹介が十分な場合は confidence を "high" にしてください。`;

export function blurbPrompt({ book }) {
  const lines = [
    "次の本のあらすじと紹介文を書いてください。",
    "",
    `書名: ${book.title}`,
    book.author && `著者: ${book.author}`,
    book.publisher && `出版社: ${book.publisher}`,
    book.genre && `ジャンル: ${book.genre}`,
    book.isbn && `ISBN: ${book.isbn}`,
    "",
    "## 出版社の内容紹介",
    book.description || "（なし）",
  ].filter((l) => l !== "" && l !== undefined && l !== false);
  return { system: PERSONA + "\n" + BLURB_RULES, user: lines.join("\n") };
}
