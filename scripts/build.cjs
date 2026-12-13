const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pruneRetired } = require("./prune-retired.cjs");

const root = path.resolve(__dirname, "..");
const base = "https://raw.githubusercontent.com/fishjar/kiss-translator-plugins/dist";

const ICON_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/** 将插件源码目录内联合成为单文件纯声明式 manifest.json */
function buildPackage(folder) {
  const { readPackageDirectory, validatePackageFiles } = require("./package-files.cjs");
  const content = readPackageDirectory(folder);
  const manifest = validatePackageFiles(content);

  let iconFile;
  let inlineIcon;
  if (typeof manifest.icon === "string") {
    const extension = path.extname(manifest.icon).toLowerCase();
    const iconBytes = content[manifest.icon];
    if (!ICON_MIME[extension] || iconBytes.length > 256 * 1024)
      throw new Error("Icon must be a PNG, JPEG or WebP under 256 KiB");
    iconFile = {
      bytes: iconBytes,
      relative: `${manifest.id}/${manifest.version}.icon${extension}`,
    };
    inlineIcon = {
      data: iconBytes.toString("base64"),
      mimeType: ICON_MIME[extension],
    };
  }

  let inlineResources;
  if (Array.isArray(manifest.resources) && manifest.resources.length) {
    inlineResources = {};
    for (const resource of manifest.resources) {
      inlineResources[resource.id] = {
        data: content[resource.path].toString("base64"),
        mimeType: resource.mimeType,
      };
    }
  }

  const services = manifest.services.map((service) => {
    const rules = service.implementation.rules
      ? service.implementation.rules
      : JSON.parse(content[service.implementation.entry].toString("utf8"));
    return {
      ...service,
      implementation: {
        kind: "declarative",
        rules,
      },
    };
  });

  const { resources: _rawRes, icon: _rawIcon, ...manifestRest } = manifest;
  const bundled = {
    ...manifestRest,
    ...(inlineIcon && { icon: inlineIcon }),
    ...(inlineResources && { resources: inlineResources }),
    services,
  };

  const bytes = Buffer.from(JSON.stringify(bundled, null, 2) + "\n", "utf8");
  if (bytes.length > 2 * 1024 * 1024) throw new Error("Package exceeds 2 MiB");
  const relative = `${manifest.id}/${manifest.version}.json`;

  return {
    bytes,
    relative,
    icon: iconFile,
    item: {
      id: manifest.id,
      name: manifest.name,
      nameI18n: manifest.nameI18n,
      description: manifest.description,
      descriptionI18n: manifest.descriptionI18n,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      ...(manifest.freeTier !== undefined && { freeTier: manifest.freeTier }),
      ...(manifest.kind !== undefined && { kind: manifest.kind }),
      capabilities: [
        ...new Set(
          manifest.services.flatMap((service) =>
            Object.keys(service.capabilities),
          ),
        ),
      ],
      downloadUrl: `${base}/${relative}`,
      ...(iconFile && { iconUrl: `${base}/${iconFile.relative}` }),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}

function build(projectRoot = root) {
  const dist = path.join(projectRoot, "dist");
  // v2 声明式纯 JSON 目录独立发布为 catalog-v2.json，保留历史 catalog.json 与 .zip 以兼容旧版客户端
  const previousFile = path.join(dist, "catalog-v2.json");
  const legacyCatalogFile = path.join(dist, "catalog.json");
  const previous = fs.existsSync(previousFile)
    ? JSON.parse(fs.readFileSync(previousFile, "utf8"))
    : fs.existsSync(legacyCatalogFile)
      ? JSON.parse(fs.readFileSync(legacyCatalogFile, "utf8"))
      : { schemaVersion: 2, plugins: [] };
  if (![1, 2].includes(previous.schemaVersion) || !Array.isArray(previous.plugins))
    throw new Error("Unsupported previous catalog");
  const packages = fs
    .readdirSync(path.join(projectRoot, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => buildPackage(path.join(projectRoot, "plugins", entry.name)));
  const ids = new Set();
  for (const pack of packages) {
    if (ids.has(pack.item.id)) throw new Error("Duplicate plugin ID");
    ids.add(pack.item.id);
    const old = previous.plugins.find((item) => item.id === pack.item.id);
    if (old && compareVersion(pack.item.version, old.version) < 0)
      throw new Error("Plugin version cannot decrease");
    const file = path.join(dist, pack.relative);
    if (fs.existsSync(file) && !fs.readFileSync(file).equals(pack.bytes))
      throw new Error("Published content changed; increase version: " + pack.relative);
    if (
      previous.schemaVersion === 2 &&
      old?.version === pack.item.version &&
      old.sha256 !== pack.item.sha256
    )
      throw new Error("Published fingerprint changed");
  }
  pruneRetired(dist);
  for (const pack of packages) {
    const file = path.join(dist, pack.relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, pack.bytes);
    if (pack.icon)
      fs.writeFileSync(path.join(dist, pack.icon.relative), pack.icon.bytes);
  }
  const plugins = packages
    .map((pack) => pack.item)
    .sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(
    previousFile,
    JSON.stringify({ schemaVersion: 2, plugins }, null, 2) + "\n",
  );
  console.log(`Built ${packages.length} declarative JSON plugins`);
}

function compareVersion(left, right) {
  const a = left.split(".").map(Number),
    b = right.split(".").map(Number);
  return a.map((value, index) => value - b[index]).find((diff) => diff !== 0) || 0;
}

if (require.main === module) build();
module.exports = { buildPackage, compareVersion, build };
