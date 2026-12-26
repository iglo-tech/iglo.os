# <img src="docs/iglo-os.svg" width="32" height="32" align="absmiddle" alt=""> iglo.os

Set up a dedicated Ubuntu machine for coding agents and run it without a monitor.

Run a build on the machine, open the app in a signed-in browser, and watch an agent
test a native window from your laptop. iglo.os prepares the host.
[iglo.code](https://github.com/iglo-tech/iglo.code) runs the agents and shows their work.

[Project page](https://iglo.tech/projects/iglo-os/) · [Quick start](#quick-start) · [Compare with t3os](#igloos-and-t3os) · [Provisioning](docs/provisioning.md) · [Host checks](docs/doctor.md) · [Screen sharing](docs/tailremote.md)

## Quick start

With Git and [Bun](https://bun.sh/) installed, inspect the setup from a checkout.
The CLI runs directly from source.

```sh
git clone https://github.com/iglo-tech/iglo.os.git
cd iglo.os
bun src/cli.ts plan
```

`plan` is the default command. It prints the steps without probing the machine,
accessing the network or changing any settings. On the target host, check what
is already working with `bun src/cli.ts doctor`. Missing components can cause
this read-only check to fail before setup.

**Experimental.** Try a disposable VM first. A full install on a clean machine
and a live TailRemote session between two machines still need end-to-end testing.

### Prepare the host

- Use Ubuntu Server **26.10** on x86-64. The CLI also supports **26.04 LTS**.
- Start with one XFS root filesystem with `reflink=1` and `ftype=1`. The agent's
  home and `/var/tmp` must be on that mount. iglo.os leaves partitioning to you.
- Enable the Ubuntu `universe` repository and install Git, Bun and CA certificates.
- Connect over SSH as a dedicated non-root user with a systemd user session
  and non-interactive sudo. Only run agents you trust with this account.

Read the [provisioning guide](docs/provisioning.md) and take a snapshot before
running `apply`. It installs packages, runs upstream installers, changes the
account's default browser and configures system and user services.

```sh
bun src/cli.ts apply
bun src/cli.ts doctor
```

If a step fails, earlier changes remain. Resolve the reported problem before
rerunning. A rerun checks packages and repeats browser setup. It stops on
conflicting managed configuration files and leaves a running iglo.code service
alone.

You control SSH, the firewall, Tailscale enrollment and pairing.
[Connect to iglo.code](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/remote-access.md)
and sign in to a coding provider before starting a thread.

## What you get

| Area | Setup |
| --- | --- |
| Agent sessions | An iglo.code user service that can run after you log out. |
| Development | Git, Git LFS, GitHub CLI, build tools and [mise](https://mise.jdx.dev/) defaults for Node.js, pnpm, Python, uv, Rust and Bun. |
| ARM64 builds | GCC and G++ cross-compilers, the Rust Linux ARM64 target and QEMU user emulation on x86-64. |
| Long-running jobs | Disk-backed scratch space in `/var/tmp/agents` with three-day cleanup, compressed swap with zram, earlyoom, periodic TRIM and higher file and watcher limits where needed. |
| Browser | [Ardia](https://github.com/ardia-browser/ardia) for HTTP, HTTPS and HTML, with the Ardia CLI managed by iglo.code. |
| Native apps | Headless Sway and XWayland with screen capture and input tools. [TailRemote](https://github.com/LewisOrton/tailremote) for sharing a screen across machines. |

For container builds, [prepare Docker's apt source and socket access](docs/provisioning.md#optional-docker-builds)
and add `--docker` to both `plan` and `apply`. This installs Docker CE, Compose and
Buildx and checks that the `multiarch` builder supports `linux/amd64` and `linux/arm64`.

## Work from another machine

**Open a web app.** From an iglo.code thread terminal, open a page on the agent
host and check it in Preview.

```sh
bun src/cli.ts browser https://example.org/
```

Sign in once in Ardia. Threads on the host share that persistent profile,
including changes to login state. If the thread cannot open the link, iglo.code
tries the host browser. On a headless host it can print the URL and exit
successfully without opening a window.

**Test a native app.** On iglo.code builds with
[private Linux desktops](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/linux-desktops.md),
ask an agent to run the app on its own desktop. Watch or take control in the
thread's **Linux** tab in Preview. Each desktop has its own display and input.

**Share a screen with a trusted device.** For a separate TailRemote session,
[set up Tailscale Serve and limit viewer access](docs/tailremote.md) first.
Then try a dialog on a temporary desktop.

```sh
bun src/cli.ts share -- /usr/bin/xmessage 'Hello from iglo.os'
```

Open the printed HTTPS address on the other device. Dismiss the dialog to
end the share. The viewer can control the desktop. The app uses a
temporary home and retains the agent user's file permissions.

On hosts already running the supported X11 follower, use
`bun src/cli.ts share --existing` instead. It prints the verified viewer URL. The viewer can see
signed-in windows. Only one TailRemote share can run per host.

**Check a failed job.** Run `bun src/cli.ts doctor --json` for a timestamped
report. It distinguishes a job hitting its memory limit from a system-wide
out-of-memory event. See [how to read the checks](docs/doctor.md) and
[what each session keeps](docs/decisions.md).

## iglo.os and t3os

Choose **iglo.os** if you already have a compatible Ubuntu host and want to
keep its disk layout and access policy. Choose **[t3os](https://github.com/pingdotgg/t3os)**
if you can erase a spare PC and want the installer to handle the OS and remote
access too.

| | iglo.os | [t3os 0.0.6](https://github.com/pingdotgg/t3os/releases/tag/v0.0.6) |
| --- | --- | --- |
| Starting point | Run a Bun CLI on Ubuntu Server 26.10 or 26.04 LTS. | [Boot a prepared USB drive](https://github.com/pingdotgg/t3os/blob/v0.0.6/README.md#start) to erase the target disk and install Ubuntu Server 26.04. |
| Storage | One XFS root. Builds and agent data share the available space. | [LVM layout](https://github.com/pingdotgg/t3os/blob/v0.0.6/stick/root/usr/local/lib/t3os/storage.sh) with XFS for home and a separate T3 Code data volume when space allows. |
| Remote access | Bring your own SSH and firewall policy. Pair machines in iglo.code. | [Sets up key-based SSH and firewall rules](https://github.com/pingdotgg/t3os/blob/v0.0.6/README.md#what-it-does-to-the-pc) during installation. |
| Browser work | iglo.code Preview and the Ardia CLI use the signed-in profile. | [Agent instructions](https://github.com/pingdotgg/t3os/blob/v0.0.6/stick/root/etc/t3os/AGENTS.md) recommend headless Chrome with Playwright for web tests and a visible screen for sign-in. |
| Native apps | Private Sway desktops in compatible iglo.code builds. TailRemote for host-level sharing. | [Session screens](https://github.com/pingdotgg/t3os/blob/v0.0.6/docs/daily-use.md#watch-an-agent) and a main screen accessible through VNC. |
| Diagnostics | Local `doctor` with text and versioned JSON output. Optional [Fleet integration](docs/provisioning.md#iglocode-integrations). | [`t3os-doctor`](https://github.com/pingdotgg/t3os/blob/v0.0.6/bin/t3os-doctor) checks local or multiple remote hosts over SSH and can mask addresses in reports. |

## Development

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
```

The [Docker smoke test](docs/tailremote.md#reproduce-the-offline-smoke-test)
runs Sway, XWayland and TailRemote with a simulated Tailscale connection.
