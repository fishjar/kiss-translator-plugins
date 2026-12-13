const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const doc = require("../services/doc-parsing.json");
const ocr = require("../services/text-ocr.json");

test("PaddleOCR services declare paddleocr-async-v2 protocol handlers", () => {
  const docService = manifest.services.find((item) => item.id === "doc-parsing");
  const ocrService = manifest.services.find((item) => item.id === "text-ocr");
  assert.equal(docService.implementation.kind, "declarative");
  assert.equal(ocrService.implementation.kind, "declarative");
  assert.equal(doc.format, "protocol");
  assert.equal(doc.handlers.parseImage.protocol, "paddleocr-async-v2");
  assert.equal(ocr.format, "protocol");
  assert.equal(ocr.handlers.recognizeText.protocol, "paddleocr-async-v2");
});
