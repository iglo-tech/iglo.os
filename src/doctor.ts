import { accessSync, constants, lstatSync, readFileSync, readdirSync, statfsSync, statSync } from "node:fs";
import { cpus, homedir, totalmem } from "node:os";
import { join } from "node:path";
import { existingRoute, tailremoteVersion, x11Installed } from "./tailremote.ts";

type Status = "ok" | "warn" | "fail";
type Check = { id: string; status: Status; message: string; metrics?: Record<string, number> };

function check(id: string, status: Status, message: string, metrics?: Check["metrics"]): Check {
  return { id, status, message, ...(metrics ? { metrics } : {}) };
}

function inspect<T>(probe: () => T): T | undefined {
  try {
    return probe();
  } catch {
    return undefined;
  }
}

const read = (file: string) => inspect(() => readFileSync(file, "utf8")) ?? "";
const entries = (dir: string) => inspect(() => readdirSync(dir)) ?? [];
const executable = (file: string) =>
  inspect(() => {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  }) === true;

function run(path: string, args: string[], emptyJournal = false): string | undefined {
  const result = inspect(() =>
    Bun.spawnSync([path, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 15_000,
      env: { ...process.env, LC_ALL: "C", PATH: "/usr/sbin:/usr/bin:/sbin:/bin" },
    }),
  );
  if (!result || result.signalCode) return;
  if (emptyJournal && result.stderr.length) return;
  if (result.exitCode === 0) return result.stdout.toString().trim();
  if (emptyJournal && result.exitCode === 1 && !result.stdout.length) return "";
}

export function oomCheck(lines?: string): Check {
  if (lines === undefined) return check("memory.oom", "warn", "Kernel journal unavailable or incomplete");
  const cgroupKills = lines.match(/memory cgroup out of memory: killed process/gi)?.length ?? 0;
  const systemKills = (lines.match(/out of memory: killed process/gi)?.length ?? 0) - cgroupKills;
  return check(
    "memory.oom",
    cgroupKills + systemKills ? "warn" : "ok",
    `Kernel OOM kills in available logs over 30 days: ${systemKills} system, ${cgroupKills} cgroup`,
    { systemKills, cgroupKills },
  );
}

export function spaceCheck(id: string, free: number, total: number): Check {
  if (total <= 0) return check(id, "warn", "Capacity unavailable");
  const used = 1 - free / total;
  return check(
    id,
    used >= 0.9 ? "fail" : used >= 0.8 ? "warn" : "ok",
    `${(free / 2 ** 30).toFixed(1)} GiB available (${((100 * free) / total).toFixed(1)}% free)`,
    { availableBytes: free, totalBytes: total },
  );
}

function disk(id: string, dir: string): Check {
  const fs = inspect(() => statfsSync(dir));
  return fs
    ? spaceCheck(id, fs.bavail * fs.bsize, fs.blocks * fs.bsize)
    : check(id, "warn", "Cannot read filesystem capacity");
}

function storage(): Check[] {
  const xfs = run("/usr/sbin/xfs_info", ["/"]) ?? "";
  const root = run("/usr/bin/findmnt", ["-n", "-o", "FSTYPE", "-T", "/"]);
  const same = [homedir(), "/var/tmp"].every(
    (dir) => run("/usr/bin/findmnt", ["-n", "-o", "TARGET", "-T", dir]) === "/",
  );
  const layout = root === "xfs" && same && /\bftype=1\b/.test(xfs) && /\breflink=1\b/.test(xfs);
  const path = "/var/tmp/agents";
  const scratch = inspect(() => lstatSync(path));
  const valid =
    scratch?.isDirectory() &&
    scratch.uid === process.getuid?.() &&
    (scratch.mode & 0o777) === 0o700 &&
    root === "xfs" &&
    run("/usr/bin/findmnt", ["-n", "-o", "TARGET", "-T", path]) === "/";
  return [
    check(
      "storage.layout",
      layout ? "ok" : "fail",
      layout
        ? "Home and /var/tmp share XFS root with reflink and ftype=1"
        : "Check XFS root, home and /var/tmp mounts, xfsprogs, reflink and ftype=1",
    ),
    disk("storage.root", "/"),
    disk("storage.home", homedir()),
    check(
      "scratch.directory",
      valid ? "ok" : "fail",
      valid ? "Private scratch directory on XFS" : "Check /var/tmp/agents ownership, mode 0700 and XFS mount",
    ),
  ];
}

export function scratchEnv(environment?: string): Check {
  const vars = environment?.split(/\s+/) ?? [];
  const ready = ["TMPDIR", "CLAUDE_CODE_TMPDIR"].every((key) => vars.includes(key + "=/var/tmp/agents"));
  return check(
    "scratch.service",
    ready ? "ok" : "fail",
    ready
      ? "Both scratch variables set in loaded unit"
      : "Check TMPDIR and CLAUDE_CODE_TMPDIR in the iglo.code user unit",
  );
}

export function failedUnitCheck(id: string, units: string | undefined): Check {
  if (units === undefined) return check(id, "warn", "Cannot query service manager");
  let failedScopes = 0;
  let failedOther = 0;
  let unreadable = 0;
  for (const row of units === "" ? [] : units.split("\n")) {
    const [name, load, state, sub] = row.trim().split(/\s+/, 4);
    if (!/^\S+\.[a-z]+$/.test(name) || !load || state !== "failed" || !sub) unreadable++;
    else if (name.endsWith(".scope")) failedScopes++;
    else failedOther++;
  }
  const status = failedOther ? "fail" : failedScopes || unreadable ? "warn" : "ok";
  const message = `${failedScopes} failed scopes, ${failedOther} other failed units`;
  return check(id, status, unreadable ? `${message}, ${unreadable} unreadable rows` : message, {
    failed: failedOther + failedScopes,
    failedOther,
    failedScopes,
    unreadable,
  });
}

function failedUnits(user: boolean): Check {
  const units = run("/usr/bin/systemctl", [
    ...(user ? ["--user"] : []),
    "list-units",
    "--state=failed",
    "--no-legend",
    "--no-pager",
    "--plain",
    "--full",
  ]);
  return failedUnitCheck(user ? "systemd.user" : "systemd.system", units);
}

function active(unit: string, user = false) {
  return run("/usr/bin/systemctl", [...(user ? ["--user"] : []), "is-active", unit]) === "active";
}

function service(id: string, unit: string, user = false): Check {
  const running = active(unit, user);
  return check(
    id,
    running ? "ok" : user ? "fail" : "warn",
    running ? "Active" : `Check ${unit} status and service manager access`,
  );
}

export function sharingChecks(input: {
  upstream: boolean;
  compositor: boolean;
  x11: boolean;
  follower: boolean;
  route: boolean;
}): Check[] {
  const { upstream, compositor, x11, follower, route } = input;
  const summary = [
    ...(x11 ? ["TailRemote X11 follower installed"] : []),
    ...(upstream ? [`TailRemote ${tailremoteVersion} installed`] : []),
  ];
  return [
    check("display.tailremote", upstream || x11 ? "ok" : "fail", summary.join(", ") || "Install TailRemote", {
      upstream: Number(upstream),
      x11: Number(x11),
    }),
    check(
      "display.x11",
      x11 && (!follower || !route) ? "warn" : "ok",
      !x11
        ? "No X11 follower installed"
        : !follower
          ? "Check tailremote-x11.service"
          : route
            ? "X11 follower active with Tailscale Serve route"
            : "X11 follower active, viewer route unverified",
      { followerActive: Number(follower), routeVerified: Number(route) },
    ),
    check(
      "display.compositor",
      compositor || x11 ? "ok" : "fail",
      compositor
        ? "Sway and Xwayland installed"
        : x11
          ? "Temporary Sway desktop unavailable (optional with X11)"
          : "Install Sway and Xwayland for on-demand sharing",
      {
        temporaryDesktopInstalled: Number(upstream && compositor),
        temporaryMode: Number(upstream && compositor && !x11),
      },
    ),
  ];
}

function sharing(): Check[] {
  const raw = run("/usr/bin/tailscale", ["status", "--json", "--peers=false"]);
  const status = raw && inspect(() => JSON.parse(raw));
  const running = status?.BackendState === "Running";
  const x11 = x11Installed();
  const follower = x11 && active("tailremote-x11.service", true);
  const serve = follower && running && run("/usr/bin/tailscale", ["serve", "status", "--json"]);
  const route = !!serve && inspect(() => existingRoute(status, JSON.parse(serve))) === true;
  const upstream =
    executable("/usr/bin/tailremote") &&
    run("/usr/bin/dpkg-query", ["-W", "-f=${Status} ${Version} ${Architecture}", "tailremote"]) ===
      `install ok installed ${tailremoteVersion} amd64`;
  const compositor = ["/usr/bin/sway", "/usr/bin/Xwayland"].every(executable);
  return [
    check(
      "network.tailscale",
      running ? "ok" : "warn",
      running ? "Backend running" : "Check Tailscale installation, daemon and sign-in",
    ),
    ...sharingChecks({ upstream, compositor, x11, follower, route }),
  ];
}

function graphics(): Check[] {
  const cli = entries("/opt/iglo-ardia").some(
    (dir) =>
      /^ardia-cli-\d/.test(dir) &&
      ["ardia", "ardia-core"].every((name) => executable(join("/opt/iglo-ardia", dir, "bin", name))),
  );
  const browser = executable("/usr/bin/ardia");
  const gpu = entries("/dev/dri").some(
    (file) =>
      /^renderD\d+$/.test(file) &&
      inspect(() => {
        accessSync(join("/dev/dri", file), constants.R_OK | constants.W_OK);
        return true;
      }),
  );
  const { WAYLAND_DISPLAY, XDG_RUNTIME_DIR } = process.env;
  const socket = WAYLAND_DISPLAY?.startsWith("/")
    ? WAYLAND_DISPLAY
    : WAYLAND_DISPLAY && XDG_RUNTIME_DIR && join(XDG_RUNTIME_DIR, WAYLAND_DISPLAY);
  const session = socket && inspect(() => statSync(socket).isSocket());
  return [
    check(
      "browser.ardia",
      browser && cli ? "ok" : "fail",
      browser && cli
        ? "Ardia and managed CLI installed"
        : "Run iglo.code browser setup to install Ardia and its CLI",
    ),
    check("display.gpu", "ok", gpu ? "GPU render device accessible" : "No accessible render device", {
      gpu: Number(gpu),
    }),
    check(
      "display.wayland",
      "ok",
      session ? "Current Wayland socket present" : "No current Wayland socket (headless)",
      { waylandSocket: session ? 1 : 0 },
    ),
  ];
}

function buildx(): Check {
  const plugin = ["/usr/libexec", "/usr/lib", "/usr/local/lib", "/usr/local/libexec"].some((root) =>
    executable(join(root, "docker/cli-plugins/docker-buildx")),
  );
  const arm = read("/proc/sys/fs/binfmt_misc/qemu-aarch64");
  const ready =
    plugin &&
    active("docker.service") &&
    /^enabled/m.test(arm) &&
    /^flags: .*F/m.test(arm) &&
    read("/proc/sys/fs/binfmt_misc/status").trim() === "enabled";
  return check(
    "build.multiarch",
    ready ? "ok" : "warn",
    ready
      ? "Docker active, Buildx plugin and ARM64 binfmt present"
      : "Optional Docker setup incomplete. Check Docker service, Buildx plugin and ARM64 binfmt",
  );
}

export function report(checks: Check[]) {
  const status = checks.some((c) => c.status === "fail")
    ? "fail"
    : checks.some((c) => c.status === "warn")
      ? "warn"
      : "ok";
  return { schemaVersion: 1, checkedAt: new Date().toISOString(), status, checks };
}

export async function doctor(args: string[]): Promise<number> {
  if (args.length > 1 || (args.length && args[0] !== "--json")) {
    console.error("Usage: doctor [--json]");
    return 2;
  }
  const cpu = cpus().length;
  const ram = totalmem();
  const journal = run(
    "/usr/bin/journalctl",
    [
      "--since=-30 days",
      "--no-pager",
      "--output=cat",
      "_TRANSPORT=kernel",
      "--grep=out of memory: killed process",
      "--case-sensitive=no",
    ],
    true,
  );
  const result = report([
    check("host.resources", "ok", `${cpu} logical CPUs, ${(ram / 2 ** 30).toFixed(1)} GiB RAM`, {
      cpu,
      ramBytes: ram,
    }),
    ...storage(),
    failedUnits(false),
    failedUnits(true),
    service("service.iglo-code", "iglo.code.service", true),
    service("service.earlyoom", "earlyoom.service"),
    scratchEnv(
      run("/usr/bin/systemctl", ["--user", "show", "iglo.code.service", "-p", "Environment", "--value"]),
    ),
    oomCheck(journal),
    buildx(),
    service("service.portless", "portless.service"),
    ...sharing(),
    ...graphics(),
  ]);
  if (args.includes("--json")) console.log(JSON.stringify(result));
  else {
    for (const c of result.checks)
      console.log(`${c.status.toUpperCase().padEnd(4)}  ${c.id.padEnd(20)} ${c.message}`);
    console.log(`Overall: ${result.status.toUpperCase()}`);
  }
  return result.status === "fail" ? 1 : 0;
}
