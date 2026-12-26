import { homedir, userInfo } from "node:os";
import { readFileSync, lstatSync } from "node:fs";

const scratch = "/var/tmp/agents";
const installer = "https://raw.githubusercontent.com/iglo-tech/iglo.code/main/scripts/install.sh";
const packages = [
  "build-essential", "pkg-config", "cmake", "libssl-dev", "libffi-dev", "zlib1g-dev",
  "git", "git-lfs", "gh", "curl", "ca-certificates", "gnupg", "ripgrep", "fd-find", "jq",
  "tmux", "btop", "unzip", "zip", "xz-utils", "zstd", "sqlite3", "xfsprogs", "bubblewrap",
  "earlyoom", "systemd-zram-generator", "gcc-aarch64-linux-gnu", "g++-aarch64-linux-gnu",
  "libc6-dev-arm64-cross", "sway", "xwayland", "x11-utils", "pipewire", "xdg-utils",
];
const dockerPackages = ["docker-ce", "docker-ce-cli", "containerd.io", "docker-buildx-plugin", "docker-compose-plugin"];

export function hostPlan(docker: boolean) {
  return [
    "Check Ubuntu 24.04 or 26.04 LTS x86-64, non-root user, sudo, systemd and XFS.",
    "Refresh apt and install missing packages plus ARM emulation: " + packages.join(" "),
    "Set up disk scratch, ZRAM, earlyoom, TRIM, inotify limits and user lingering.",
    "Install missing developer tools via mise and configure ARM64 cross-compilation.",
    ...(docker ? ["Install Docker CE from configured apt sources and prepare the multiarch builder."] : []),
    "Install iglo.code if missing, install Ardia and its CLI, then make Ardia the user default for HTTP, HTTPS and HTML.",
    "Install the local iglo.code user service if missing. Leave existing sessions running.",
  ];
}

type CommandOptions = { input?: string; capture?: boolean; optional?: boolean };
export interface Host {
  home: string;
  uid: number;
  gid: number;
  name: string;
  read: (path: string) => string | undefined;
  run: (cmd: string[], options?: CommandOptions) => string | undefined;
  install: (url: string) => Promise<void>;
}

export function localHost(): Host {
  const { uid, gid, username: name } = userInfo();
  const home = homedir();
  const env = {
    ...process.env,
    LC_ALL: "C",
    PATH: `${home}/.local/bin:${home}/.local/share/mise/shims:${process.env.PATH}`,
    TMPDIR: scratch,
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER: "aarch64-linux-gnu-gcc",
  };
  function run(cmd: string[], opts: CommandOptions = {}) {
    const result = Bun.spawnSync(cmd, {
      cwd: home, env,
      stdin: opts.input === undefined ? "ignore" : Buffer.from(opts.input),
      stdout: opts.capture ? "pipe" : "inherit",
      stderr: opts.optional ? "ignore" : "inherit",
    });
    if (!result.success) {
      if (opts.optional && !result.signalCode) return undefined;
      throw new Error(`Command failed: ${cmd.join(" ")}`);
    }
    return result.stdout?.toString().trim() ?? "";
  }
  return {
    home, uid, gid, name, run,
    read(path) {
      if (path === "/etc/os-release") return readFileSync(path, "utf8");
      const file = lstatSync(path, { throwIfNoEntry: false });
      if (!file) return undefined;
      if (!file.isFile()) throw new Error(`Expected a regular file: ${path}`);
      return readFileSync(path, "utf8");
    },
    async install(url) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${response.status}`);
      run(["sh"], { input: await response.text() });
    },
  };
}

function checkXfs(host: Host) {
  const info = host.run(["/usr/sbin/xfs_info", "/"], { capture: true }) ?? "";
  if (!/\breflink=1\b/.test(info) || !/\bftype=1\b/.test(info))
    throw new Error("XFS must support reflinks and d_type.");
}

export function preflight(host: Host) {
  const { run, read, home, uid, gid, name } = host;
  const get = (...cmd: string[]) => run(cmd, { capture: true });
  const has = (...cmd: string[]) => run(cmd, { capture: true, optional: true }) !== undefined;
  const release = read("/etc/os-release") ?? "";
  const version = /^VERSION_ID="?([0-9.]+)"?$/m.exec(release)?.[1];
  if (!/^ID="?ubuntu"?$/m.test(release) || !["24.04","26.04"].includes(version ?? "") ||
      get("uname", "-m") !== "x86_64") throw new Error("Expected Ubuntu 24.04 or 26.04 LTS on x86-64.");
  if (uid <= 0 || !/^\/[A-Za-z0-9_./-]+$/.test(home) || !/^[a-z_][a-z0-9_-]*$/.test(name))
    throw new Error("Run as the dedicated non-root agent user with a standard home and username.");
  if (get("findmnt", "-n", "-o", "FSTYPE", "-T", "/") !== "xfs" ||
      [home, "/var/tmp"].some(path => get("findmnt", "-n", "-o", "TARGET", "-T", path) !== "/"))
    throw new Error("Expected a single XFS root including the user's home and /var/tmp.");
  if (has("test", "-L", scratch) || has("mountpoint", "-q", scratch) ||
      (has("test", "-e", scratch) && get("stat", "-c", "%u:%F", scratch) !== `${uid}:directory`))
    throw new Error(`Expected ${scratch} to be absent or a local directory owned by ${name}.`);
  get("systemctl", "--user", "show", "-p", "Version");
  if (has("test", "-x", "/usr/sbin/xfs_info")) checkXfs(host);
  return version;
}

const inotify = {
  max_user_watches: 1048576,
  max_user_instances: 1024,
  max_queued_events: 65536,
};

function integer(value: string | undefined, key: string) {
  if (!value || !/^(?:0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error(`Cannot determine effective ${key}.`);
  return Number(value);
}

function settings(host: Host) {
  const { home, run } = host;
  const boot = run(["/usr/lib/systemd/systemd-sysctl", "--cat-config"], { capture: true });
  if (boot === undefined) throw new Error("Cannot inspect systemd-sysctl configuration.");
  const later = new Map<string, string>();
  let file = "";
  for (const line of boot.split("\n")) {
    const header = /^# \/.*?\/sysctl\.d\/([^/]+\.conf)$/.exec(line);
    if (header) file = header[1];
    if (file <= "90-iglo-os.conf") continue;
    const entry = /^\s*-?\s*\/?(fs[./]inotify[./]\w+)\s*=\s*(.*)$/.exec(line);
    if (entry) later.set(entry[1].replaceAll("/", "."), entry[2].trim());
  }
  const sysctl = Object.entries(inotify).map(([name, minimum]) => {
    const key = "fs.inotify." + name;
    const value = run(["/usr/sbin/sysctl", "-n", key], { capture: true });
    const target = Math.max(integer(value, key), minimum);
    const atBoot = later.has(key) ? integer(later.get(key), key) : target;
    if (atBoot < target)
      throw new Error(`A later sysctl.d file lowers ${key}. Reconcile before applying.`);
    return `${key} = ${atBoot}\n`;
  }).join("");

  const unit = "iglo.code.service";
  const output = run(["systemctl", "--user", "show", unit, "-p", "LoadState,NeedDaemonReload,Environment,EnvironmentFiles,UnsetEnvironment,LimitNOFILE,LimitNOFILESoft"], { capture: true });
  const property = (key: string) => output?.split("\n").find(line => line.startsWith(key + "="))?.slice(key.length + 1);
  const loaded = property("LoadState");
  if (loaded !== "loaded" && loaded !== "not-found")
    throw new Error("Cannot safely provision the current iglo.code unit.");
  if (property("NeedDaemonReload") !== "no" || property("EnvironmentFiles") || property("UnsetEnvironment"))
    throw new Error("Review pending systemd changes and environment overrides before applying.");

  const inherited = run(["systemctl", "--user", "show-environment"], { capture: true })?.split("\n") ?? [];
  const managerValue = (key: string) => inherited.find(line => line.startsWith(key + "="))?.slice(key.length + 1);
  const paths = managerValue("PATH")?.split(":");
  if (!paths?.length || paths.some(dir => !/^\/[A-Za-z0-9_+./-]*$/.test(dir)))
    throw new Error("Cannot safely preserve the systemd user manager PATH.");
  const tools = [`${home}/.local/bin`, `${home}/.local/share/mise/shims`, `${home}/.bun/bin`];
  const environment = {
    TMPDIR: scratch,
    CLAUDE_CODE_TMPDIR: scratch,
    UV_LINK_MODE: "clone",
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER: "aarch64-linux-gnu-gcc",
    PATH: [...tools.filter(dir => !paths.includes(dir)), ...paths].join(":"),
  };
  const existing = (property("Environment") ?? "").match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\S+/g) ?? [];
  const variables = Object.entries(environment).map(([key, value]) => {
    const conflict = existing.some(entry => {
      const pair = entry.replace(/^(["'])(.*)\1$/, "$2");
      return pair.startsWith(key + "=") && pair !== key + "=" + value;
    });
    const fromManager = managerValue(key);
    if (conflict || (key !== "PATH" && fromManager !== undefined && fromManager !== value))
      throw new Error(`Conflicting iglo.code service setting: ${key}.`);
    return `Environment=${key}=${value}\n`;
  }).join("");
  const limit = (key: string, minimum: number) => {
    const current = property(key);
    return current === "infinity" ? current : Math.max(integer(current, key), minimum);
  };
  const limits = `${limit("LimitNOFILESoft", 65536)}:${limit("LimitNOFILE", 524288)}`;
  const dropIn = `[Service]\n${variables}LimitNOFILE=${limits}\nExecStartPre=/usr/bin/mkdir -p -m 0700 ${scratch}\n`;
  return { sysctl, dropIn };
}

export async function provision(host: Host, docker: boolean) {
  const version = preflight(host);
  const { run, read, home, uid, gid, name } = host;
  const get = (...cmd: string[]) => run(cmd, { capture: true });
  const has = (...cmd: string[]) => run(cmd, { capture: true, optional: true }) !== undefined;
  const sudo = (...cmd: string[]) => run(["sudo", "-n", ...cmd]);
  const { sysctl, dropIn } = settings(host);
  const userDir = `${home}/.config/systemd/user`;
  const files = [
    ["/etc/tmpfiles.d/iglo-os.conf", `d ${scratch} 0700 ${uid} ${gid} 3d\n`],
    ["/etc/sysctl.d/90-iglo-os.conf", sysctl],
    ["/etc/systemd/zram-generator.conf", "[zram0]\nzram-size = ram / 2\ncompression-algorithm = zstd\nswap-priority = 100\n"],
    [`${userDir}/iglo.code.service.d/90-iglo-os.conf`, dropIn],
  ] as const;
  const missing = files.filter(([path, body]) => {
    const current = read(path);
    if (current !== undefined && current !== body) throw new Error(`Local configuration differs: ${path}. Reconcile before applying.`);
    return current === undefined;
  });
  sudo("true");
  sudo("apt-get", "update");
  const apt = (...names: string[]) => sudo("env", "DEBIAN_FRONTEND=noninteractive", "apt-get", "install", "-y", "--no-remove", "--no-upgrade", "--no-install-recommends", ...names);
  apt("xfsprogs");
  checkXfs(host);
  apt(...packages, ...(version === "24.04" ? ["qemu-user-static", "binfmt-support"] : ["qemu-user", "qemu-user-binfmt"]));
  for (const [path, body] of missing) {
    const prefix = path.startsWith("/etc/") ? ["sudo", "-n"] : [];
    run([...prefix, "install", "-D", "-m", "0644", "/dev/stdin", path], { input: body });
  }
  sudo("systemd-tmpfiles", "--create", files[0][0]);
  sudo("sysctl", "-p", files[1][0]);
  sudo("systemctl", "daemon-reload");
  sudo("systemctl", "enable", "--now", "earlyoom.service", "fstrim.timer");
  sudo("systemctl", "start", "dev-zram0.swap");
  sudo("loginctl", "enable-linger", name);

  const local = `${home}/.local/bin`;
  if (!has("test", "-x", `${local}/mise`)) await host.install("https://mise.run");
  const mise = `${local}/mise`;
  for (const tool of ["node@lts", "pnpm@latest", "python@latest", "uv@latest", "rust@latest", "bun@latest"]) {
    const id = tool.split("@")[0];
    if (!get(mise, "ls", "--global", "--current", "--no-header", id))
      run([mise, "use", "--global", tool]);
  }
  run([mise, "install"]);
  run([mise, "exec", "--", "rustup", "target", "add", "aarch64-unknown-linux-gnu"]);
  if (docker) {
    if (!get("apt-cache", "policy", "docker-ce")?.includes("https://download.docker.com/linux/ubuntu"))
      throw new Error("Configure Docker's official Ubuntu apt source before using --docker.");
    apt(...dockerPackages);
    sudo("systemctl", "enable", "--now", "docker");
    if (!has("docker", "info")) throw new Error("Check Docker socket permissions, then rerun apply --docker.");
    if (!has("docker", "buildx", "inspect", "multiarch"))
      run(["docker", "buildx", "create", "--name", "multiarch", "--driver", "docker-container"]);
    const platforms = get("docker", "buildx", "inspect", "--bootstrap", "multiarch") ?? "";
    if (!platforms.includes("linux/amd64") || !platforms.includes("linux/arm64"))
      throw new Error("Expected amd64 and arm64 in Buildx multiarch.");
  }
  const iglo = `${local}/iglo.code`;
  if (!has("test", "-x", iglo)) await host.install(installer);
  sudo(iglo, "browser", "setup");
  if (!has("test", "-f", "/usr/share/applications/ardia.desktop"))
    throw new Error("Missing Ardia desktop entry after browser setup.");
  const types = ["x-scheme-handler/http", "x-scheme-handler/https", "text/html"];
  run(["xdg-mime", "default", "ardia.desktop", ...types]);
  for (const type of types) {
    if (get("xdg-mime", "query", "default", type) !== "ardia.desktop")
      throw new Error(`Cannot set Ardia as the default for ${type}. Check user MIME settings.`);
  }
  run(["systemctl", "--user", "daemon-reload"]);
  if (get("systemctl", "--user", "show", "iglo.code.service", "-p", "LoadState", "--value") === "not-found")
    run([iglo, "service", "install"]);
  else console.log("Existing service preserved. Restart it when idle to activate changed settings.");
}
