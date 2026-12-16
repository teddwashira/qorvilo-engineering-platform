const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("yaml");

const blueprintFiles = [
  path.resolve(__dirname, "..", "..", "render.yaml"),
  path.resolve(__dirname, "..", "render.yaml"),
];

for (const file of blueprintFiles) {
  const blueprint = parse(fs.readFileSync(file, "utf8"));
  assert.ok(Array.isArray(blueprint.services), `${file}: services must be an array`);
  assert.equal(blueprint.services.length, 1, `${file}: expected one Render service`);

  const [service] = blueprint.services;
  assert.equal(service.type, "web", `${file}: expected a web service`);
  assert.equal(service.plan, "free", `${file}: expected the Free plan`);
  assert.equal(service.disk, undefined, `${file}: Free service must not attach a disk`);

  const sqlitePath = service.envVars.find((variable) => variable.key === "QORVILO_SQLITE");
  assert.equal(sqlitePath && sqlitePath.value, "/tmp/qorvilo.sqlite", `${file}: unexpected SQLite path`);
  console.log(`Validated ${path.relative(process.cwd(), file)}`);
}
