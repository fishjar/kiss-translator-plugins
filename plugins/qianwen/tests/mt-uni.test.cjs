const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");
const mtUni = require("../services/mt-uni.json");

test("Qianwen MT-Uni declares dashscope-mt-uni protocol handler", () => {
  const service = manifest.services.find((item) => item.id === "mt-uni");
  assert.deepEqual(service.implementation, {
    kind: "declarative",
    entry: "services/mt-uni.json",
  });
  assert.equal(mtUni.format, "protocol");
  assert.equal(mtUni.handlers.translate.protocol, "dashscope-mt-uni");
  assert.equal(mtUni.handlers.translate.task, "translate");
});
