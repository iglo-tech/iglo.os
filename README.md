# <img src="docs/iglo-os.svg" width="32" height="32" align="absmiddle" alt=""> iglo.os

**Give your coding agents a machine of their own.**

iglo.os turns a dedicated Ubuntu server into a workspace for
[iglo.code](https://github.com/iglo-tech/iglo.code), complete with build
tools, a browser, and a Linux desktop.

Start a build from your laptop, close the lid, and check the result from your
phone. Your agents keep working on the server.

[Project page](https://iglo.tech/projects/iglo-os/) · [Setup guide](docs/provisioning.md) · [Compare with t3os](#igloos-and-t3os)

## What you get

- **Room to work in parallel.** One agent can run your test suite while
  another builds a release. Both use the server's CPU and memory.
- **A browser that remembers your sign-ins.** Sign in to your staging site
  once in Ardia. Your agents on that machine share the same profile. Ask one
  to fix a broken checkout, then try the fix yourself in iglo.code Preview.
- **Desktop apps you can see and control.** With Linux desktop support in
  iglo.code, each thread can have its own screen. Watch the agent use the app
  or take over for a moment. TailRemote lets you share an app with another
  trusted device.
- **The same setup on your next machine.** Preview what iglo.os will change,
  give a second server the same tools, and check that it's ready for work.

## iglo.os and t3os

**iglo.os** builds on a compatible Ubuntu server you already manage. You keep
your disk layout and remote access settings and run your agents in iglo.code.

**[t3os](https://github.com/pingdotgg/t3os)** is a good fit for a spare PC
you can erase. Its installer sets up Ubuntu, T3 Code, and remote access together.

[Compare the two in detail](docs/comparison.md)

## Documentation

iglo.os is experimental. The [setup guide](docs/provisioning.md) covers
requirements, installation, and your first connection.

[Host checks](docs/doctor.md) · [Screen sharing](docs/tailremote.md) · [What persists between sessions](docs/decisions.md) · [Development](docs/development.md)
