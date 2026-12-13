const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const asr = require("../services/asr.json");
const omni = require("../services/omni.json");

test("Qianwen media services declare built-in DashScope protocols", () => {
  assert.equal(manifest.apiVersion, 3);
  assert.equal(asr.format, "protocol");
  assert.equal(asr.handlers.transcribe.protocol, "dashscope-multimodal-asr");
  assert.equal(omni.format, "protocol");
  assert.equal(
    omni.handlers.transcribeOmni.protocol,
    "dashscope-omni-transcribe",
  );
  assert.equal(omni.handlers.parseImage.protocol, "dashscope-omni-vision");
});
