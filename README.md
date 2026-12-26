# <img src="docs/iglo-os.svg" width="32" height="32" align="absmiddle" alt=""> iglo.os

**iglo.os sets up a dedicated Ubuntu server for coding agents.**

It installs [iglo.code](https://github.com/iglo-tech/iglo.code), development tools, Ardia for browser automation and TailRemote for screen sharing. Your agents can build a release, test a web app behind a login and run desktop apps on a machine without a monitor.

[Installation](docs/provisioning.md) · [Browser and desktop sessions](docs/decisions.md) · [Screen sharing](docs/tailremote.md) · [Host checks](docs/doctor.md) · [Project page](https://iglo.tech/projects/iglo-os/)

## iglo.os and t3os

| Feature | iglo.os | [t3os v0.0.6](https://github.com/pingdotgg/t3os/tree/v0.0.6) |
| --- | --- | --- |
| 💻 **[Machine](docs/provisioning.md)** | **Keep your existing system** on a compatible server | USB installer erases the target disk |
| [System](docs/provisioning.md) | Ubuntu Server 26.10 or 26.04 LTS on XFS | Installs Ubuntu Server 26.04 |
| [Access](docs/provisioning.md#finish-access-and-verify) | Your SSH and firewall settings | Sets up key-only SSH and a firewall |
| 🤖 **[Agent UI](docs/provisioning.md#iglocode-integrations)** | iglo.code | T3 Code |
| [Browser](docs/provisioning.md#browser-links-and-controls) | **Ardia CLI** and Preview share one browser | Headless Chrome with Playwright for tests |
| [Sign-ins](docs/decisions.md) | One persistent profile across threads on the host | Private screen logins end with the session |
| 🖥️ **[Desktop](docs/provisioning.md#private-linux-desktops)** | A private desktop in **iglo.code Preview** | A private screen per agent over VNC |
| [Sharing](docs/tailremote.md) | TailRemote for a single app on a temporary desktop | VNC for the main screen and agent screens |
| [Health](docs/doctor.md) | Local checks and optional **Fleet** integration | Checks over SSH across multiple machines |

[Detailed comparison and sources](docs/comparison.md)

## Why iglo.os?

A coding agent can edit your checkout page over SSH. To reproduce a bug that only shows up for a returning customer, it also needs to run the app, open a browser and sign in.

With iglo.os, you can sign in to a test account in Ardia and let the agent work in that same browser. When the fix is ready, you can try it yourself in Preview. The next thread can use the same login.

Desktop apps work differently. Two agents can each run a copy of the same app, type into separate windows and take screenshots without moving each other's pointer. Each desktop has its own temporary home. Both agents still run as the same Linux user.

## What you get

- **[Development tools](docs/provisioning.md#apply).** Git, Git LFS, GitHub CLI, Node.js, pnpm, Bun, Python, uv and Rust. The same tools are available to iglo.code after you log out.
- **[ARM64 builds](docs/provisioning.md#optional-docker-builds).** Cross-compile for Linux ARM64 on an x86-64 server. Optional Docker support adds multi-platform images for both architectures.
- **[Space for parallel builds](docs/decisions.md#budget-disk-space-across-jobs).** Projects and temporary files share the available disk space. Temporary build files in the agent scratch directory age out after three days.
- **[Host diagnostics](docs/doctor.md#read-the-result).** Check disk space, failed services and missing tools. The report distinguishes memory limits on groups of processes from system-wide memory shortages.

## Status

iglo.os is experimental. It targets a dedicated machine for trusted agents. Private desktops and Fleet checks require a compatible build of iglo.code.

[Requirements and installation](docs/provisioning.md) · [Development and testing](docs/development.md)
