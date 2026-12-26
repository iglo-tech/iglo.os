# Provision an Ubuntu agent host

Use Ubuntu Server 26.10 x86-64 for new machines. Plan to upgrade before [Ubuntu 26.10 support ends in July 2027](https://documentation.ubuntu.com/release-notes/26.10/). Existing Ubuntu Server 26.04 LTS hosts remain supported.

Use one XFS root filesystem with `ftype=1` and `reflink=1`. Keep the account’s home and `/var/tmp` on this mount. Use a standard local account with a home directory, user systemd session and non-interactive sudo. Install Bun, Git, CA certificates and enable Ubuntu's universe packages. Keep a second way into the machine.

## Preview the setup

With Git and [Bun](https://bun.sh/) installed, clone the repository and preview the plan. The CLI runs directly from the checkout.

```sh
git clone https://github.com/iglo-tech/iglo.os.git
cd iglo.os
bun src/cli.ts plan
```

`plan` is the default command. It prints intended actions without running probes, installing packages or accessing the network. Run the remaining commands from the repository root on the target host.

To run just the preflight checks, use the command below. If xfsprogs is missing, apply installs it and checks the XFS features before continuing.

```sh
bun -e 'import { preflight, localHost } from "./src/host.ts"; console.log(preflight(localHost()))'
```

For a broader [host check](doctor.md), run `bun src/cli.ts doctor`. Missing components can cause this read-only check to fail before setup.

## Apply

Read the plan and the [provisioning source](../src/host.ts) before using sudo. Run these as the dedicated non-root agent account over SSH from a headless session. Only run agents you trust with this account. Start with a disposable VM and take a snapshot before applying. A clean-machine install and a live TailRemote session between two machines still need end-to-end testing.

```sh
bun src/cli.ts apply
bun src/cli.ts doctor --json
```

Apply checks the machine, then refreshes apt metadata, installs build and desktop packages, and configures the following.

- Development tools include Git, Git LFS, GitHub CLI and native build tools.
- Scratch uses `/var/tmp/agents` with mode `0700` and a three-day age policy through systemd-tmpfiles. The iglo.code user service sets `TMPDIR` and `CLAUDE_CODE_TMPDIR`. Keep large files out of `/tmp`.
- A ZRAM device uses zstd with half the host RAM as its logical size. Existing disk swap stays. The host enables earlyoom, periodic TRIM and login lingering. The file descriptor and inotify limits are minimums. Apply reads the current values before making changes and preserves higher limits. Conflicting service environment settings, environment files, pending systemd reloads and unreadable limits stop apply before package installation. Apply also reads the merged boot configuration through systemd-sysctl and stops if a later file lowers a managed inotify limit. Review the unit and reload the user manager after any manual edits.
- [mise](https://mise.jdx.dev/) installs missing global defaults for Node LTS, pnpm, Python, uv, Rust and Bun. The command installs the Rust ARM64 target alongside Ubuntu cross-compilers and QEMU. The user service keeps the user manager’s PATH and prepends missing tool directories. Apply stops if it cannot represent all directories safely or inherited settings conflict. The service gets mise shims, a Cargo ARM64 linker and `UV_LINK_MODE=clone`.
- If `~/.local/bin/iglo.code` is missing, the [iglo.code installer](https://github.com/iglo-tech/iglo.code/blob/main/scripts/install.sh) provides the stable release by default. The official installer supports `IGLO_CODE_VERSION` for an exact release. The mise and iglo.code bootstrap scripts are downloaded over HTTPS and run as the user. The iglo.code browser installer runs with sudo.
- Ardia and its CLI are the browser defaults. iglo.code browser setup manages the CLI under `/opt/iglo-ardia` on headless Linux. The `/usr/bin/ardia` launcher starts the browser itself. Use iglo.code preview tools or the managed CLI for browser interactions. Keep the profile under the same dedicated account.
- The iglo.code background service installs locally if missing. The default sharing transport is TailRemote.

## Rerun after a change

Apply stops on an error and does not roll back earlier steps. It refuses to overwrite different managed file contents. Inspect each conflicting file before reconciling. Reruns repeat apt checks and browser setup. An existing iglo.code service stays running, so restart it only when idle to activate changes. For custom settings inspect `/etc/tmpfiles.d/iglo-os.conf`, `/etc/sysctl.d/90-iglo-os.conf`, `/etc/systemd/zram-generator.conf` and `~/.config/systemd/user/iglo.code.service.d/90-iglo-os.conf`.

## Choose a screen

On a fresh host, apply installs upstream TailRemote for Wayland. Run `bun src/cli.ts share -- /usr/bin/PROGRAM` with a graphical executable after setting up Tailscale. This explicitly starts a fresh Sway desktop with a temporary home. It leaves existing browser windows on their original display.

On a host with the supported X11 TailRemote fork already installed, apply preserves the fork. Use `bun src/cli.ts share --existing` to print the verified URL of a running follower. This mode does not start a follower or open a new route. See the [TailRemote guide](tailremote.md) for requirements. The plan command starts no service in either configuration.

## Browser links and controls

After browser setup, apply verifies the Ardia launcher and runs `xdg-mime` as the agent account. It assigns `ardia.desktop` to HTTP, HTTPS and HTML, replacing earlier defaults for those three types. Other file associations remain untouched. Reapply restores those defaults.

```sh
bun src/cli.ts browser 'https://example.org/'
```

This sends one HTTP(S) URL to `iglo.code browser open`. Run it in an iglo.code thread terminal to target that thread. When a thread cannot take the link, iglo.code tries the host's default browser, which needs a running graphical session. The command can print the URL and exit successfully without showing a window. Verify the page through the thread preview, and use the managed Ardia CLI for interactions.

## iglo.code integrations

These features depend on the iglo.code build running on the host. A fresh setup
uses the stable installer by default. Running `apply` again keeps an existing
iglo.code installation.

### Private Linux desktops

On builds with [Linux desktop support](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/linux-desktops.md),
open a thread on the target machine with **Full access** and plan mode off.
Ask the agent to start a private desktop with `thread_desktop` and run the
application there. Open the **Linux** tab in Preview. Use **Take control** to
interact and **Release control** to let the agent continue. Input requires
permission to control both Preview and terminals. Closing the tab ends the apps.

The stream uses the existing iglo.code connection, independently of TailRemote.
`apply` installs Sway, `swaymsg`, XWayland, `setpriv`, `grim`, `wtype` and
`xdotool` for this workflow.

### Fleet diagnostics

On builds with [Fleet diagnostics](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/fleet.md#checking-a-machine),
background sampling checks for current problems. Reload the machine page in your
browser for a deeper check. Reloading the Fleet overview checks each available
machine you have permission to inspect.

To include the local [doctor report](doctor.md), set two variables in the
iglo.code server environment on each participating host.

| Variable | Value |
| --- | --- |
| `IGLO_CODE_DOCTOR_ROOT` | Absolute path to a trusted iglo.os checkout |
| `IGLO_CODE_DOCTOR_BUN` | Absolute path to the Bun executable |

`apply` leaves both variables unset on a fresh machine. Anyone with diagnostics
access can trigger `bun src/cli.ts doctor --json` as the server user once you
enable the integration. Keep both paths under trusted control.

## Optional Docker builds

Configure [Docker's official Ubuntu apt repository](https://docs.docker.com/engine/install/ubuntu/#install-using-the-apt-repository) and resolve conflicting packages manually. Review the impact of container port publishing and Docker group permissions before proceeding. `apply --docker` installs Docker CE, Buildx and Compose, starts the daemon and bootstraps the named multiarch builder. If the user lacks socket access, provide it separately and start a fresh login before rerunning. The builder is selected explicitly for builds.

```sh
bun src/cli.ts plan --docker
bun src/cli.ts apply --docker
docker buildx inspect --bootstrap multiarch
docker run --rm --platform linux/arm64 alpine uname -m
```

The final command pulls and runs a container. Expect `aarch64`. The standard doctor command only inspects local state.

## Finish access and verify

1. Set the intended timezone before scheduling tasks. Confirm clock sync, unattended security updates and sleep policy. Keep SSH and firewall changes separate. Provisioning does not change partitions, fstab, sudo privileges, user groups, SSH access or Tailscale enrollment.
2. Install and join [Tailscale](https://tailscale.com/download/linux) separately. Grant the agent account operator access only on a trusted host. Use `iglo.code up` to configure Tailscale HTTPS. Confirm HTTPS responds before pairing or linking machines. Check `iglo.code environment list` from each peer.
3. [Connect to iglo.code](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/remote-access.md) and sign in to GitHub and your coding provider on each host. For non-interactive SSH, place the following export before any early return in `~/.bashrc` and in `~/.profile`. Verify tool versions over SSH from another computer.

   ```sh
   export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$HOME/.bun/bin:$PATH"
   ```

4. If you need named HTTPS preview URLs, install [portless](https://portless.sh/) separately and check its proxy and local trust with `portless doctor`. The host command does not change your trust store.
5. Check `iglo.code service status`, open the first Ardia window through iglo.code and confirm CLI control. Run `bun src/cli.ts doctor` again after a planned reboot. Review warnings, including optional components.
