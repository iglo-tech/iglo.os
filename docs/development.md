# Development

Run these checks from the repository root with [Bun](https://bun.sh/) installed.

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
```

The [Docker smoke test](tailremote.md#reproduce-the-offline-smoke-test)
runs Sway, XWayland and TailRemote with a simulated Tailscale connection.
