const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const transcribe = require("../services/transcribe.json");
const xingchen = require("../services/xingchen-transcribe.json");

test("SiliconFlow ASR services declare audio inputModalities and declarative rules", () => {
  const qwenAsr = manifest.services.find((item) => item.id === "transcriptions");
  const xcAsr = manifest.services.find(
    (item) => item.id === "xingchen-transcriptions",
  );
  assert.deepEqual(qwenAsr.capabilities.transcribe.inputModalities, ["audio"]);
  assert.deepEqual(xcAsr.capabilities.transcribe.inputModalities, ["audio"]);
  assert.equal(transcribe.format, "protocol");
  assert.equal(xingchen.format, "protocol");
});
