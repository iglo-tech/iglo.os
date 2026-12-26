# Provision an Ubuntu agent host

Use Ubuntu Server 26.10 x86-64 for new machines. Plan to upgrade before [Ubuntu 26.10 support ends in July 2027](https://documentation.ubuntu.com/release-notes/26.10/). Existing Ubuntu Server 26.04 LTS hosts remain supported.

Use one XFS filesystem for root, home and /var/tmp, with ftype=1 and reflink=1. Use a standard local account with a home directory, user systemd session and non-interactive sudo. Install Bun, Git, CA certificates and enable Ubuntu's universe packages. Keep a second way into the machine.

The plan prints intended actions without running probes, installing packages or accessing the network. To run just the preflight checks on the target, use the second command. If xfsprogs is missing, apply installs it and checks the XFS features before continuing.

```sh
bun src/cli.ts plan
bun -e 'import { preflight, localHost } from "./src/host.ts"; console.log(preflight(localHost()))'
```

## Apply

Read the plan and the provisioning source before using sudo. Run these as the agent account over SSH from a headless session. Start with a disposable VM and take a snapshot before applying. This is an early implementation with fixture coverage. A clean-machine install has yet to be verified.

```sh
bun src/cli.ts apply
bun src/cli.ts doctor --json
```

Apply checks the machine, then refreshes apt metadata, installs build and desktop packages, and configures the following.

- Scratch uses /var/tmp/agents with mode 0700 and a three-day age policy through systemd-tmpfiles. The iglo.code user service sets TMPDIR and CLAUDE_CODE_TMPDIR. Keep large files out of /tmp.
- A ZRAM device uses zstd with half the host RAM as its logical size. Existing disk swap stays. The host enables earlyoom, periodic TRIM and login lingering. The file descriptor and inotify limits are minimums. Apply reads the current values before making changes and preserves higher limits. Conflicting service environment settings, environment files, pending systemd reloads and unreadable limits stop apply before package installation. Apply also reads the merged boot configuration through systemd-sysctl and stops if a later file lowers a managed inotify limit. Review the unit and reload the user manager after any manual edits.
- [mise](https://mise.jdx.dev/) installs missing global defaults for Node LTS, pnpm, Python, uv, Rust and Bun. The command installs the Rust ARM64 target alongside Ubuntu cross-compilers and QEMU. The user service keeps the user manager’s PATH and prepends missing tool directories. Apply stops if it cannot represent all directories safely or inherited settings conflict. The service gets mise shims, a Cargo ARM64 linker and UV_LINK_MODE=clone.
- The [iglo.code installer](https://github.com/iglo-tech/iglo.code/blob/main/scripts/install.sh) provides the stable release by default. The official installer supports IGLO_CODE_VERSION for an exact release. Use the standard ~/.local/bin location. The mise and iglo.code bootstrap scripts are downloaded over HTTPS and run as the user. The iglo.code browser installer runs with sudo.
- Ardia and its CLI are the browser defaults. iglo.code browser setup manages the CLI under /opt/iglo-ardia on headless Linux. The /usr/bin/ardia launcher starts the browser itself. Use iglo.code preview tools or the managed CLI for browser interactions. Keep the profile under the same dedicated account.
- The iglo.code background service installs locally if missing. The default sharing transport is TailRemote.

## Choose a screen

On a fresh host, apply installs upstream TailRemote for Wayland. Run `bun src/cli.ts share -- /usr/bin/PROGRAM` with a graphical executable after setting up Tailscale. This explicitly starts a fresh Sway desktop with a temporary home. It does not mirror the existing browser profile.

On a host with the supported X11 TailRemote fork already installed, apply preserves the fork. Use `bun src/cli.ts share --existing` to print the verified URL of a running follower. This mode does not start a follower or open a new route. See the [TailRemote guide](tailremote.md) for requirements. The plan command starts no service in either configuration.

Apply stops on an error and does not roll back earlier steps. It refuses to overwrite different managed file contents. Inspect each conflicting file before reconciling. Reruns repeat apt checks and browser setup. An existing iglo.code service stays running, so restart it only when idle to activate changes. For custom settings inspect /etc/tmpfiles.d/iglo-os.conf, /etc/sysctl.d/90-iglo-os.conf, /etc/systemd/zram-generator.conf and ~/.config/systemd/user/iglo.code.service.d/90-iglo-os.conf.

## Browser links and controls

After browser setup, apply verifies the Ardia launcher and runs `xdg-mime` as the agent account. It assigns `ardia.desktop` to HTTP, HTTPS and HTML, replacing earlier defaults for those three types. Other file associations remain untouched. Reapply restores those defaults.

```sh
bun src/cli.ts browser 'https://example.org/'
```

This sends one HTTP(S) URL to `iglo.code browser open`. Run it in an iglo.code thread terminal to target that thread. When a thread cannot take the link, iglo.code tries the host's default browser, which needs a running graphical session. The command can print the URL and exit successfully without showing a window. Verify the page through the thread preview, and use the managed Ardia CLI for interactions.

## Proposed iglo.code integrations

[Private desktops per thread](https://github.com/iglo-tech/iglo.code/pull/205) would stream directly into the existing Preview panel for viewing and control, independently of host-level TailRemote sharing. Apply installs Sway (including `swaymsg`), Xwayland, `util-linux` (including `setpriv`), `grim`, `wtype` and `xdotool` explicitly.

[Fleet diagnostics](https://github.com/iglo-tech/iglo.code/pull/204) would optionally run `bun src/cli.ts doctor --json` as the server user when someone reloads Fleet in the browser. To opt in, set `IGLO_CODE_DOCTOR_ROOT` to the absolute path of a trusted iglo.os checkout and `IGLO_CODE_DOCTOR_BUN` to the absolute path of the Bun executable in the iglo.code server environment. Apply sets neither variable. Keep both paths under trusted control. Anyone with diagnostics access could trigger the check.

## Optional Docker builds

Configure [Docker's official Ubuntu apt repository](https://docs.docker.com/engine/install/ubuntu/#install-using-the-apt-repository) and resolve conflicting packages manually. Review the impact of container port publishing and Docker group permissions before proceeding. Apply with --docker installs Docker CE, Buildx and Compose, starts the daemon and bootstraps the named multiarch builder. If the user lacks socket access, provide it separately and start a fresh login before rerunning. The builder is selected explicitly for builds.

```sh
bun src/cli.ts plan --docker
bun src/cli.ts apply --docker
docker buildx inspect --bootstrap multiarch
docker run --rm --platform linux/arm64 alpine uname -m
```

The final command pulls and runs a container. Expect aarch64. The standard doctor command only inspects local state.

## Finish access and verify

1. Set the intended timezone before scheduling tasks. Confirm clock sync, unattended security updates and sleep policy. Keep SSH and firewall changes separate. Provisioning does not change partitions, fstab, sudo privileges, user groups, SSH access or Tailscale enrollment.
2. Install and join [Tailscale](https://tailscale.com/download/linux) separately. Grant the agent account operator access only on a trusted host. Use `iglo.code up` to configure Tailscale HTTPS. Confirm HTTPS responds before pairing or linking machines. Check `iglo.code environment list` from each peer.
3. Sign in to GitHub and providers per host. For non-interactive SSH, place the following export before any early return in ~/.bashrc and in ~/.profile. Verify tool versions over SSH from another computer.

   ```sh
   export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$HOME/.bun/bin:$PATH"
   ```

4. If you need named HTTPS preview URLs, install [portless](https://portless.sh/) separately and check its proxy and local trust with `portless doctor`. The host command does not change your trust store.
5. Check `iglo.code service status`, open the first Ardia window through iglo.code and confirm CLI control. Run `bun src/cli.ts doctor` again after a planned reboot. Review warnings, including optional components.
