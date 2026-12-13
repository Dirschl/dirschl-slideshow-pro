const { execFileSync, spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { version, build } = require("../package.json");

const output = path.resolve("dist", "mac-release", version);
const app = path.join(output, "mac-arm64", build.productName + ".app");

function run(file, args) {
  execFileSync(file, args, { stdio: "inherit" });
}

function read(file, args) {
  return execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

function verifyMediaTools(directory) {
  const tools = path.join(directory, "media-tools", "darwin-arm64");
  if (!existsSync(path.join(tools, "ffmpeg-sources.tar"))) {
    throw new Error("Die aus Quellcode gebauten Medienwerkzeuge für den macOS-Release fehlen.");
  }
  for (const name of ["ffmpeg", "ffprobe"]) {
    const info = read(path.join(tools, name), ["-version"]);
    if (info.includes("--enable-nonfree")) {
      throw new Error(name + " enthält eine nicht weiterverteilbare Nonfree-Konfiguration.");
    }
  }
}

function sign() {
  verifyMediaTools(path.resolve("resources"));
  const identities = read("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"]);
  const requestedIdentity = process.env.CSC_NAME?.trim();
  const certificates = identities.split("\n")
    .filter((line) => line.includes('"Developer ID Application:'))
    .filter((line) => !requestedIdentity || line.includes(requestedIdentity));
  if (certificates.length !== 1) {
    throw new Error("Ein gültiges Developer ID Application-Zertifikat im Schlüsselbund ist erforderlich. Wähle bei mehreren Zertifikaten eines per CSC_NAME.");
  }
  const fingerprint = certificates[0].match(/\b[A-F0-9]{40}\b/)[0];
  mkdirSync(path.dirname(app), { recursive: true });
  const staging = mkdtempSync(path.join(output, ".signing-"));
  const stagedApp = path.join(staging, "mac-arm64", build.productName + ".app");
  const previous = path.join(staging, "previous.app");
  try {
    run(process.execPath, [
      require.resolve("electron-builder/cli.js"),
      "--mac", "zip", "--arm64", "--publish", "never",
      "--config.mac.identity=" + fingerprint,
      "--config.mac.hardenedRuntime=true",
      "--config.mac.notarize=false",
      "--config.forceCodeSigning=true",
      "--config.directories.output=" + staging
    ]);
    verifySignature(stagedApp);
    verifyPackageContents(stagedApp);
    if (existsSync(app)) renameSync(app, previous);
    try {
      renameSync(stagedApp, app);
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, app);
      throw error;
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function verifySignature(bundle = app) {
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
  const signature = spawnSync("/usr/bin/codesign", ["-d", "--verbose=4", bundle], { encoding: "utf8" });
  if (signature.status !== 0 || !/^Authority=Developer ID Application:/m.test(signature.stderr)
      || !/^CodeDirectory .*flags=.*\bruntime\b/m.test(signature.stderr)
      || !/^Timestamp=/m.test(signature.stderr)) {
    throw new Error("Das Paket braucht eine Developer-ID-Signatur mit Hardened Runtime und sicherem Zeitstempel.");
  }
}

function verifyPackageContents(bundle = app) {
  const resources = path.join(bundle, "Contents", "Resources");
  if (!existsSync(path.join(resources, "app-update.yml"))) {
    throw new Error("Die Update-Konfiguration fehlt im signierten Paket.");
  }
  verifyMediaTools(resources);
  const bundled = require("@electron/asar").listPackage(path.join(resources, "app.asar"));
  const packaged = readdirSync(resources, { recursive: true });
  const localData = /(?:^|\/)(?:\.env(?:\.[^/]*)?$|(?:main|slideshow-pro)\.db(?:-wal|-shm)?$|[^/]+\.(?:p8|p12)$|public\/(?:uploads|exports)(?:\/|$))/i;
  if ([...bundled, ...packaged].some((entry) => localData.test(entry))) {
    throw new Error("Im App-Paket befinden sich Konfigurationsdateien, Schlüssel oder lokale Show-Daten.");
  }
  if ([...bundled, ...packaged].some((entry) => /@ff(?:mpeg|probe)-installer\/darwin-arm64\/.+/.test(entry))) {
    throw new Error("Das Paket enthält zusätzlich die alten macOS-Binärdateien aus den Installer-Abhängigkeiten.");
  }
  const allowedAppFiles = new Set(["/background.js", "/desktop-updates.js", "/package.json", "/node_modules"]);
  if (bundled.some((entry) => !allowedAppFiles.has(entry) && !entry.startsWith("/node_modules/"))) {
    throw new Error("Das App-Archiv enthält Dateien außerhalb der vorgesehenen Anwendungsdateien.");
  }
}

function notarize(existingSubmission) {
  verifySignature();
  verifyPackageContents();
  const profile = process.env.APPLE_KEYCHAIN_PROFILE || "slideshow-pro-notary";
  const keychain = process.env.APPLE_KEYCHAIN;
  const auth = ["--keychain-profile", profile, ...(keychain ? ["--keychain", keychain] : [])];
  const temp = mkdtempSync(path.join(output, ".notary-"));
  const archive = path.join(temp, build.productName + ".zip");
  try {
    let submission = existingSubmission;
    if (!submission) {
      run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive]);
      const result = JSON.parse(read("/usr/bin/xcrun", [
        "notarytool", "submit", archive, ...auth, "--output-format", "json"
      ]));
      submission = result.id;
      if (!submission) throw new Error("Apple hat keine ID für die Einreichung zurückgegeben.");
    }
    console.log("Apple-Einreichung " + submission);
    const result = JSON.parse(read("/usr/bin/xcrun", [
      "notarytool", "wait", submission, ...auth, "--timeout", "30m", "--output-format", "json"
    ]));
    if (result.status !== "Accepted") {
      run("/usr/bin/xcrun", ["notarytool", "log", submission, ...auth]);
      throw new Error("Apple-Notarisierung: " + result.status);
    }
    run("/usr/bin/xcrun", ["stapler", "staple", app]);
    run("/usr/bin/xcrun", ["stapler", "validate", app]);
    run("/usr/sbin/spctl", ["--assess", "--type", "execute", "--verbose=4", app]);
    run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive + ".stapled"]);
    const file = `Slideshow-Pro-${version}-arm64-notarized.zip`;
    const release = path.join(output, file);
    renameSync(archive + ".stapled", release);
    const sha512 = execFileSync("/usr/bin/openssl", ["dgst", "-sha512", "-binary", release]).toString("base64");
    writeFileSync(path.join(output, "latest-mac.yml"), JSON.stringify({
      version, path: file, sha512, files: [{ url: file, sha512, size: statSync(release).size }]
    }, null, 2) + "\n");
    console.log(release);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error("Für den macOS-Release ist ein Apple-Silicon-Mac erforderlich.");
  }
  const [action, submission] = process.argv.slice(2);
  if (action === "sign") sign();
  else if (action === "notarize") notarize(submission);
  else throw new Error("Aufruf mit sign oder notarize.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
