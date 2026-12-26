# Share a desktop with TailRemote

TailRemote is the default screen transport between machines. Use it when another trusted person or device needs to see and control a running Linux application. Browser automation stays with Ardia and its CLI.

## Open the existing X11 viewer

On a host already running the [TailRemote X11 fork](https://github.com/Igloczek/tailremote/tree/d306de6a7f4d93a4c73a1fc4180c20b3e1d442f2), use the existing desktop.

```sh
bun src/cli.ts share --existing
```

The command checks the two executables under `/usr/local/bin` (`tailremote` and `tailremote-x11-follow`), the active `tailremote-x11.service` user unit and the private Tailscale Serve route from HTTPS 7443 to loopback HTTP 7442. It prints the viewer URL only when those checks pass. It never starts or reconfigures the service. The viewer can show the signed-in desktop followed by that service. Keep the URL private and restrict access through your tailnet policy.

On these hosts `apply` skips the upstream Debian package and preserves the existing binaries and service. A partial installation requires manual review. A request to create a new Sway desktop fails while the X11 fork is installed.

## Start a temporary session on a fresh host

1. On the Ubuntu host, finish `bun src/cli.ts apply`. The setup installs [TailRemote 2.5.0 for amd64](https://github.com/LewisOrton/tailremote/releases/tag/v2.5.0), Sway and XWayland. It verifies the Debian package against the release SHA-256 before apt runs. Installing the package starts no share and enables no background host.
2. Connect both machines to the same tailnet. Enable MagicDNS and [HTTPS certificates](https://tailscale.com/kb/1153/enabling-https). The host account needs permission to use [Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve). Restrict access to trusted viewers in your tailnet policy before starting. The viewer can control the desktop and use TailRemote features such as file transfers. This is a trusted host with shared filesystem access.
3. Run a foreground GUI program as the ordinary agent account. For a first check, use a harmless dialog.

   ```sh
   bun src/cli.ts share -- /usr/bin/xmessage 'Hello from iglo.os'
   ```

4. Open the HTTPS address printed by Tailscale Serve on the other machine. The viewer should show only the dialog on a new desktop. Dismiss it remotely or press Ctrl+C in the terminal. Check that the route disappears with `tailscale serve status`. Existing routes such as the iglo.code web UI should remain unchanged.

## Session boundaries

[Upstream Linux support](https://github.com/LewisOrton/tailremote/blob/v2.5.0/linux/README.md) requires Wayland. iglo.os creates a headless Sway compositor with a 1440 × 900 output and its own Wayland and XWayland sockets. X11 programs can start there through XWayland. TailRemote cannot attach to an existing Xvfb screen or stream an already open Ardia tab this way.

The program receives a temporary HOME and a minimal environment. Use a foreground program and avoid paths to real browser profiles. The program and its descendants still have the user's filesystem permissions. Keep persistent work outside the temporary home. The compositor uses software rendering for hosts without a GPU. Audio, GPU acceleration and a separate PipeWire session are outside this first implementation.

One share runs per host. The launcher writes private settings with Direct Network disabled and waits for TailRemote to confirm its Tailscale viewer URL. It runs TailRemote on loopback TCP 7442 with `--no-serve` and starts foreground Tailscale Serve on HTTPS 7443. It refuses overlapping routes. The program launches only after Tailscale reports a matching foreground HTTPS proxy. Startup times out after 30 seconds. It never uses Funnel, a LAN token or an automatic fallback to the current desktop. TailRemote uses WebRTC for the stream.

On normal termination, the launcher stops its child processes and removes the temporary desktop directory. A forced kill or power loss can interrupt cleanup. Check the user processes, `tailscale serve status` and private `/var/tmp/iglo-share-*` directories before starting another share. No installation or viewer test is part of the unit suite. The two-machine check above remains necessary on a provisioned host.

## Reproduce the offline smoke test

From the repository root on an amd64 Docker host, build the test image, then run it without networking. The default is Ubuntu 26.10. For Ubuntu 26.04 LTS, add `--build-arg UBUNTU_VERSION=26.04` to the build command.

```sh
docker build --platform linux/amd64 -t iglo-os-share-test -f test/integration/Dockerfile .
docker run --rm --init --network none iglo-os-share-test
```

The build downloads the pinned Debian package through the same SHA-256 verification code as setup. The Ubuntu container runs the real `share` CLI, Sway, XWayland and TailRemote under an unprivileged user. Only the Tailscale executable is a fixture. The test checks a 1440 × 900 desktop with both `xdpyinfo` and `tailremote status`, verifies Direct Network is off, checks the exact foreground Serve arguments and confirms process and temporary directory cleanup. Software rendering can print a glamor fallback warning. The test exercises local startup and teardown without connecting a remote viewer.
