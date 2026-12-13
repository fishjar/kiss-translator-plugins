const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePackageFiles } = require("../scripts/package-files.cjs");

test("publisher validates optional free tiers", () => {
  for (const freeTier of [undefined, "free", "quota-limited", "some-models", "time-limited"]) {
    const f = fixture(); f.manifest.freeTier = freeTier;
    assert.doesNotThrow(f.check);
  }
  for (const freeTier of [true, "yes", "constructor", 1, null]) {
    const f = fixture(); f.manifest.freeTier = freeTier;
    assert.throws(f.check, /freeTier/);
  }
});

test("publisher rejects encoded traversal and malformed relative URL paths", () => {
  for (const path of [
    "../speech",
    "%2e%2e/speech",
    ".%2E/speech",
    "nested/%2E%2e/speech",
    "nested\\speech",
    "\\\\other.invalid/speech",
    "audio/%5cspeech",
    "audio/\nspeech",
    "audio/%00speech",
    "audio/%7fspeech",
    "audio/%zz",
    "/speech",
    "https://other.invalid/speech",
  ]) {
    const f = fixture();
    f.rule.request.url = { $url: { base: "config.baseUrl", path } };
    assert.throws(f.check, undefined, path);
  }
  for (const path of [
    "audio/speech",
    "./audio/speech",
    "audio/speech?mode=pcm",
  ]) {
    const f = fixture();
    f.rule.request.url = { $url: { base: "config.baseUrl", path } };
    assert.doesNotThrow(f.check);
  }
});

function fixture(format = "http") {
  const reference = { $ref: "input.voice", fallbackRef: "config.voice" };
  const rule =
    format === "http"
      ? {
          request: { body: { voice: reference } },
          response: { kind: "json", map: { text: { $ref: "response.text" } } },
        }
      : {
          protocol: "openai-chat-completions",
          task: "chat",
          request: {
            baseUrl: "https://example.invalid",
            model: "test",
            auth: { type: "bearer", secret: { $secret: "apiKey" } },
            parameters: { temperature: reference },
          },
        };
  const rules = { format, handlers: { chat: rule } };
  const manifest = {
    apiVersion: 1,
    id: "api-test",
    version: "1.0.0",
    services: [
      {
        id: "chat",
        implementation: { kind: "declarative", entry: "chat.json" },
        settings: [
          { key: "voice", type: "text" },
          { key: "apiKey", type: "password" },
        ],
        capabilities: { chat: { handler: "chat" } },
      },
    ],
  };
  const check = () =>
    validatePackageFiles({
      "manifest.json": Buffer.from(JSON.stringify(manifest)),
      "chat.json": Buffer.from(JSON.stringify(rules)),
    });
  return { manifest, rules, rule, reference, check };
}

test("publisher requires numeric API 1, 2 or 3 and rejects removed version fields", () => {
  const f = fixture();
  assert.doesNotThrow(f.check);
  f.manifest.apiVersion = 2;
  assert.doesNotThrow(f.check);
  f.manifest.apiVersion = 3;
  assert.doesNotThrow(f.check);
  for (const apiVersion of [
    undefined,
    null,
    "1",
    "2",
    "3",
    0,
    -1,
    1.5,
    4,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    f.manifest.apiVersion = apiVersion;
    assert.throws(f.check);
  }
  for (const field of ["manifestVersion", "rulesVersion"]) {
    const next = fixture();
    next.manifest[field] = 1;
    assert.throws(next.check);
  }
});

test("publisher validates fixed model declarations", () => {
  const f = fixture();
  const service = f.manifest.services[0];
  service.modelField = "voice";
  service.allowCustomModel = false;
  assert.throws(f.check, /non-empty list/);
  service.models = [{ id: "model-a" }];
  assert.doesNotThrow(f.check);
  service.settings[0].defaultValue = "unknown";
  assert.throws(f.check, /Default model/);
  service.settings[0].defaultValue = "model-a";
  assert.doesNotThrow(f.check);
  service.allowCustomModel = "false";
  assert.throws(f.check, /Invalid allowCustomModel/);
});

for (const format of ["http", "protocol"]) {
  test(`${format} publisher checks fallback references without a host`, () => {
    assert.doesNotThrow(fixture(format).check);
    for (const fallbackRef of [
      null,
      1,
      {},
      "response.voice",
      "config.constructor",
      "input.voice || config.voice",
      "config.apiKey",
    ]) {
      const f = fixture(format);
      f.reference.fallbackRef = fallbackRef;
      assert.throws(f.check);
    }
    for (const $ref of ["config.apiKey", "resources.voice"]) {
      const f = fixture(format);
      f.reference.$ref = $ref;
      assert.throws(f.check);
    }
    for (const change of [
      { format: undefined },
      { format: "unknown" },
      { rulesVersion: 1 },
      { manifestVersion: 1 },
    ]) {
      const f = fixture(format);
      Object.assign(f.rules, change);
      assert.throws(f.check);
    }
  });
}

test("publisher rejects response and condition fallback", () => {
  const f = fixture();
  f.rule.response.map.text.fallbackRef = "config.voice";
  assert.throws(f.check);
  const p = fixture("protocol");
  p.rule.request.parameters.temperature = {
    $if: { $ref: "config.enabled", fallbackRef: "input.voice" },
    then: 1,
  };
  assert.throws(p.check);
});


test("publisher restricts image features to boolean parseImage declarations", () => {
  const original = require("../plugins/index-translate/manifest.json");
  const fs = require("node:fs"), path = require("node:path");
  for (const [capability, feature] of [["parseImage", "includesTranslation"], ["parseImage", "includesLayout"], ["translate", "includesLayout"]]) {
    const manifest = JSON.parse(JSON.stringify(original));
    const service = manifest.services.find((s) => s.capabilities[capability]);
    service.capabilities[capability][feature] = capability === "parseImage" ? "yes" : true;
    const files = { "manifest.json": Buffer.from(JSON.stringify(manifest)) };
    for (const s of manifest.services) files[s.implementation.entry] = fs.readFileSync(path.join(__dirname, "../plugins/index-translate", s.implementation.entry));
    files[manifest.icon] = fs.readFileSync(path.join(__dirname, "../plugins/index-translate", manifest.icon));
    assert.throws(() => validatePackageFiles(files), /Invalid image feature/);
  }
});

test("publisher enforces protocol-specific capability restrictions matching host", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const qianwenDir = path.join(__dirname, "../plugins/qianwen");
  const original = JSON.parse(
    fs.readFileSync(path.join(qianwenDir, "manifest.json"), "utf8"),
  );
  const loadFiles = (manifest) => {
    const files = { "manifest.json": Buffer.from(JSON.stringify(manifest)) };
    for (const s of manifest.services) {
      files[s.implementation.entry] = fs.readFileSync(
        path.join(qianwenDir, s.implementation.entry),
      );
    }
    if (manifest.icon) {
      files[manifest.icon] = fs.readFileSync(path.join(qianwenDir, manifest.icon));
    }
    return files;
  };

  // 1. dashscope-mt-uni 禁止声明 stream
  const mtStream = JSON.parse(JSON.stringify(original));
  mtStream.services
    .find((s) => s.id === "mt-uni")
    .capabilities.translate.outputModes = ["complete", "stream"];
  assert.throws(
    () => validatePackageFiles(loadFiles(mtStream)),
    /Unsupported protocol capability features \(stream\).*dashscope-mt-uni/,
  );

  // 2. dashscope-omni-transcribe 禁止声明 timestamps
  const omniTs = JSON.parse(JSON.stringify(original));
  omniTs.services
    .find((s) => s.id === "omni")
    .capabilities.transcribe.timestamps = true;
  assert.throws(
    () => validatePackageFiles(loadFiles(omniTs)),
    /Unsupported protocol capability features \(timestamps\).*dashscope-omni-transcribe/,
  );

  // 3. dashscope-omni-vision 禁止声明 coordinates
  const omniCoord = JSON.parse(JSON.stringify(original));
  omniCoord.services
    .find((s) => s.id === "omni")
    .capabilities.parseImage.coordinates = true;
  assert.throws(
    () => validatePackageFiles(loadFiles(omniCoord)),
    /Unsupported protocol capability features \(coordinates\).*dashscope-omni-vision/,
  );
});
test("publisher validates Origin rewrite declarations independently of the host", () => {
  for (const invalid of [
    null, "https://a.example", ["https://a.example/path"],
    ["https://b.example"], ["https://*.example"],
  ]) {
    const f = fixture();
    f.manifest.permissions = {
      network: ["https://a.example", "https://*.example"],
      originRewrite: invalid,
    };
    assert.throws(f.check, /Origin/);
  }
  const f = fixture();
  f.manifest.permissions = {
    network: ["https://a.example"],
    originRewrite: ["https://a.example", "https://a.example"],
  };
  assert.doesNotThrow(f.check);
});
