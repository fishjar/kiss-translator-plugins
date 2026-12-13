const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { check } = require("../scripts/check.cjs");
const { buildPackage } = require("../scripts/build.cjs");
const { packagePaths, readPackageJson } = require("../scripts/package-files.cjs");

test("publisher requires prompt arrays with stable unique IDs and task-specific protocols", () => {
  const manifest = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../plugins/siliconflow/manifest.json"),
      "utf8",
    ),
  );
  const service = manifest.services.find(
    (entry) => entry.id === "deepseek-ocr",
  );
  const prompt = service.defaultPrompts.vlm[0];
  for (const vlm of [
    prompt,
    [],
    [prompt, prompt],
    [{ ...prompt, id: "" }],
    [{ ...prompt, protocol: "json" }],
  ]) {
    service.defaultPrompts.vlm = vlm;
    assert.throws(() => packagePaths(manifest), /prompt/i);
  }
  service.defaultPrompts.vlm = [prompt];
  assert.doesNotThrow(() => packagePaths(manifest));
});

test("publisher rejects model-level capability declarations", () => {
  const manifest = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../plugins/siliconflow/manifest.json"),
      "utf8",
    ),
  );
  const service = manifest.services.find(
    (entry) => entry.id === "transcriptions",
  );
  assert.doesNotThrow(() => packagePaths(manifest));
  for (const capabilities of [
    {},
    { transcribe: { timestamps: false } },
    null,
  ]) {
    service.models[0].capabilities = capabilities;
    assert.throws(() => packagePaths(manifest), /separate services/);
  }
});

test("declarative package rejects legacy script services and oversized JSON payloads", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiss-declarative-limits-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const scriptManifest = {
    apiVersion: 2,
    id: "script-rejected",
    name: "Script Rejected",
    version: "1.0.0",
    services: [
      {
        id: "chat",
        implementation: { kind: "script", entry: "chat.js" },
        capabilities: { chat: { handler: "chat" } },
      },
    ],
  };
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(scriptManifest));
  assert.throws(() => buildPackage(dir), /declarative/i);

  const bigManifest = {
    apiVersion: 3,
    id: "size-test",
    name: "Size Test",
    version: "1.0.0",
    description: "x".repeat(2 * 1024 * 1024),
    services: [
      {
        id: "chat",
        implementation: {
          kind: "declarative",
          rules: {
            format: "protocol",
            handlers: {
              chat: {
                protocol: "openai-chat-completions",
                task: "chat",
                request: { baseUrl: "https://api.example.com/v1", model: "demo" },
              },
            },
          },
        },
        capabilities: { chat: { handler: "chat" } },
      },
    ],
  };
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(bigManifest));
  assert.throws(() => buildPackage(dir), /exceeds 2 MiB/i);
});

test("standalone directory and single-file JSON checks validate declarative plugins", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiss-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const rules = {
    format: "protocol",
    handlers: {
      chat: {
        protocol: "openai-chat-completions",
        task: "chat",
        request: {
          baseUrl: { $ref: "config.baseUrl" },
          model: "demo-model",
        },
      },
    },
  };
  const manifest = {
    apiVersion: 3,
    id: "check-test",
    name: "Check Test",
    version: "1.0.0",
    permissions: {
      network: ["https://api.example.com"],
      endpointFields: ["baseUrl"],
    },
    sharedSettings: [
      {
        key: "baseUrl",
        label: "Base URL",
        type: "text",
        defaultValue: "https://api.example.com/v1",
      },
    ],
    services: [
      {
        id: "chat",
        implementation: { kind: "declarative", entry: "services/chat.json" },
        capabilities: { chat: { handler: "chat" } },
      },
    ],
  };
  fs.mkdirSync(path.join(dir, "services"), { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, "services/chat.json"), JSON.stringify(rules));

  const built = buildPackage(dir);
  const jsonFile = path.join(dir, "built.json");
  fs.writeFileSync(jsonFile, built.bytes);

  assert.deepEqual(await check(dir), await check(jsonFile));
  assert.equal(built.item.apiVersion, 3);
  assert.equal(Object.hasOwn(built.item, "kind"), false);

  for (const change of [{ kind: "page" }, { apiVersion: 99 }, { services: [] }]) {
    fs.writeFileSync(
      path.join(dir, "manifest.json"),
      JSON.stringify({ ...manifest, ...change }),
    );
    await assert.rejects(check(dir));
    const result = spawnSync(
      process.execPath,
      [path.join(__dirname, "../scripts/check.cjs"), dir],
      { encoding: "utf8" },
    );
    assert.notEqual(result.status, 0);
  }
});

test("readPackageJson rejects unreferenced protocol handlers with unsupported protocol or task", () => {
  const pack = buildPackage(path.join(__dirname, "../plugins/llama-cpp"));
  assert.doesNotThrow(() => readPackageJson(pack.bytes));

  const mutateWithUnusedHandler = (overrides) => {
    const manifest = JSON.parse(pack.bytes.toString("utf8"));
    const service = manifest.services[0];
    const templateKey = Object.keys(service.implementation.rules.handlers)[0];
    const templateHandler = service.implementation.rules.handlers[templateKey];
    service.implementation.rules.handlers.unusedProbe = {
      ...JSON.parse(JSON.stringify(templateHandler)),
      ...overrides,
    };
    return Buffer.from(JSON.stringify(manifest), "utf8");
  };

  for (const overrides of [
    { protocol: "unknown-test-protocol" },
    { task: "unknown-test-task" },
    { task: "synthesizeSpeech" },
  ]) {
    assert.throws(
      () => readPackageJson(mutateWithUnusedHandler(overrides)),
      (err) =>
        err?.code === "INVALID_PACKAGE" &&
        /Unsupported protocol or task/.test(err.message),
    );
  }
});

test("readPackageJson enforces protocol capability feature matrix and accepts all official packages", () => {
  // 校验所有正常官方插件包都能通过协议能力矩阵校验
  const pluginsDir = path.join(__dirname, "../plugins");
  for (const folder of fs.readdirSync(pluginsDir)) {
    const built = buildPackage(path.join(pluginsDir, folder));
    assert.doesNotThrow(
      () => readPackageJson(built.bytes),
      `Expected official plugin ${folder} to pass readPackageJson`,
    );
  }

  // 负向回归：针对 chat 能力的非法特性组合（batch / timestamps / coordinates / outputModes / inputModalities）
  const llamaPack = buildPackage(path.join(pluginsDir, "llama-cpp"));
  for (const patch of [
    { batch: { supported: true } },
    { timestamps: true },
    { coordinates: true },
    { outputModes: ["unknown"] },
    { inputModalities: ["video"] },
  ]) {
    const manifest = JSON.parse(llamaPack.bytes.toString("utf8"));
    Object.assign(manifest.services[0].capabilities.chat, patch);
    assert.throws(
      () => readPackageJson(Buffer.from(JSON.stringify(manifest), "utf8")),
      (err) =>
        err?.code === "INVALID_PACKAGE" &&
        /Unsupported protocol capability features/.test(err.message),
      `Expected chat patch ${JSON.stringify(patch)} to be rejected`,
    );
  }

  // 负向回归：针对特定协议覆写与非文本模态限制
  const makeProtocolManifest = (task, protocol, capabilityPatch) =>
    Buffer.from(
      JSON.stringify({
        apiVersion: 3,
        id: "feature-matrix-test",
        name: "Feature Matrix Test",
        version: "1.0.0",
        services: [
          {
            id: "svc",
            implementation: {
              kind: "declarative",
              rules: {
                format: "protocol",
                handlers: {
                  main: {
                    protocol,
                    task,
                    request: {
                      baseUrl: "https://api.example.com/v1",
                      model: "demo",
                    },
                  },
                },
              },
            },
            capabilities: {
              [task]: {
                handler: "main",
                ...capabilityPatch,
              },
            },
          },
        ],
      }),
      "utf8",
    );

  for (const [task, protocol, patch] of [
    ["translate", "dashscope-mt-uni", { outputModes: ["stream"] }],
    ["translate", "openai-chat-completions", { inputModalities: ["image"] }],
    ["detectLanguage", "openai-chat-completions", { outputModes: ["stream"] }],
    ["parseImage", "dashscope-omni-vision", { coordinates: true }],
    ["transcribe", "dashscope-omni-transcribe", { timestamps: true }],
    ["transcribe", "openai-audio-transcriptions", { inputModalities: ["text"] }],
  ]) {
    assert.throws(
      () => readPackageJson(makeProtocolManifest(task, protocol, patch)),
      (err) =>
        err?.code === "INVALID_PACKAGE" &&
        /Unsupported protocol capability features/.test(err.message),
      `Expected ${task}/${protocol} with ${JSON.stringify(patch)} to be rejected`,
    );
  }

  // 正向核对：合法的 protocol capability 特性组合应被接受
  assert.doesNotThrow(() =>
    readPackageJson(
      makeProtocolManifest("translate", "openai-chat-completions", {
        batch: { supported: true },
        outputModes: ["complete", "stream"],
        inputModalities: ["text"],
      }),
    ),
  );
  assert.doesNotThrow(() =>
    readPackageJson(
      makeProtocolManifest("parseImage", "openai-chat-completions", {
        coordinates: true,
        inputModalities: ["image"],
      }),
    ),
  );
  assert.doesNotThrow(() =>
    readPackageJson(
      makeProtocolManifest("transcribe", "openai-audio-transcriptions", {
        timestamps: true,
        inputModalities: ["audio"],
      }),
    ),
  );
});
