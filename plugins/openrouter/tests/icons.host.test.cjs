const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("../../../tests/support/host.cjs");
const { parseProviderJson } = load("providers/package.js");
const { buildPackage } = require("../../../scripts/build.cjs");

const pluginsRoot = path.resolve(__dirname, "../..");
const allPluginIds = fs
  .readdirSync(pluginsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

for (const id of allPluginIds) {
  test(`${id}: built single-file JSON passes host parseProviderJson and retains icon`, () => {
    const folder = path.resolve(pluginsRoot, id);
    const sourceManifest = JSON.parse(
      fs.readFileSync(path.join(folder, "manifest.json"), "utf8"),
    );
    const pack = parseProviderJson(buildPackage(folder).bytes);
    assert.equal(pack.manifest.id, sourceManifest.id);
    if (typeof sourceManifest.icon === "string") {
      assert.equal(pack.icon.mimeType, "image/png");
      assert.deepEqual(
        Buffer.from(pack.icon.data, "base64"),
        fs.readFileSync(path.join(folder, sourceManifest.icon)),
      );
    }
  });
}
