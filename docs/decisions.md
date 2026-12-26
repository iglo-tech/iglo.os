# Host and session responsibilities

The [original host blueprint](https://gist.github.com/Igloczek/22656407adee128dce65c60eb0820fa2/c878c64f2abb2875f3e1e832af20583838ece377) supplies the Ubuntu, XFS and build setup. [t3os 0.0.4](https://github.com/pingdotgg/t3os/releases/tag/v0.0.4) inspired the on-demand desktop and host checks. The Bun implementation was written independently.

The public discussion below informed the design. The posts describe individual use cases and concerns. They do not establish benchmark results or guarantee a particular configuration works.

## Start with an installed Ubuntu host

[Adopting the useful parts on an existing Ubuntu installation](https://x.com/aryan_poonacha/status/2136594473945886787) should be possible without erasing a disk. The CLI separates a printable plan, read-only diagnostics and explicit provisioning. Apply targets a dedicated host that already meets the [filesystem and account requirements](provisioning.md). It can stop on conflicting files and will not repartition a machine to make it fit.

## Give the browser and the desktop different lifetimes

[On-demand desktops have value independently of the OS](https://x.com/ajanraj25/status/2136595301771206712). The [upstream TailRemote Linux host](https://github.com/LewisOrton/tailremote/blob/v2.5.0/linux/README.md) needs Wayland. A temporary share starts its own headless Sway session and exposes the selected program through TailRemote.

Hosts already using the TailRemote X11 fork can keep following iglo.code's Xvfb display. This mode shows the existing desktop, including any visible account data. `share --existing` checks the running follower and its route. Both modes use the same ports, so only one share can be active per host.

[Separate windows can still share logins](https://x.com/nullprintai/status/2136673203443630492). All threads on a host use one persistent, signed-in Ardia profile through iglo.code Preview and the Ardia CLI. A temporary desktop gets a separate home and display, but programs still run as the same Linux user. Use separate trust domains for work that requires a real security boundary.

## Make sharing deliberate

[Check the actual tailnet grants](https://x.com/NichoCharland/status/2136540899148713985) before starting a session. The operator controls which peers may reach the viewer. The temporary desktop launcher leaves Direct Network off and uses a foreground Tailscale Serve route for an explicit share. The [sharing guide](tailremote.md) explains how to check for leftovers after an interruption.

## Show evidence after a failure

[A report of stale health status after a crash](https://x.com/woutstns/status/2136678557329834368) illustrates why a green service status alone is insufficient. The [doctor](doctor.md) reports current failed units alongside available kernel OOM history and distinguishes cgroup limits from other kernel OOM events. A fresh report has an observation timestamp. Fleet software can use it to identify stale data.

## Compare against the right baseline

[An Ubuntu comparison](https://x.com/kv_iyer/status/2136536602851655928) would answer whether these changes improve an existing Linux setup. For a useful experiment, run the same tasks on the same hardware before and after provisioning, with matching browser versions, toolchains and concurrency. Measure task completion time, tool failures and peak memory. No performance gain has been established for this preview.

## Proposed work in iglo.code

iglo.os prepares one machine. The following issues cover behavior that needs thread identity, live sessions or a view across multiple machines. They are proposals, outside the current host CLI.

- [Private desktop per thread](https://github.com/iglo-tech/iglo.code/issues/201) would automatically stream the thread's desktop into the existing Preview panel. Users could click and type there just as they do in a browser preview, with no extra sharing controls.
- [Fleet diagnostics](https://github.com/iglo-tech/iglo.code/issues/202) would run in the background. The existing Refresh action would also run a deeper check. Fleet would show only issues that need attention.
