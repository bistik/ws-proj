// Writes the OpenAPI document of an API directory to a JSON file. Wrangler
// bundles the API in a dry run, then Node loads the bundle and calls the app.
// Usage: node apps/api/scripts/export-openapi.js <api-directory> <output-file>

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [apiDir, outFile] = process.argv.slice(2);
if (!apiDir || !outFile) {
  console.error(
    "Usage: node apps/api/scripts/export-openapi.js <api-directory> <output-file>",
  );
  process.exit(1);
}

const bundleDir = mkdtempSync(path.join(tmpdir(), "openapi-bundle-"));

try {
  // A dry run writes the bundle and does not deploy.
  execFileSync(
    "pnpm",
    ["exec", "wrangler", "deploy", "--dry-run", "--outdir", bundleDir],
    { cwd: apiDir, stdio: ["ignore", "ignore", "inherit"] },
  );

  const [bundle] = readdirSync(bundleDir).filter((name) =>
    name.endsWith(".js"),
  );
  const { default: app } = await import(
    pathToFileURL(path.join(bundleDir, bundle)).href
  );

  // The API serves the document outside production only.
  const response = await app.request("http://localhost/api/openapi.json", undefined, {
    ENVIRONMENT: "test",
  });
  if (!response.ok) {
    throw new Error(`GET /api/openapi.json answered ${response.status}.`);
  }
  writeFileSync(outFile, `${JSON.stringify(await response.json(), null, 2)}\n`);
} finally {
  rmSync(bundleDir, { recursive: true, force: true });
}
