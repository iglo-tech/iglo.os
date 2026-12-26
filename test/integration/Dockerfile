ARG UBUNTU_VERSION=26.10
FROM oven/bun:1.5.0 AS download
WORKDIR /work
COPY src/tailremote.ts src/
RUN bun -e 'import { downloadPackage } from "./src/tailremote.ts"; await Bun.write("/var/tmp/tailremote.deb", await downloadPackage())'

FROM ubuntu:${UBUNTU_VERSION}
COPY --from=download /usr/local/bin/bun /usr/local/bin/bun
COPY --from=download /var/tmp/tailremote.deb /var/tmp/tailremote.deb
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    /var/tmp/tailremote.deb sway xwayland x11-utils pipewire procps ca-certificates dbus-daemon \
    && rm -rf /var/lib/apt/lists/* /var/tmp/tailremote.deb
COPY --chmod=755 --chown=0:0 test/integration/tailscale.ts /usr/bin/tailscale
USER ubuntu
WORKDIR /work
COPY src/ src/
COPY test/integration/smoke.ts smoke.ts
CMD ["bun", "smoke.ts"]
