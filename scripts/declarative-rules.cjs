// Standalone syntax checks: publishing never loads or executes host code.
function validRuleUrlPath(path) {
  if (typeof path !== "string") return false;
  try {
    const decoded = decodeURIComponent(path);
    return (
      !path.startsWith("/") &&
      path === path.trim() &&
      !path.includes(":") &&
      ![path, decoded].some((value) =>
        Array.from(value).some(
          (char) =>
            char === "\\" ||
            char.charCodeAt(0) < 32 ||
            char.charCodeAt(0) === 127,
        ),
      ) &&
      !decoded.split(/[/?#]/).includes("..")
    );
  } catch {
    return false;
  }
}
// 集中维护与宿主 protocolCapabilities 对齐的声明式协议能力矩阵，供全量 handler 校验与能力特性校验复用
const PROTOCOL_CAPABILITIES = Object.freeze({
  chat: {
    protocol: "openai-chat-completions",
    stream: true,
    modalities: ["text", "image", "audio"],
  },
  translate: {
    protocol: "openai-chat-completions",
    protocols: ["openai-chat-completions", "dashscope-mt-uni"],
    stream: true,
    modalities: ["text"],
    batch: true,
    protocolOverrides: {
      "dashscope-mt-uni": { stream: false },
    },
  },
  summarize: {
    protocol: "openai-chat-completions",
    stream: true,
    modalities: ["text"],
  },
  dictionary: {
    protocol: "openai-chat-completions",
    stream: true,
    modalities: ["text"],
  },
  detectLanguage: { protocol: "openai-chat-completions", modalities: ["text"] },
  suggest: { protocol: "openai-chat-completions", modalities: ["text"] },
  segmentSubtitle: {
    protocol: "openai-chat-completions",
    modalities: ["text"],
  },
  evaluate: { protocol: "openai-chat-completions", modalities: ["text"] },
  recognizeText: {
    protocol: "openai-chat-completions",
    protocols: ["openai-chat-completions", "paddleocr-async-v2"],
    modalities: ["image"],
    coordinates: true,
  },
  parseImage: {
    protocol: "openai-chat-completions",
    protocols: [
      "openai-chat-completions",
      "dashscope-omni-vision",
      "paddleocr-async-v2",
    ],
    modalities: ["image"],
    coordinates: true,
    protocolOverrides: {
      "dashscope-omni-vision": { coordinates: false },
    },
  },
  analyzeLayout: {
    protocol: "openai-chat-completions",
    modalities: ["image"],
    coordinates: true,
  },
  transcribe: {
    protocol: "openai-audio-transcriptions",
    protocols: [
      "openai-audio-transcriptions",
      "openai-audio-transcriptions-json",
      "dashscope-multimodal-asr",
      "dashscope-omni-transcribe",
    ],
    modalities: ["audio"],
    timestamps: true,
    protocolOverrides: {
      "dashscope-omni-transcribe": { timestamps: false },
    },
  },
  synthesizeSpeech: { protocol: "openai-audio-speech", modalities: ["text"] },
});

const ALLOWED_PROTOCOLS = Object.freeze(
  Object.fromEntries(
    Object.entries(PROTOCOL_CAPABILITIES).map(([task, cap]) => [
      task,
      cap.protocols || [cap.protocol],
    ]),
  ),
);

function getProtocolCapabilities(task, protocol) {
  if (typeof task !== "string" || !Object.hasOwn(PROTOCOL_CAPABILITIES, task))
    return undefined;
  const base = PROTOCOL_CAPABILITIES[task];
  const override = protocol ? base.protocolOverrides?.[protocol] : undefined;
  return override ? { ...base, ...override } : base;
}

function isAllowedProtocolTask(task, protocol) {
  return (
    typeof task === "string" &&
    Object.hasOwn(ALLOWED_PROTOCOLS, task) &&
    ALLOWED_PROTOCOLS[task].includes(protocol)
  );
}

function validateRules(rules, fields) {
  const fail = (valid, message) => {
    if (!valid)
      throw Object.assign(new Error(message), { code: "INVALID_PACKAGE" });
  };
  const object = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const unsafe = new Set(["__proto__", "prototype", "constructor"]);
  const path = (value, roots) =>
    typeof value === "string" &&
    /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[\d+\])+$/.test(value) &&
    roots.includes(value.split(/[.[]/)[0]) &&
    !value
      .replace(/\[(\d+)\]/g, ".$1")
      .split(".")
      .some((key) => unsafe.has(key));
  const secret = (key) =>
    fields.some(
      (field) =>
        field.key === key && (field.isSecret || field.type === "password"),
    );
  const nonsecret = (value) =>
    !value.startsWith("config.") || !secret(value.slice(7).split(/[.[]/)[0]);
  function node(value, mode, depth = 0) {
    fail(depth <= 32, "Rule nesting limit exceeded");
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value))
      return value.forEach((item) => node(item, mode, depth + 1));
    const keys = Object.keys(value);
    if (Object.hasOwn(value, "$ref")) {
      const roots =
        mode === "response"
          ? ["response"]
          : mode === "http"
            ? ["input", "config", "resources"]
            : ["input", "config"];
      fail(
        path(value.$ref, roots) &&
          keys.every((key) =>
            [
              "$ref",
              "fallbackRef",
              "omitIfEmpty",
              "omitValues",
              "transform",
            ].includes(key),
          ),
        "Invalid field reference",
      );
      fail(nonsecret(value.$ref), "Secrets require $secret references");
      if (Object.hasOwn(value, "fallbackRef"))
        fail(
          mode !== "response" &&
            path(value.$ref, ["input", "config"]) &&
            path(value.fallbackRef, ["input", "config"]) &&
            nonsecret(value.fallbackRef),
          "Invalid fallback reference",
        );
      fail(
        value.omitIfEmpty === undefined ||
          typeof value.omitIfEmpty === "boolean",
        "Invalid omission flag",
      );
      fail(
        value.omitValues === undefined || Array.isArray(value.omitValues),
        "Invalid omission values",
      );
      fail(
        value.transform === undefined ||
          value.transform === "languages.toIso6391",
        "Unsupported transform",
      );
      return;
    }
    if (Object.hasOwn(value, "$if")) {
      const condition = value.$if;
      fail(
        mode === "protocol" &&
          object(condition) &&
          keys.every((key) => ["$if", "then", "else"].includes(key)) &&
          Object.keys(condition).every((key) =>
            ["$ref", "equals", "in", "startsWith", "caseInsensitive"].includes(
              key,
            ),
          ),
        "Invalid condition",
      );
      const field = fields.find(
        (field) => `config.${field.key}` === condition.$ref,
      );
      const operators = ["equals", "in", "startsWith"].filter((op) =>
        Object.hasOwn(condition, op),
      );
      fail(operators.length <= 1, "Invalid condition matcher");
      fail(
        condition.caseInsensitive === undefined ||
          typeof condition.caseInsensitive === "boolean",
        "Invalid caseInsensitive flag",
      );
      const isNonEmptyStrings = (arr) =>
        Array.isArray(arr) &&
        arr.length > 0 &&
        arr.length <= 64 &&
        arr.every((item) => typeof item === "string" && item.length > 0);
      const matcherValid =
        operators.length === 0
          ? field?.type === "boolean"
          : operators[0] === "equals"
            ? (field?.type === "select" &&
                (field.options || []).some(
                  (option) => option.value === condition.equals,
                )) ||
              (field?.type === "text" && typeof condition.equals === "string")
            : ["text", "select"].includes(field?.type) &&
              isNonEmptyStrings(condition[operators[0]]);
      fail(field && !secret(field.key) && matcherValid, "Invalid condition setting");
      fail(
        Object.hasOwn(value, "then") || Object.hasOwn(value, "else"),
        "Missing condition branch",
      );
      for (const branch of ["then", "else"])
        if (Object.hasOwn(value, branch)) node(value[branch], mode, depth + 1);
      return;
    }
    if (mode === "http" && Object.hasOwn(value, "$secret")) {
      fail(
        keys.length === 1 && secret(value.$secret),
        "Invalid secret reference",
      );
      return;
    }
    if (mode === "http" && Object.hasOwn(value, "$asset")) {
      fail(
        keys.length === 1 && path(value.$asset, ["input"]),
        "Invalid asset reference",
      );
      return;
    }
    if (mode === "http" && Object.hasOwn(value, "$url")) {
      const url = value.$url;
      fail(
        keys.length === 1 &&
          object(url) &&
          Object.keys(url).every((key) => ["base", "path"].includes(key)) &&
          path(url.base, ["config"]) &&
          nonsecret(url.base) &&
          validRuleUrlPath(url.path),
        "Invalid URL rule",
      );
      return;
    }
    for (const [key, item] of Object.entries(value)) {
      fail(
        !unsafe.has(key) && !key.startsWith("$") && key !== "fallbackRef",
        "Unknown or unsafe operator",
      );
      node(item, mode, depth + 1);
    }
  }
  for (const rule of Object.values(rules.handlers)) {
    fail(object(rule), "Invalid handler");
    if (rules.format === "http") {
      fail(
        object(rule.request) && ["json", "asset"].includes(rule.response?.kind),
        "Invalid HTTP rule",
      );
      node(rule.request, "http");
      node(rule.response.map, "response");
    } else {
      // 全量校验所有 protocol handler（包含未被 capability 引用的 handler），与宿主 parseProviderJson 保持一致
      fail(
        isAllowedProtocolTask(rule.task, rule.protocol),
        "Unsupported protocol or task",
      );
      fail(object(rule.request), "Invalid protocol request");
      if (rule.options !== undefined) {
        fail(
          object(rule.options) &&
            Object.keys(rule.options).every((key) =>
              [
                "imageOrder",
                "resultFormat",
                "responseFormat",
                "includeLanguage",
                "includeTimestampGranularities",
              ].includes(key),
            ),
          "Invalid protocol options",
        );
        fail(
          rule.options.imageOrder === undefined ||
            ["before-text", "after-text"].includes(rule.options.imageOrder),
          "Invalid imageOrder option",
        );
        fail(
          rule.options.resultFormat === undefined ||
            ["text", "markdown"].includes(rule.options.resultFormat),
          "Invalid resultFormat option",
        );
        fail(
          rule.options.responseFormat === undefined ||
            ["default", "json", "verbose_json", "omit"].includes(
              rule.options.responseFormat,
            ),
          "Invalid responseFormat option",
        );
        fail(
          rule.options.includeLanguage === undefined ||
            typeof rule.options.includeLanguage === "boolean",
          "Invalid includeLanguage option",
        );
        fail(
          rule.options.includeTimestampGranularities === undefined ||
            typeof rule.options.includeTimestampGranularities === "boolean",
          "Invalid includeTimestampGranularities option",
        );
      }
      node(rule.request.baseUrl, "protocol");
      node(rule.request.model, "protocol");
      if (rule.request.auth !== undefined) {
        fail(
          rule.request.auth?.type === "bearer" &&
            object(rule.request.auth.secret) &&
            Object.keys(rule.request.auth.secret).length === 1 &&
            secret(rule.request.auth.secret.$secret),
          "Invalid protocol auth",
        );
      }
      node(rule.request.parameters, "protocol");
    }
  }
}
validateRules.PROTOCOL_CAPABILITIES = PROTOCOL_CAPABILITIES;
validateRules.ALLOWED_PROTOCOLS = ALLOWED_PROTOCOLS;
validateRules.getProtocolCapabilities = getProtocolCapabilities;
validateRules.isAllowedProtocolTask = isAllowedProtocolTask;
module.exports = validateRules;
