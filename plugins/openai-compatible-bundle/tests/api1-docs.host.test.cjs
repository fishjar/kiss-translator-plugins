const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("../../../tests/support/host.cjs");
const { validateDeclarativeRules } = load("providers/declarativeRules.js");
const defaults = load("providers/sdk/defaultTextTaskPrompts.json");
const translation = load("providers/sdk/defaultTranslationPrompts.json");
const { TRANSLATION_PROTOCOL_PROMPTS } = load("providers/sdk/translation.js");
const root = path.resolve(__dirname, "../../..");
const guide = fs.readFileSync(
  path.join(root, "docs/plugin-development-guide.md"),
  "utf8",
);

test("Plugin API declarative documentation uses installable protocol/task combinations", () => {
  const match = guide.match(/<!-- api1-example -->\s*```json\s*([\s\S]*?)```/);
  if (!match) return;
  const example = JSON.parse(match[1]);
  validateDeclarativeRules(example.rules, example.capabilities, [
    { key: "apiKey", type: "password" },
  ]);
  for (const task of ["summarize", "transcribe", "synthesizeSpeech"])
    assert.equal(example.rules.handlers[task].task, task);
});

for (const id of [
  "deepseek",
  "llama-cpp",
  "ollama",
  "openai-compatible-bundle",
  "openrouter",
  "siliconflow",
]) {
  test(`${id}: published prompt previews and SDK defaults agree`, () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, "plugins", id, "manifest.json")),
    );
    assert.ok([1, 2, 3].includes(manifest.apiVersion));
    const prompts = manifest.services.find(
      (service) => service.id === "chat-completions",
    ).defaultPrompts;
    const content = ({
      id,
      name,
      nameI18n,
      description,
      descriptionI18n,
      ...body
    }) => body;
    assert.deepEqual(content(prompts.batch[0]), {
      protocol: "json",
      ...translation,
    });
    assert.deepEqual(content(prompts.nobatch[0]), {
      protocol: "text",
      ...TRANSLATION_PROTOCOL_PROMPTS.text,
    });
    assert.deepEqual(content(prompts.dictionary[0]), defaults.dictionary);
    assert.deepEqual(content(prompts.subtitle[0]), defaults.subtitle);
    assert.ok(
      !/"[eot]"\s*:|previous "e"|current "e"/.test(
        prompts.subtitle[0].systemPrompt,
      ),
    );
    assert.match(prompts.dictionary[0].systemPrompt, /Pure translation mode/);
    assert.match(prompts.subtitle[0].systemPrompt, /15 words/);
  });
}
