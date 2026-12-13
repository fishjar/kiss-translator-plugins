const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const chat = require("../services/chat.json");

test("Kimi declares conditional thinking and reasoning_effort rules with omitIfEmpty", () => {
  const service = manifest.services.find((item) => item.id === "open-platform");
  assert.equal(manifest.apiVersion, 3);
  assert.deepEqual(service.implementation, {
    kind: "declarative",
    entry: "services/chat.json",
  });
  assert.equal(chat.format, "protocol");
  for (const handlerName of ["chat", "translate", "dictionary", "segmentSubtitle"]) {
    const handler = chat.handlers[handlerName];
    assert.equal(handler.protocol, "openai-chat-completions");
    assert.equal(handler.task, handlerName);
    const effortRule =
      handler.request.parameters.reasoning_effort.then.then.then;
    assert.equal(effortRule.$ref, "config.thinkingEffort");
    assert.equal(effortRule.omitIfEmpty, true);
    assert.deepEqual(effortRule.omitValues, ["_default"]);
  }
});
