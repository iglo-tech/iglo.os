import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  checkTailnet, desktopEnv, remoteCommand, runDesktop, serveCommand,
  sessionEnv, shareProgram, verifyPackage, waitForViewer, serveReady, type ServeConfig, existingRoute, x11Installed,
} from "../src/tailremote.ts";

const url = "https://agent.example.ts.net:7443";
const status = { BackendState: "Running", Self: { DNSName: "agent.example.ts.net." } };
const route = {
  TCP: { 7443: { HTTPS: true } },
  Web: { "agent.example.ts.net:7443": { Handlers: { "/": { Proxy: "http://127.0.0.1:7442" } } } },
};

test("rejects a corrupt deb before apt", () => {
  expect(() => verifyPackage(new Uint8Array([0]))).toThrow("checksum");
});

test("sharing always requires an explicit foreground program", () => {
  for (const args of [[], ["--"], ["--direct"], ["--", "--direct"]]) {
    expect(() => shareProgram(args)).toThrow("Usage");
  }
  expect(shareProgram(["--", "demo", "a; b"])).toEqual(["demo", "a; b"]);
});

test("no Tailscale, existing Serve routes or Funnel conflicts fail closed", () => {
  expect(checkTailnet(status, { TCP: { 443: { HTTPS: true } } })).toBe(url);
  expect(() => checkTailnet({ ...status, BackendState: "Stopped" }, {})).toThrow();
  expect(() => checkTailnet({ BackendState: "Running" }, {})).toThrow();
  const conflicts: ServeConfig[] = [
    { TCP: { 7443: { HTTPS: true } } },
    { Foreground: { other: route } },
    { TCP: { 8111: { TCPForward: "localhost:7442" } } },
    { AllowFunnel: { "agent.example.ts.net:7443": true } },
    { Web: { route: { Handlers: { "/": { Proxy: "http://127.0.0.1:7442/" } } } } },
  ];
  for (const routes of conflicts) expect(() => checkTailnet(status, routes)).toThrow("routes");
});

test("existing X11 requires the matching persistent private viewer and both local executables", () => {
  expect(x11Installed(() => true)).toBe(true);
  expect(x11Installed(path => !path.endsWith("-follow"))).toBe(false);
  expect(existingRoute(status, route)).toBe(true);
  expect(existingRoute(status, { ...route, AllowFunnel: { "agent.example.ts.net:7443": true } })).toBe(false);
  expect(existingRoute(status, { Foreground: { x: route } })).toBe(false);
  expect(existingRoute({ ...status, BackendState: "Stopped" }, route)).toBe(false);
  expect(existingRoute(status, JSON.parse(JSON.stringify(route).replace("7442", "4773")))).toBe(false);
});

test("readiness requires the exact private foreground route", () => {
  const ready = { Foreground: { session: route } };
  expect(serveReady(ready, url)).toBe(true);
  expect(serveReady(route, url)).toBe(false);
  expect(serveReady(ready, "https://other.example.ts.net:7443")).toBe(false);
  expect(serveReady({ ...ready, AllowFunnel: { "agent.example.ts.net:7443": true } }, url)).toBe(false);
  expect(serveReady({ Foreground: { session: { ...route, Web: {} } } }, url)).toBe(false);
  expect(serveReady({ Foreground: { session: { ...route, TCP: {} } } }, url)).toBe(false);
  expect(serveReady(JSON.parse(JSON.stringify(ready).replace("7442", "4444")), url)).toBe(false);
});

test("no inherited display or browser home, no X11 fallback", () => {
  const dir = "/var/tmp/mock";
  const env = desktopEnv(dir);
  expect(env.HOME).toBe(dir);
  expect(env.DISPLAY).toBeUndefined();
  expect(env.WAYLAND_DISPLAY).toBeUndefined();
  expect(env.DBUS_SESSION_BUS_ADDRESS).toBeUndefined();
  expect(env.WLR_BACKENDS).toBe("headless");
  expect(() => sessionEnv(dir, "wayland-1\n/run/user/1000/sway-ipc.1.sock\n:0")).toThrow();
});

test("loopback-only startup never opens a Serve route", async () => {
  const stream = new Response("  Viewer URL: http://127.0.0.1:7442\nPress Ctrl+C\n").body!;
  await expect(waitForViewer(stream, url)).rejects.toThrow("Tailscale viewer");
});

test.each([true, false])("private desktop starts apps only when Serve succeeds (%s), then reaps", async success => {
  let dir = "";
  const commands: string[][] = [];
  const killed: string[] = [];
  const program = ["demo", "file with spaces", "$HOME"];
  const spawn = (cmd: string[], { env }: { env: Record<string, string> }) => {
    commands.push(cmd);
    if (cmd[0] === "/usr/bin/sway") {
      dir = env.XDG_RUNTIME_DIR;
      expect(JSON.parse(readFileSync(env.TAILREMOTE_SETTINGS_PATH, "utf8")).directNetwork.enabled).toBe(false);
      writeFileSync(dir + "/env", `wayland-1\n${dir}/sway-ipc.1.sock\n:123\n`);
    } else {
      expect(env.DISPLAY).toBe(":123");
      expect(env.WAYLAND_DISPLAY).toBe("wayland-1");
    }
    const exit = Promise.withResolvers<number>();
    const app = cmd === program;
    if (app) exit.resolve(0);
    if (cmd === serveCommand && !success) exit.resolve(1);
    return {
      exited: exit.promise,
      exitCode: app ? 0 : null,
      kill() { killed.push(cmd[0]); exit.resolve(0); },
      stdout: new Response(`  Viewer URL: ${url}\nPress Ctrl+C to stop.\n`).body,
    };
  };
  let probes = 0;
  const run = runDesktop(program, url, spawn as unknown as typeof Bun.spawn, () => {
    expect(commands).not.toContain(program);
    return ++probes < 2 ? {} : { Foreground: { session: route } };
  });
  if (success) {
    await run;
    expect(probes).toBe(2);
    expect(commands.slice(1)).toEqual([remoteCommand, serveCommand, program]);
  } else {
    await expect(run).rejects.toThrow("tailscale stopped");
    expect(commands.slice(1)).toEqual([remoteCommand, serveCommand]);
  }
  expect(remoteCommand).toContain("--no-serve");
  expect(remoteCommand).not.toContain("--direct");
  expect(serveCommand).not.toContain("--bg");
  expect(killed).toEqual(["/usr/bin/tailscale", "/usr/bin/tailremote", "/usr/bin/sway"]);
  expect(existsSync(dir)).toBe(false);
});
