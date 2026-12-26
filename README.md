# iglo.os

Prepare a dedicated Ubuntu host for coding agents. [iglo.code](https://github.com/iglo-tech/iglo.code) runs the sessions, Ardia handles browser work, and TailRemote shares an application on a temporary desktop when you ask.

**First functional preview.** The CLI starts from an installed system and leaves disk partitioning to you. Unit tests cover the provisioning logic and session handling. A clean Ubuntu installation and a live two-machine sharing session still need end-to-end verification.

## Quickstart

Start with a fresh Ubuntu Server 26.10 x86-64 VM. Existing 26.04 LTS hosts remain supported. Use one XFS root with reflink and ftype enabled, including the agent account's home and `/var/tmp`. Install Git and [Bun](https://bun.sh/). Run these commands as the dedicated non-root user.

```sh
git clone https://github.com/iglo-tech/iglo.os.git
cd iglo.os
bun src/cli.ts plan
bun src/cli.ts doctor --json
```

The default command prints the intended changes. The [doctor](docs/doctor.md) reads local state and may report missing components before installation. Neither command provisions the host.

Read the [provisioning guide](docs/provisioning.md), review the plan, and take a VM snapshot. When ready, run `bun src/cli.ts apply`. This uses non-interactive sudo, installs packages, runs upstream installers and configures system and user services. An interrupted apply can leave partial changes. There is no automatic rollback.

## What changes from the original blueprint

The [Ubuntu + XFS blueprint](https://gist.github.com/Igloczek/22656407adee128dce65c60eb0820fa2/c878c64f2abb2875f3e1e832af20583838ece377) is the baseline. This preview automates a subset of it.

| Area | iglo.os today |
| --- | --- |
| Host | Disk-backed scratch with three-day cleanup, ZRAM, earlyoom, TRIM, file watcher limits and a persistent iglo.code user service. |
| Builds | mise tools, ARM64 cross-compilers and QEMU. Add `--docker` to both plan and apply for Docker CE and Buildx after preparing the official apt source and socket access. |
| Browser | Use iglo.code Preview and its managed **Ardia CLI**. All threads share one persistent, signed-in Ardia profile per host. |
| Sharing | **TailRemote** is the default transport. Fresh hosts can start a temporary Sway desktop on demand. Existing X11 follower installations can share the iglo.code display. |
| Operator setup | You configure SSH, firewall, sudo policy, timezone, updates, sleep, Tailscale, pairing, sign-ins, shell startup files and optional portless. Review the guide before connecting peers. |

## Open a browser

Apply sets Ardia as the agent account's XDG default for HTTP, HTTPS and HTML files. After setup, open a URL through iglo.code from that account.

```sh
bun src/cli.ts browser https://example.org
```

The `browser <url>` command delegates to `iglo.code browser open`. Run it in a thread terminal and verify the page in Preview. If the thread cannot open the link, iglo.code tries the host's default browser and may only print the URL on a headless host. Sign in once in Ardia, then use the Preview tools for subsequent interactions.

## Share an application

Follow the [TailRemote guide](docs/tailremote.md) to restrict access to trusted devices. Choose one mode per host. Both modes use the same viewer port.

**Existing X11 follower.** If the TailRemote X11 fork already follows the iglo.code Xvfb display, retrieve its current viewer URL with `bun src/cli.ts share --existing`. This can show signed-in browser windows and other applications on the display. The follower controls the lifetime of that share.

**Temporary desktop.** On a fresh host, installation leaves sharing off. Start a foreground program explicitly.

```sh
bun src/cli.ts share -- /usr/bin/xmessage 'Hello from iglo.os'
```

Open the Tailscale Serve URL on the other machine. The session uses a fresh temporary home and a separate display. Your existing Ardia profile and windows stay on their original desktop. Direct LAN sharing stays disabled. The viewer can control the shared application, and the application runs with the agent user's filesystem permissions.

## Development

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
```

Read the [design decisions](docs/decisions.md) for the reasoning behind these defaults and the proposed iglo.code integrations.
