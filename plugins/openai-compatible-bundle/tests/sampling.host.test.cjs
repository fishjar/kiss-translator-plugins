const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("../../../tests/support/declarative-host.cjs");

test("translate sends strict gpt-6 reasoning_effort and conditional translationTemperature", async () => {
  const cases = [
    ["gpt-6", "low", undefined],
    ["gpt-6.1", "low", undefined],
    ["gpt-6-luna", "none", 0.7],
    ["gpt-6-luna-2026-12-01", "none", 0.7],
    ["gpt-6-sol", "none", 0.7],
    ["gpt-6-sol-2026-12-01", "none", 0.7],
    ["gpt-6-astra", "low", undefined],
    ["gpt-6-lunatic", "low", undefined],
    ["gpt-60", undefined, 0.7],
    ["gpt-60-test", undefined, 0.7],
    ["gpt-6custom", undefined, 0.7],
    ["other-model", undefined, 0.7],
  ];

  for (const [model, expectedEffort, expectedTemp] of cases) {
    const f = fixture("openai-compatible-bundle", "chat-completions", {
      model,
      translationTemperature: 0.7,
    });
    await f.invoke("translate", {
      items: [{ id: "1", text: "Hello" }],
      sourceLanguage: "en",
      targetLanguage: "zh-CN",
    });
    const body = JSON.parse(f.calls.at(-1).init.body);
    assert.equal(body.reasoning_effort, expectedEffort, `effort for ${model}`);
    assert.equal(body.temperature, expectedTemp, `temperature for ${model}`);
  }
});

test("chat, dictionary, and segmentSubtitle never read translationTemperature", async () => {
  for (const model of ["gpt-6-luna", "gpt-60-test", "other-model"]) {
    const f = fixture("openai-compatible-bundle", "chat-completions", {
      model,
      translationTemperature: 0.7,
    });
    await f.invoke("chat", {
      messages: [{ role: "user", content: "Hello" }],
    });
    assert.equal(
      JSON.parse(f.calls.at(-1).init.body).temperature,
      undefined,
      `chat temperature for ${model}`,
    );

    await f.invoke("dictionary", { text: "bank", language: "zh" });
    assert.equal(
      JSON.parse(f.calls.at(-1).init.body).temperature,
      undefined,
      `dictionary temperature for ${model}`,
    );

    f.respond(() =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                groups: [{ ids: ["1"], text: "Hello" }],
              }),
            },
            finish_reason: "stop",
          },
        ],
      }),
    );
    await f.invoke("segmentSubtitle", {
      items: [{ id: "1", text: "Hello" }],
      language: "en",
    });
    assert.equal(
      JSON.parse(f.calls.at(-1).init.body).temperature,
      undefined,
      `segmentSubtitle temperature for ${model}`,
    );
  }
});
