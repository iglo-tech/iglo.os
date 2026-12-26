# What persists on an agent host

The desktop you choose determines which windows a viewer sees, who can send
input and which files survive when the session ends.

| Task | Where it runs | When it ends |
| --- | --- | --- |
| Browse a signed-in site | Ardia on the agent host, controlled through iglo.code Preview | Closing a tab leaves the shared browser profile in place. Signing out affects other windows using that profile. |
| Test a native app in a thread | A private Sway display in iglo.code builds with [Linux desktop support](https://github.com/iglo-tech/iglo.code/blob/main/docs/user/linux-desktops.md) | Closing the Linux tab or ending the run closes the apps and discards the temporary home. |
| Share one foreground app across machines | A temporary Sway desktop launched by [`share -- PROGRAM`](tailremote.md#start-a-temporary-session-on-a-fresh-host) | Exiting the program or pressing Ctrl+C stops the viewer and removes the temporary home on normal shutdown. |
| View the existing X11 display | A separately installed [TailRemote X11 follower](tailremote.md#open-the-existing-x11-viewer) | `share --existing` only prints a verified URL. The follower controls the session lifetime. |

## Keep work outside temporary homes

Save screenshots, test output and build artifacts you want to keep to an
absolute path in the project. Give parallel jobs distinct output paths.
Each private desktop has a separate pointer and keyboard, but commands still
run as the same Linux user with access to that user's files. Use separate
machines or VMs for work that needs a security boundary.

## Budget disk space across jobs

The agent account's home, builds and `/var/tmp/agents` share one XFS filesystem.
Compatible tools can create copy-on-write clones on this mount. As files diverge,
new data consumes space from the same pool. A large build can leave too little
room for iglo.code to write its own data.

Use the scratch directory for disposable files. Its three-day age policy
does not limit how much a job can write. In a [doctor report](doctor.md),
`storage.root` and `storage.home` can describe the same free space. Count it once.

## Check the time of a failure

A running service and a past failure can both appear in a report. A process
can hit its cgroup memory limit even when the host still has free RAM. Compare
the job's exit time with the kernel journal before increasing limits or
restarting services. The `memory.oom` check reports totals from available logs
over the last 30 days. It cannot identify the responsible job by itself.
