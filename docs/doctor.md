# Check an agent host

Run the checks **as the agent user** after provisioning or an update. Save reports outside the repository if you want to compare runs.

```sh
bun src/cli.ts doctor
bun src/cli.ts doctor --json
```

The command only observes local state. It does not need sudo, start a browser, launch a container, start a builder, change routes or open a remote desktop. Each subprocess has a 15-second timeout.

## Read the result

- **ok** means the observed condition passes or reports an informational capability. Headless systems can have no current Wayland socket or GPU.
- **warn** means a check needs attention. Examples include failed task scopes, unreadable service state, past OOM kills, limited journal access, optional tools and pending Tailscale sign-in.
- **fail** means the host misses a baseline requirement, has a failed unit other than a scope or has critically low disk space.

The worst check determines the result. Exit code 0 includes warnings. Exit code 1 means at least one failure. Invalid options return 2. Parse the JSON for warnings even on exit 0.

## JSON contract

The document has numeric `schemaVersion` (currently 1), UTC ISO 8601 `checkedAt`, `status` and an array of `checks`. Each check carries a stable `id`, a `status` of `ok`, `warn` or `fail`, a human-readable `message` and optional numeric `metrics`. Compare checks by ID and ignore additional fields. Process names, unit names from failed-unit listings, hostnames, addresses, environment values and raw journal or command output are excluded.

| Checks | What the result means |
| --- | --- |
| `host.resources` | Logical CPU count and RAM in bytes. |
| `storage.layout`, `storage.root`, `storage.home` | XFS root with ftype and reflink enabled, home and /var/tmp on the same mount. Space checks warn at 20% available and fail at 10%. Root and home can report the same capacity. Do not sum them. |
| `scratch.directory`, `scratch.service` | User-owned 0700 directory on XFS root. Loaded iglo.code unit sets both temporary paths. A running process may still have the previous environment until restarted. |
| `systemd.system`, `systemd.user` | `failed` counts all recognized failed units. `failedScopes` counts .scope units, which can remain after a command exits. `failedOther` counts every other failed unit. Any nonzero `failedOther` fails the check. Scopes alone or `unreadable` rows produce a warning. |
| `service.*` | Active state of the iglo.code user service, earlyoom and optional portless. |
| `memory.oom` | Counts kernel kill messages from up to 30 days of retained journal entries. A cgroup limit can trigger a kill while the machine has free memory. System counts include other kernel OOM kills. User-space killers such as earlyoom are outside this metric. |
| `build.multiarch` | Checks local Docker service, system Buildx plugin and enabled ARM64 binfmt with the fix-binary flag. Builder platforms and successful builds require separate functional verification. |
| `network.tailscale` | Local backend running. Peer reachability and pairing require separate verification. |
| `browser.ardia` | Browser and managed CLI binaries present. Does not verify profile access or control approval. |
| `display.tailremote` | The upstream TailRemote package and the existing X11 fork are alternatives. Numeric flags `upstream` and `x11` identify installed options. |
| `display.x11` | When the X11 fork is installed, an inactive user service or unverified Tailscale Serve route produces a warning. `followerActive` and `routeVerified` report these separately. A verified route can show a placeholder until the browser display starts. |
| `display.compositor` | `temporaryDesktopInstalled` is 1 when upstream TailRemote, Sway and Xwayland are present. `temporaryMode` is 1 when those components are installed and no X11 fork takes precedence. The check does not reserve the sharing ports. |
| `display.wayland`, `display.gpu` | Current Wayland socket and render-device access. Device access alone does not establish hardware rendering. Use an explicit [sharing session](tailremote.md) to verify streaming. |
