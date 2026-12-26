import { expect, test } from "bun:test";
import { openBrowser } from "../src/cli.ts";
import { type Host, hostPlan, preflight, provision } from "../src/host.ts";

const serviceShow = "systemctl --user show iglo.code.service -p LoadState,NeedDaemonReload,Environment,EnvironmentFiles,UnsetEnvironment,LimitNOFILE,LimitNOFILESoft";
const unit = "LoadState=loaded\nNeedDaemonReload=no\nLimitNOFILE=524288\nLimitNOFILESoft=65536\n";
const managed = "/home/agent/.config/systemd/user/iglo.code.service.d/90-iglo-os.conf";

function fixture(overrides: Record<string, string | undefined> = {}) {
  const calls: string[] = [];
  const files = new Map([["/etc/os-release", 'PRETTY_NAME="Ubuntu 26.10"\nVERSION_ID="26.10"\nVERSION_CODENAME=stonking\nID=ubuntu\n']]);
  const answers: Record<string, string | undefined> = {
    "systemctl --user show-environment": "PATH=/usr/bin:/bin:/snap/bin:/usr/games:/usr/local/games",
    "/usr/lib/systemd/systemd-sysctl --cat-config": "# /usr/lib/sysctl.d/50-default.conf",
    [serviceShow]: unit.replace("loaded", "not-found"),
    "/usr/sbin/sysctl -n fs.inotify.max_user_watches": "524288",
    "/usr/sbin/sysctl -n fs.inotify.max_user_instances": "128",
    "/usr/sbin/sysctl -n fs.inotify.max_queued_events": "16384",
    "uname -m": "x86_64",
    "findmnt -n -o FSTYPE -T /": "xfs",
    "findmnt -n -o TARGET -T /home/agent": "/",
    "findmnt -n -o TARGET -T /var/tmp": "/",
    "test -x /usr/sbin/xfs_info": "",
    "test -f /usr/share/applications/ardia.desktop": "",
    "xdg-mime query default x-scheme-handler/http": "ardia.desktop",
    "xdg-mime query default x-scheme-handler/https": "ardia.desktop",
    "xdg-mime query default text/html": "ardia.desktop",
    "/usr/sbin/xfs_info /": "meta-data ftype=1\n reflink=1",
    "systemctl --user show iglo.code.service -p LoadState --value": "not-found",
    "apt-cache policy docker-ce": "https://download.docker.com/linux/ubuntu",
    "docker info": "ok",
    "docker buildx inspect --bootstrap multiarch": "Platforms: linux/amd64,linux/arm64",
    ...overrides,
  };
  const host: Host = {
    home: "/home/agent", name: "agent", uid: 1001, gid: 1002,
    read: (path) => files.get(path),
    run(cmd, options) {
      const key = cmd.join(" ");
      calls.push(key);
      if (key in answers) return answers[key];
      if (options?.input) files.set(cmd[cmd.length - 1], options.input);
      if (key.endsWith("service install")) {
        answers["systemctl --user show iglo.code.service -p LoadState --value"] = "loaded";
      }
      return options?.optional ? undefined : "";
    },
    async install(url) {
      calls.push(url);
      answers["test -x /home/agent/.local/bin/" + (url.includes("mise") ? "mise" : "iglo.code")] = "";
    },
  };
  return { host, calls, files, answers };
}

test("unattended CLI defaults to plan, refuses stray apply arguments", () => {
  const run = (...args: string[]) => Bun.spawnSync([process.execPath, "src/cli.ts", ...args]);
  const result = run();
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain("Ardia");
  expect(result.stdout.toString()).toContain("TailRemote");
  expect(result.stdout.toString()).not.toContain("Playwright");
  expect(run("--help").stdout.toString()).toContain("share --existing");
  expect(run("apply", "--unknown").exitCode).toBe(2);
});

test("plan and apply include private desktop tools without apt recommendations", async () => {
  const { host, calls } = fixture();
  await provision(host, false);
  const plan = hostPlan(false).join(" ").split(" ");
  const installed = calls.filter(s => s.includes("apt-get install ") && s.includes("--no-install-recommends "))
    .flatMap(s => s.split(" "));
  for (const pkg of ["util-linux", "sway", "xwayland", "grim", "wtype", "xdotool"]) {
    expect(plan).toContain(pkg);
    expect(installed).toContain(pkg);
  }
});

test("incompatible filesystems, root, scratch symlink or an existing customization stop before mutation", async () => {
  for (const override of [
    { "findmnt -n -o TARGET -T /home/agent": "/home" },
    { "/usr/sbin/xfs_info /": "ftype=1 reflink=0" },
    { "test -L /var/tmp/agents": "" },
    { "uname -m": "aarch64" },
  ]) {
    const { host, calls } = fixture(override);
    await expect(provision(host, false)).rejects.toThrow();
    expect(calls.some(x => x.startsWith("sudo"))).toBe(false);
  }
  const { host, files, calls } = fixture();
  expect(() => preflight({ ...host, uid: 0 })).toThrow("non-root");
  files.set("/etc/systemd/zram-generator.conf", "custom");
  await expect(provision(host, false)).rejects.toThrow("differs");
  expect(calls.some(x => x.startsWith("sudo"))).toBe(false);
});

test("sets up Ardia and disk scratch without restarting an existing service on rerun", async () => {
  const { host, calls, files } = fixture();
  await provision(host, false);
  expect(calls).toContain("sudo -n /home/agent/.local/bin/iglo.code browser setup");
  expect(calls).toContain("xdg-mime default ardia.desktop x-scheme-handler/http x-scheme-handler/https text/html");
  expect(calls.some(s => s.includes("qemu-user qemu-user-binfmt"))).toBe(true);
  expect(files.get("/etc/tmpfiles.d/iglo-os.conf")).toContain("0700 1001 1002 3d");
  expect(files.get("/home/agent/.config/systemd/user/iglo.code.service.d/90-iglo-os.conf"))
    .toContain("Environment=CLAUDE_CODE_TMPDIR=/var/tmp/agents");
  const dropIn = files.get("/home/agent/.config/systemd/user/iglo.code.service.d/90-iglo-os.conf");
  expect(dropIn).not.toMatch(/Memory(Low|Max|Min|High)=/);
  await provision(host, false);
  expect(calls.filter(s => s.includes("service install"))).toHaveLength(1);
  expect(calls.filter(s => s.includes("install -D"))).toHaveLength(4);
  expect(calls.filter(s => s.startsWith("https://"))).toHaveLength(2);
  expect(calls.join("\n")).not.toMatch(/restart|reboot|mkfs|docker|tailscale|playwright/);
});

test("Ubuntu 24.04 is rejected before sudo", async () => {
  const { host, calls, files } = fixture();
  files.set("/etc/os-release", 'VERSION_ID="24.04"\nID=ubuntu\n');
  await expect(provision(host, false)).rejects.toThrow("Expected Ubuntu 26.10 or 26.04 LTS");
  expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
});

test("Ubuntu 26.04 LTS keeps ARM emulation and checks the optional Docker builder", async () => {
  const { host, calls, files } = fixture({ "docker buildx inspect --bootstrap multiarch": "linux/amd64" });
  files.set("/etc/os-release", 'PRETTY_NAME="Ubuntu 26.04.1 LTS"\nVERSION_ID="26.04"\nVERSION_CODENAME=resolute\nID=ubuntu\n');
  await expect(provision(host, true)).rejects.toThrow("arm64");
  expect(calls.some(s => s.includes("qemu-user qemu-user-binfmt"))).toBe(true);
  expect(calls).toContain("docker buildx create --name multiarch --driver docker-container");
});

test("missing desktop entry leaves existing MIME settings alone", async () => {
  const { host, calls } = fixture({ "test -f /usr/share/applications/ardia.desktop": undefined });
  await expect(provision(host, false)).rejects.toThrow("desktop entry");
  expect(calls.some(s => s.startsWith("xdg-mime"))).toBe(false);
});

test("browser forwards one HTTP(S) argument without shell interpretation or sudo", () => {
  const calls: string[][] = [];
  const host = { home: "/home/agent", uid: 1001, run: (cmd: string[]) => { calls.push(cmd); return ""; } };
  const url = "https://example.org/?q=$(echo+bad)&flag=1";
  openBrowser(host, [url]);
  const invalid = [[], ["file:///etc/hosts"], ["https://"], ["--help"], ["javascript:alert(1)"], [url, "--help"]];
  for (const args of invalid) expect(() => openBrowser(host, args)).toThrow("Usage");
  expect(() => openBrowser({ ...host, uid: 0 }, [url])).toThrow("agent account");
  expect(calls).toEqual([["/home/agent/.local/bin/iglo.code", "browser", "open", url]]);
});

test("preflight rejects effective drop-in conflicts without disclosing environment values", async () => {
  for (const setting of ["PATH", "TMPDIR", "CLAUDE_CODE_TMPDIR", "UV_LINK_MODE"]) {
    const { host, calls } = fixture({ [serviceShow]: unit + `Environment=SECRET=private ${setting}=custom\n` });
    await expect(provision(host, false)).rejects.toThrow(new RegExp(`^Conflicting iglo.code service setting: ${setting}\\.$`));
    expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
  }
});

test("larger limits survive both the first apply and a repeat with managed settings loaded", async () => {
  const high = unit.replace("Soft=65536", "Soft=524288");
  const { host, files, calls, answers } = fixture({
    [serviceShow]: high,
    "/usr/sbin/sysctl -n fs.inotify.max_user_watches": "2097152",
    "/usr/sbin/sysctl -n fs.inotify.max_user_instances": "2048",
  });
  await provision(host, false);
  const dropIn = files.get(managed)!;
  expect(dropIn).toContain("LimitNOFILE=524288:524288");
  const limits = files.get("/etc/sysctl.d/90-iglo-os.conf")!;
  expect(limits).toContain("max_user_watches = 2097152");
  expect(limits).toContain("max_user_instances = 2048");
  expect(limits).toContain("max_queued_events = 65536");
  const env = dropIn.split("\n").filter(line => line.startsWith("Environment=")).map(line => line.slice(12)).join(" ");
  answers[serviceShow] = high + "Environment=" + env;
  answers["/usr/sbin/sysctl -n fs.inotify.max_queued_events"] = "65536";
  await provision(host, false);
  expect(calls.filter(s => s.includes("install -D"))).toHaveLength(4);
});

test("user manager PATH survives without copying other variables or duplicating tools", async () => {
  const path = "/home/agent/.local/bin:/usr/bin:/usr/games:/usr/local/games:/snap/bin";
  const { host, files } = fixture({ "systemctl --user show-environment": "SECRET=private\nPATH=" + path });
  await provision(host, false);
  const content = files.get(managed)!;
  expect(content).toContain("Environment=PATH=/home/agent/.local/share/mise/shims:/home/agent/.bun/bin:" + path + "\n");
  expect(content).not.toContain("private");
});

test("unsafe user manager PATH and conflicting inherited scratch abort before sudo", async () => {
  for (const value of ["PATH=/usr/bin:/path%u", "PATH=/usr/bin::/bin", "PATH=/usr/bin\nTMPDIR=/secret"]) {
    const { host, calls } = fixture({ "systemctl --user show-environment": value });
    await expect(provision(host, false)).rejects.toThrow(/manager PATH|setting: TMPDIR/);
    expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
  }
});

test("boot sysctls respect config order, dotted and slash keys and error suppression", async () => {
  const cmd = "/usr/lib/systemd/systemd-sysctl --cat-config";
  for (const key of ["fs.inotify.max_user_instances", "-fs/inotify/max_user_instances", "-/fs/inotify/max_user_instances"]) {
    const { host, calls } = fixture({ [cmd]: "# /etc/sysctl.d/99-custom.conf\n" + key + "=64" });
    await expect(provision(host, false)).rejects.toThrow("later sysctl.d");
    expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
  }
  const { host, files } = fixture({ [cmd]: "# /etc/sysctl.d/10-early.conf\nfs.inotify.max_user_watches=256\n# /etc/sysctl.d/99-final.conf\nfs.inotify.max_user_instances=2048" });
  await provision(host, false);
  expect(files.get("/etc/sysctl.d/90-iglo-os.conf")).toContain("max_user_instances = 2048");
});

test("quoted settings are compared in full and unrelated quoted values do not interfere", async () => {
  const { host, calls } = fixture({ [serviceShow]: unit + 'Environment="TMPDIR=/var/tmp/agents custom"\n' });
  await expect(provision(host, false)).rejects.toThrow(/^Conflicting iglo.code service setting: TMPDIR\.$/);
  expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
  const valid = fixture({ [serviceShow]: unit + 'Environment="OTHER=example TMPDIR=/tmp" "TMPDIR=/var/tmp/agents"\n' });
  await provision(valid.host, false);
});

test("ambiguous leading-zero boot values stop before sudo", async () => {
  const { host, calls } = fixture({
    "/usr/lib/systemd/systemd-sysctl --cat-config": "# /etc/sysctl.d/99-local.conf\nfs.inotify.max_user_instances=01024",
  });
  await expect(provision(host, false)).rejects.toThrow("Cannot determine effective fs.inotify.max_user_instances");
  expect(calls.some(s => s.startsWith("sudo"))).toBe(false);
});
