const fs = require("fs");
const path = require("path");

const standaloneRoot = path.join(process.cwd(), ".next", "standalone");
const standalonePublic = path.join(standaloneRoot, "public");
const appPaths = JSON.parse(fs.readFileSync(
  path.join(standaloneRoot, ".next", "server", "app-paths-manifest.json"), "utf8"
));

for (const directory of ["uploads", "exports"]) {
  const route = `/${directory}/[...path]/route`;
  const compiledRoute = appPaths[route];
  if (!compiledRoute || !fs.existsSync(path.join(standaloneRoot, ".next", "server", compiledRoute))) {
    throw new Error(`Missing runtime storage route in the desktop bundle: ${route}`);
  }
}

for (const directory of ["uploads", "exports"]) {
  fs.rmSync(path.join(standalonePublic, directory), { recursive: true, force: true });
}

// Never let an earlier installer become part of the next installer. Next's
// file tracing can preserve output directories inside standalone, including
// temporary variants such as dist-export-fixed or dist-0.1.1.
for (const entry of fs.readdirSync(standaloneRoot, { withFileTypes: true })) {
  if (entry.isFile() && /^\.env(?:\.|$)/.test(entry.name)) {
    fs.rmSync(path.join(standaloneRoot, entry.name));
    continue;
  }
  if (!entry.isDirectory() || !/^dist(?:-|$)/.test(entry.name)) continue;
  fs.rmSync(path.join(standaloneRoot, entry.name), { recursive: true, force: true });
}

for (const file of ["audio-default.svg", "favicon.ico"]) {
  const source = path.join(process.cwd(), "public", file);
  const target = path.join(standalonePublic, file);
  if (!fs.existsSync(source)) continue;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}
