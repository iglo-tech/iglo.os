import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export const tailremoteVersion = "2.5.0";
const asset = `tailremote_${tailremoteVersion}_amd64.deb`;
const release = `https://github.com/LewisOrton/tailremote/releases/download/v${tailremoteVersion}/${asset}`;
const digest = "b585bbd644601b1de4b0032b5c5040f60c0bc4d733576f57d358b385742bc1f4";

export function tailremotePlan(): string[] {
  return [
    `Keep existing TailRemote X11 hosts. Otherwise verify SHA-256 and install TailRemote ${tailremoteVersion} (amd64) without starting it.`,
    "Use share --existing to inspect the X11 viewer, or share -- PROGRAM [ARGS...] on a fresh Sway host.",
  ];
}

const x11Paths = ["/usr/local/bin/tailremote", "/usr/local/bin/tailremote-x11-follow"];

export function x11Installed(executable = (path: string) => Boolean(Bun.which(path))): boolean {
  return x11Paths.every(executable);
}

export function verifyPackage(bytes: Uint8Array): void {
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== digest) {
    throw new Error("TailRemote package checksum mismatch. Installation stopped.");
  }
}

function installed(): boolean {
  const pkg = Bun.spawnSync(["dpkg-query", "-W", "-f=${Status} ${Version} ${Architecture}", "tailremote"], { stderr: "ignore" });
  if (!pkg.success || !pkg.stdout.toString().startsWith("install ok installed ")) return false;
  if (pkg.stdout.toString() !== `install ok installed ${tailremoteVersion} amd64`) {
    throw new Error(`Existing TailRemote differs from ${tailremoteVersion} amd64. Review it before changing versions.`);
  }
  return existsSync("/usr/bin/tailremote");
}

export async function downloadPackage(): Promise<Uint8Array> {
  const response = await fetch(release, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`TailRemote download failed (HTTP ${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  verifyPackage(bytes);
  return bytes;
}

export async function setupTailremote(): Promise<void> {
  if (process.platform !== "linux" || process.arch !== "x64") throw new Error("TailRemote setup requires Linux amd64.");
  if (x11Installed()) return;
  if (x11Paths.some(existsSync)) throw new Error("Partial local TailRemote installation. Inspect it before installing another host.");
  if (installed()) return;
  const bytes = await downloadPackage();
  const dir = mkdtempSync("/var/tmp/iglo-deb-");
  try {
    const file = join(dir, asset);
    writeFileSync(file, bytes);
    const install = Bun.spawnSync(["sudo", "-n", "apt-get", "install", "-y", "--install-recommends", file], {
      stdout: "inherit", stderr: "inherit",
    });
    if (!install.success || !installed()) throw new Error("Failed to install TailRemote.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function shareProgram(args: string[]): string[] {
  if (args[0] !== "--" || !args[1] || args[1].startsWith("-")) {
    throw new Error("Usage: share -- PROGRAM [ARGS...] (opens a new, temporary headless desktop)");
  }
  return args.slice(1);
}

export type ServeConfig = {
  TCP?: Record<string, { HTTPS?: boolean; TCPForward?: string }>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  Foreground?: Record<string, ServeConfig>;
  Services?: Record<string, ServeConfig>;
};

function usesSharePorts(config: ServeConfig): boolean {
  const targetsHost = (target?: string) => /:7442(?:[/?#]|$)/.test(target ?? "");
  return Boolean(config.TCP?.["7443"]) ||
    Object.keys(config.AllowFunnel ?? {}).some(key => key.endsWith(":7443")) ||
    Object.values(config.TCP ?? {}).some(entry => targetsHost(entry.TCPForward)) ||
    Object.entries(config.Web ?? {}).some(([authority, web]) =>
      authority.endsWith(":7443") || Object.values(web.Handlers ?? {}).some(handler => targetsHost(handler.Proxy))) ||
    Object.values(config.Foreground ?? {}).some(usesSharePorts) ||
    Object.values(config.Services ?? {}).some(usesSharePorts);
}

function hasViewer(route: ServeConfig, url: string): boolean {
  const authority = new URL(url).host;
  const proxy = route.Web?.[authority]?.Handlers?.["/"]?.Proxy;
  return route.TCP?.["7443"]?.HTTPS === true && !route.AllowFunnel?.[authority] &&
    (proxy === "http://127.0.0.1:7442" || proxy === "http://127.0.0.1:7442/");
}

export function serveReady(config: ServeConfig, url: string): boolean {
  const { Foreground, ...persistent } = config;
  if (usesSharePorts(persistent)) return false;
  const routes = Object.values(Foreground ?? {}).filter(usesSharePorts);
  return routes.length === 1 && hasViewer(routes[0], url);
}

type Status = { BackendState?: string; Self?: { DNSName?: string } };

function viewerUrl(status: Status): string | undefined {
  const dns = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !dns || !/^[a-z0-9.-]+$/i.test(dns)) return;
  return `https://${dns}:7443`;
}

export function existingRoute(status: Status, config: ServeConfig): boolean {
  const url = viewerUrl(status);
  return !!url && hasViewer(config, url) && !Object.values(config.Foreground ?? {}).some(usesSharePorts);
}

export function checkTailnet(status: Status, serve: ServeConfig): string {
  const url = viewerUrl(status);
  if (!url) throw new Error("Connect to Tailscale and enable MagicDNS before sharing.");
  if (usesSharePorts(serve)) {
    throw new Error("Tailscale Serve already uses the TailRemote ports. Existing routes were left alone.");
  }
  return url;
}

function tailscaleStatus(args: string[]) {
  const result = Bun.spawnSync(["/usr/bin/tailscale", ...args, "status", "--json"], { timeout: 5000 });
  if (!result.success) throw new Error("Cannot inspect Tailscale. Check the local operator and daemon.");
  return JSON.parse(result.stdout.toString()) ?? {};
}

export function desktopEnv(dir: string): Record<string, string> {
  // A new HOME prevents a GUI launch from reusing a signed-in browser or the user's Direct Network preferences.
  return {
    PATH: "/usr/local/bin:/usr/bin:/bin",
    LANG: "C.UTF-8",
    HOME: dir,
    XDG_RUNTIME_DIR: dir,
    XDG_CURRENT_DESKTOP: "sway",
    XDG_SESSION_TYPE: "wayland",
    WLR_BACKENDS: "headless",
    WLR_HEADLESS_OUTPUTS: "1",
    WLR_LIBINPUT_NO_DEVICES: "1",
    WLR_RENDERER: "pixman",
    TAILREMOTE_SETTINGS_PATH: join(dir, "settings.json"),
  };
}

const swayConfig = `output HEADLESS-1 mode 1440x900
xwayland force
exec /usr/bin/printenv WAYLAND_DISPLAY SWAYSOCK DISPLAY > "$XDG_RUNTIME_DIR/env.tmp" && /usr/bin/mv "$XDG_RUNTIME_DIR/env.tmp" "$XDG_RUNTIME_DIR/env"
`;

export function sessionEnv(dir: string, values: string): Record<string, string> {
  const [wayland, sway, display] = values.split("\n");
  if (!/^wayland-\d+$/.test(wayland) || !sway?.startsWith(dir + "/sway-ipc.") || !/^:\d+$/.test(display)) {
    throw new Error("Could not verify the new Sway and XWayland displays.");
  }
  return { ...desktopEnv(dir), WAYLAND_DISPLAY: wayland, SWAYSOCK: sway, DISPLAY: display };
}

export const remoteCommand = ["/usr/bin/tailremote", "up", "--no-serve", "--web-dir", "/usr/share/tailremote/web"];
export const serveCommand = ["/usr/bin/tailscale", "serve", "--https=7443", "http://127.0.0.1:7442"];

export async function waitForViewer(stream: ReadableStream<Uint8Array>, url: string): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let output = "";
  while (!output.includes("Press Ctrl+C")) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("TailRemote stopped before announcing a viewer.");
    output += decoder.decode(chunk.value, { stream: true });
  }
  if (!output.split("\n").includes(`  Viewer URL: ${url}`)) {
    throw new Error("TailRemote could not start a Tailscale viewer.");
  }
  reader.releaseLock();
  // Keep the host's pipe flowing without waiting for it to exit or forwarding its output.
  void stream.pipeTo(new WritableStream()).catch(() => {});
}

export async function share(args: string[]): Promise<void> {
  if (process.getuid?.() === 0) throw new Error("Run share as the agent account.");
  if (args.length === 1 && args[0] === "--existing") {
    if (!x11Installed() || !Bun.spawnSync(["systemctl", "--user", "is-active", "--quiet", "tailremote-x11.service"]).success) {
      throw new Error("TailRemote X11 is missing or inactive. No service was started.");
    }
    const status = tailscaleStatus([]);
    if (!existingRoute(status, tailscaleStatus(["serve"]))) {
      throw new Error("Cannot verify a private TailRemote X11 viewer. Existing routes were left alone.");
    }
    console.log(viewerUrl(status));
    return;
  }
  const program = shareProgram(args);
  if (x11Installed()) throw new Error("TailRemote X11 already owns this host. Use share --existing.");
  if (!installed()) throw new Error("Install TailRemote with apply before sharing.");
  const url = checkTailnet(tailscaleStatus([]), tailscaleStatus(["serve"]));
  await runDesktop(program, url);
}

export async function runDesktop(program: string[], url: string, spawn = Bun.spawn,
  inspectServe: () => ServeConfig = () => tailscaleStatus(["serve"])): Promise<void> {
  const dir = mkdtempSync("/var/tmp/iglo-share-");
  const children: Bun.Subprocess[] = [];
  const stopped = Promise.withResolvers<void>();
  const stop = () => stopped.resolve();
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const signal of signals) process.on(signal, stop);
  const start = (command: string[], env: Record<string, string>, capture = false) => {
    const child = spawn(command, {
      env, stdin: "ignore", stdout: capture ? "pipe" : "inherit", stderr: "inherit",
    });
    children.push(child);
    child.exited.then(code => {
      if (code === 0 && command === program) stop();
      else stopped.reject(new Error(`${command[0]} stopped (exit ${code}).`));
    });
    return child;
  };
  const timeout = setTimeout(() => stopped.reject(new Error("Timed out starting Sway, TailRemote or Tailscale Serve.")), 30000);
  try {
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ directNetwork: { enabled: false } }), { mode: 0o600 });
    const config = join(dir, "sway.conf");
    writeFileSync(config, swayConfig);
    start(["/usr/bin/sway", "-c", config], desktopEnv(dir));
    const envFile = join(dir, "env");
    while (!existsSync(envFile)) {
      if (await Promise.race([Bun.sleep(100).then(() => false), stopped.promise.then(() => true)])) return;
    }
    const env = sessionEnv(dir, readFileSync(envFile, "utf8"));
    const host = start(remoteCommand, env, true);
    const ready = waitForViewer(host.stdout as ReadableStream<Uint8Array>, url);
    if (await Promise.race([ready.then(() => false), stopped.promise.then(() => true)])) return;
    const serve = start(serveCommand, env);
    do {
      if (await Promise.race([Bun.sleep(150).then(() => false), stopped.promise.then(() => true)])) return;
    } while (!serveReady(inspectServe(), url));
    if (serve.exitCode !== null || serve.signalCode) throw new Error("Tailscale Serve exited during startup.");
    clearTimeout(timeout);
    start(program, { ...env, PATH: process.env.PATH ?? env.PATH });
    await stopped.promise;
  } finally {
    clearTimeout(timeout);
    for (const child of children.reverse()) if (child.exitCode === null) child.kill();
    const force = setTimeout(() => {
      for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
    }, 5000);
    await Promise.all(children.map(child => child.exited));
    clearTimeout(force);
    for (const signal of signals) process.off(signal, stop);
    rmSync(dir, { recursive: true, force: true });
  }
}
