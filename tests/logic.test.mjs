// node --test tests/  で実行
import test from "node:test";
import assert from "node:assert/strict";
import { parseIsbn, formatPersonName, parseOpenBd, parseGoogleBooks, priceFromOnix } from "../js/lookup.js";
import { createBook, validateBook, totalSavings, toIntOrNull, applyStatusRules } from "../js/model.js";

test("parseIsbn: 13桁・ハイフン・全角・10桁変換", () => {
  assert.deepEqual(parseIsbn("978-4-06-275857-4"), { isbn: "9784062758574" });
  assert.deepEqual(parseIsbn("９７８４０６２７５８５７４"), { isbn: "9784062758574" });
  assert.deepEqual(parseIsbn("4062758571"), { isbn: "9784062758574" });
  assert.ok(parseIsbn("9784062758575").error, "チェックディジット違い");
  assert.ok(parseIsbn("1920193006950").error, "下段バーコード");
  assert.ok(parseIsbn("123").error);
});

test("formatPersonName: 和名・カタカナ・英字・生没年", () => {
  assert.equal(formatPersonName("綾辻, 行人, 1960-"), "綾辻行人");
  assert.equal(formatPersonName("夏目,漱石,1867-1916"), "夏目漱石");
  assert.equal(formatPersonName("クリスティー, アガサ"), "アガサ・クリスティー");
  assert.equal(formatPersonName("Christie, Agatha, 1890-1976"), "Agatha Christie");
  assert.equal(formatPersonName(""), "");
});

test("priceFromOnix: 税抜優先、税込のみなら ÷1.1", () => {
  const p = (prices) => priceFromOnix({ ProductSupply: { SupplyDetail: { Price: prices } } });
  assert.equal(p([{ PriceType: "01", PriceAmount: "695" }]), 695);
  assert.equal(p([{ PriceType: "02", PriceAmount: "770" }, { PriceType: "03", PriceAmount: "700" }]), 700);
  assert.equal(p([{ PriceType: "02", PriceAmount: "770" }]), 700);
  assert.equal(p([]), null);
  assert.equal(priceFromOnix(undefined), null);
});

test("parseOpenBd: 実レスポンス形式", () => {
  const entry = {
    summary: { isbn: "9784062758574", title: "十角館の殺人", volume: "", publisher: "講談社", cover: "", author: "綾辻,行人,1960-" },
    onix: {
      DescriptiveDetail: { Contributor: [{ PersonName: { content: "綾辻, 行人, 1960-" } }], Extent: [{ ExtentType: "11", ExtentValue: "512" }] },
      ProductSupply: { SupplyDetail: { Price: [{ PriceType: "01", CurrencyCode: "JPY", PriceAmount: "695" }] } },
    },
  };
  assert.deepEqual(parseOpenBd(entry), {
    isbn: "9784062758574", title: "十角館の殺人", author: "綾辻行人", publisher: "講談社", coverUrl: "", listPrice: 695, pages: 512, source: "openbd",
  });
  assert.equal(parseOpenBd(null), null);
});

test("parseGoogleBooks: 定価は使わない", () => {
  const json = { items: [{ volumeInfo: { title: "T", authors: ["A", "B"], pageCount: 200, imageLinks: { thumbnail: "http://x/y.jpg" } } }] };
  const r = parseGoogleBooks(json, "9780000000002");
  assert.equal(r.author, "A、B");
  assert.equal(r.coverUrl, "https://x/y.jpg");
  assert.equal(r.listPrice, null);
  assert.equal(parseGoogleBooks({ totalItems: 0 }, "x"), null);
});

test("createBook / validateBook / totalSavings", () => {
  const b = createBook({ isbn: "9784062758574", title: " 十角館 ", listPrice: "695", status: "読了" });
  assert.equal(b.id, "9784062758574");
  assert.equal(b.title, "十角館");
  assert.equal(b.listPrice, 695);
  assert.match(b.readOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(validateBook(b), []);
  const manual = createBook({ title: "手入力本", status: "積読" });
  assert.match(manual.id, /^manual-/);
  assert.ok(validateBook(createBook({ title: "" })).length > 0);
  assert.equal(totalSavings([b, manual, { status: "読了", listPrice: null }, { status: "読書中", listPrice: 999 }]), 695);
});

test("toIntOrNull / applyStatusRules", () => {
  assert.equal(toIntOrNull("1,200円"), 1200);
  assert.equal(toIntOrNull("１２００"), 1200);
  assert.equal(toIntOrNull(""), null);
  assert.equal(toIntOrNull("abc"), null);
  assert.equal(applyStatusRules({ status: "読了", readOn: "" }, "2026-11-28").readOn, "2026-11-28");
  assert.equal(applyStatusRules({ status: "積読", readOn: "" }, "2026-11-28").readOn, "");
});

test("parseOpenBd: 叢書の通し番号（volume）は書名に付けない", () => {
  const e = (summary) => ({ summary: { isbn: "9784041026229", publisher: "", cover: "", author: "", ...summary }, onix: {} });
  assert.equal(parseOpenBd(e({ title: "小説君の名は。", volume: "し57-3", series: "角川文庫" })).title, "小説君の名は。");
  assert.equal(parseOpenBd(e({ title: "ある全集", volume: "第2巻", series: "" })).title, "ある全集 第2巻");
});
