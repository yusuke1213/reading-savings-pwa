import test from "node:test";
import assert from "node:assert/strict";
import { classifyBarcode, cameraErrorMessage } from "../js/scanner.js";

test("classifyBarcode: 上段 ISBN だけ採用、下段は助言、その他は無視", () => {
  assert.deepEqual(classifyBarcode("9784062758574"), { isbn: "9784062758574" });
  assert.ok(classifyBarcode("1920193006950").hint);
  assert.ok(classifyBarcode("1910193006950").hint);
  assert.equal(classifyBarcode("4901234567894"), null, "一般商品の JAN");
  assert.equal(classifyBarcode("9784062758575"), null, "チェックディジット違い");
  assert.equal(classifyBarcode(""), null);
});

test("cameraErrorMessage: 主なエラー名を日本語に", () => {
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }), /許可/);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }), /見つかりません/);
  assert.match(cameraErrorMessage({ name: "NotReadableError" }), /ほかのアプリ/);
  assert.match(cameraErrorMessage(new Error("x")), /x/);
});
