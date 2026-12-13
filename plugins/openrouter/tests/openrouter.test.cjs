const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const transcribe = require("../services/transcribe.json");

test("OpenRouter transcriptions declares audio inputModalities and declarative protocol", () => {
  const service = manifest.services.find((item) => item.id === "transcriptions");
  assert.deepEqual(service.implementation, {
    kind: "declarative",
    entry: "services/transcribe.json",
  });
  assert.deepEqual(service.capabilities.transcribe.inputModalities, ["audio"]);
  assert.equal(transcribe.format, "protocol");
  assert.equal(transcribe.handlers.transcribe.task, "transcribe");
});
