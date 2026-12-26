# iglo.os and t3os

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
| Diagnostics | Local `doctor` with text and versioned JSON output. Optional [Fleet integration](provisioning.md#iglocode-integrations). | [`t3os-doctor`](https://github.com/pingdotgg/t3os/blob/v0.0.6/bin/t3os-doctor) checks local or multiple remote hosts over SSH and can mask addresses in reports. |
