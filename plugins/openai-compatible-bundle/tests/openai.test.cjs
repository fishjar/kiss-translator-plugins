const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const chat = require("../services/chat.json");
const vision = require("../services/vision.json");
const speech = require("../services/speech.json");
const transcription = require("../services/transcription.json");

test("speech and transcription declare their request and result mappings", () => {
  for (const [id, rules, handler, entry] of [
    ["speech", speech, "synthesizeSpeech", "services/speech.json"],
    ["transcriptions", transcription, "transcribe", "services/transcription.json"],
  ]) {
    const service = manifest.services.find((item) => item.id === id);
    assert.deepEqual(service.implementation, { kind: "declarative", entry });
    assert.equal(service.capabilities[handler].handler, handler);
    assert.equal(rules.format, "http");
    assert.deepEqual(rules.handlers[handler].request.auth, {
      type: "bearer",
      secret: { $secret: "apiKey" },
    });
  }
  assert.deepEqual(speech.handlers.synthesizeSpeech.response, { kind: "asset" });
  assert.deepEqual(transcription.handlers.transcribe.response, {
    kind: "json",
    errorPath: "error.message",
    map: { text: { $ref: "response.text" } },
  });
});

test("chat and vision declare strict gpt-6 boundary rules and translate-only temperature", () => {
  assert.equal(manifest.apiVersion, 3);
  assert.equal(chat.format, "protocol");
  assert.equal(vision.format, "protocol");

  // 普通 chat / dictionary / segmentSubtitle 不绑定 translationTemperature
  for (const handlerName of ["chat", "dictionary", "segmentSubtitle"]) {
    const params = chat.handlers[handlerName].request.parameters;
    assert.equal(params.temperature, undefined);
    assert.equal(params.reasoning_effort.$if.equals, "gpt-6");
    assert.deepEqual(params.reasoning_effort.else.$if.startsWith, [
      "gpt-6-",
      "gpt-6.",
    ]);
  }

  // translate 绑定 translationTemperature
  const translateParams = chat.handlers.translate.request.parameters;
  assert.equal(translateParams.reasoning_effort.$if.equals, "gpt-6");
  assert.deepEqual(translateParams.reasoning_effort.else.$if.startsWith, [
    "gpt-6-",
    "gpt-6.",
  ]);
  assert.ok(translateParams.temperature);

  const visionParams = vision.handlers.parseImage.request.parameters;
  assert.equal(visionParams.reasoning_effort.$if.equals, "gpt-6");
  assert.deepEqual(visionParams.reasoning_effort.else.$if.startsWith, [
    "gpt-6-",
    "gpt-6.",
  ]);
});
