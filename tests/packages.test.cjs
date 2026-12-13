const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { buildPackage, build } = require("../scripts/build.cjs");
const root = path.resolve(__dirname, "..");

test("package bytes are independent of source line endings", () => {
  const project = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "kiss-plugin-eol-"),
  );
  try {
    for (const folder of fs.readdirSync(path.join(root, "plugins"))) {
      const target = path.join(project, folder);
      fs.cpSync(path.join(root, "plugins", folder), target, { recursive: true });
      const original = buildPackage(target);
      const manifestPath = path.join(target, "manifest.json");
      const raw = fs.readFileSync(manifestPath, "utf8");
      for (const eol of ["\n", "\r\n"]) {
        fs.writeFileSync(
          manifestPath,
          raw.replace(/\r\n/g, "\n").replace(/\n/g, eol),
        );
        assert.deepEqual(
          buildPackage(target).bytes,
          original.bytes,
          `${folder}: ${JSON.stringify(eol)}`,
        );
      }
    }
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test("package bytes are independent of the builder timezone", () => {
  const { execFileSync } = require("node:child_process");
  const source = `const { buildPackage } = require(${JSON.stringify(path.join(root, "scripts/build.cjs"))}); console.log(buildPackage(${JSON.stringify(path.join(root, "plugins/deepseek"))}).item.sha256);`;
  const hash = (timezone) =>
    execFileSync(process.execPath, ["-e", source], {
      env: { ...process.env, TZ: timezone },
      encoding: "utf8",
    }).trim();
  assert.equal(hash("UTC"), hash("Asia/Shanghai"));
});

for (const folder of fs.readdirSync(path.join(root, "plugins"))) {
  test(`${folder}: deterministic declarative JSON package with inline icon and rules`, () => {
    const pack = buildPackage(path.join(root, "plugins", folder));
    assert.deepEqual(
      pack.bytes,
      buildPackage(path.join(root, "plugins", folder)).bytes,
    );
    const bundled = JSON.parse(pack.bytes.toString("utf8"));
    assert.equal(bundled.icon.mimeType, "image/png");
    const icon = Buffer.from(bundled.icon.data, "base64");
    assert.ok(icon.length <= 256 * 1024);
    assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(icon.toString("ascii", 12, 16), "IHDR");
    const iconSize = folder === "paddleocr" ? 60 : 128;
    assert.equal(icon.readUInt32BE(16), iconSize);
    assert.equal(icon.readUInt32BE(20), iconSize);
    assert.equal(bundled.id, pack.item.id);
    assert.equal(bundled.version, pack.item.version);
    assert.equal(pack.item.freeTier, bundled.freeTier);
    for (const locale of ["zh", "en", "zh_TW", "ja", "ko", "tr", "vi", "ru"]) {
      assert.ok(
        bundled.descriptionI18n[locale]?.trim(),
        `${folder}: missing ${locale} description`,
      );
      assert.equal(
        pack.item.descriptionI18n[locale],
        bundled.descriptionI18n[locale],
      );
      for (const service of bundled.services)
        assert.ok(
          service.nameI18n[locale]?.trim(),
          `${folder}/${service.id}: missing ${locale} name`,
        );
    }
    for (const service of bundled.services) {
      assert.equal(service.implementation.kind, "declarative");
      assert.ok(service.implementation.rules);
    }
    assert.ok(!bundled.services.some((service) => service.id === "signed-dictionary"));
  });
}

test("published versions cannot be replaced or downgraded", () => {
  const project = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "kiss-plugin-build-"),
  );
  try {
    fs.cpSync(
      path.join(root, "plugins/deepseek"),
      path.join(project, "plugins/deepseek"),
      { recursive: true },
    );
    build(project);
    const catalogPath = path.join(project, "dist/catalog-v2.json");
    const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
    assert.equal(catalog.schemaVersion, 2);
    const { iconUrl, version, sha256 } = catalog.plugins[0];
    const relativeIcon = `deepseek/${version}.icon.png`;
    assert.equal(
      iconUrl,
      `https://raw.githubusercontent.com/fishjar/kiss-translator-plugins/dist/${relativeIcon}`,
    );
    const publishedJson = fs.readFileSync(
      path.join(project, `dist/deepseek/${version}.json`),
    );
    assert.equal(
      createHash("sha256").update(publishedJson).digest("hex"),
      sha256,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(project, "dist", relativeIcon)),
      Buffer.from(JSON.parse(publishedJson.toString("utf8")).icon.data, "base64"),
    );
    catalog.plugins.push({ ...catalog.plugins[0], id: "removed-plugin" });
    fs.writeFileSync(catalogPath, JSON.stringify(catalog));
    build(project);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(catalogPath, "utf8")).plugins.map(
        (entry) => entry.id,
      ),
      ["deepseek"],
    );
    const manifestPath = path.join(project, "plugins/deepseek/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const originalVersion = manifest.version;
    manifest.description += " changed";
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => build(project), /Published/);
    manifest.version = "1.0.0";
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => build(project), /cannot decrease/);
    const parts = originalVersion.split(".").map(Number);
    manifest.version = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    build(project);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});
