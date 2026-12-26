import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { networkInterfaces } from "node:os";

const marker = "/var/tmp/serve.json";
assert(Object.keys(networkInterfaces()).every(iface => iface === "lo"), "Run in Docker with --network none");

if (Bun.argv[2] === "--desktop") {
  const x = Bun.spawnSync(["/usr/bin/xdpyinfo"]);
  assert(x.success, x.stderr.toString());
  assert.match(x.stdout.toString(), /dimensions:\s+1440x900 pixels/);
  const remote = Bun.spawnSync(["/usr/bin/tailremote", "status"]);
  assert(remote.success, remote.stderr.toString());
  const status = remote.stdout.toString();
  assert.match(status, /Status:\s+Running/);
  assert.match(status, /Direct:\s+disabled/);
  assert.match(status, /Displays:\s+1\n/);
  assert.match(status, /1440x900/);
  assert(existsSync(marker), "App started before Tailscale Serve");
} else {
  assert(!existsSync(marker));
  const child = Bun.spawnSync(["bun", "src/cli.ts", "share", "--", "/usr/local/bin/bun", import.meta.path, "--desktop"], {
    stdout: "inherit", stderr: "inherit", timeout: 45000,
  });
  assert.equal(child.exitCode, 0);
  const serve = await Bun.file(marker).json();
  assert.deepEqual(serve.args, ["serve", "--https=7443", "http://127.0.0.1:7442"]);
  assert(!existsSync(`/proc/${serve.pid}`), "Serve child leaked");
  assert(!readdirSync("/var/tmp").some(name => name.startsWith("iglo-share-")), "Desktop directory leaked");
  const ps = Bun.spawnSync(["ps", "-eo", "stat=,comm="]);
  assert(ps.success);
  assert.doesNotMatch(ps.stdout.toString(), /^(?!Z)\S+\s+(sway|Xwayland|tailremote)$/m);
  console.log("Verified TailRemote, one 1440x900 display, mock Serve arguments and cleanup.");
}
