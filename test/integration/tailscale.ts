#!/usr/local/bin/bun
export {};
const args = Bun.argv.slice(2);
const status = {
  BackendState: "Running",
  Self: { DNSName: "desktop.mock.ts.net.", TailscaleIPs: ["100.74.45.12"], Online: true },
  CurrentTailnet: { MagicDNSSuffix: "mock.ts.net" },
  TailscaleIPs: ["100.74.45.12"],
};
if (args[0] === "status") {
  console.log(JSON.stringify(status));
} else if (args[0] === "ip") {
  console.log(status.TailscaleIPs[0]);
} else if (args[0] === "serve" && args[1] === "status") {
  const ready = await Bun.file("/var/tmp/serve.json").exists();
  console.log(JSON.stringify(ready ? {
    Foreground: { mock: {
      TCP: { 7443: { HTTPS: true } },
      Web: { "desktop.mock.ts.net:7443": { Handlers: { "/": { Proxy: "http://127.0.0.1:7442" } } } },
    } },
  } : {}));
} else if (args[0] === "serve") {
  await Bun.write("/var/tmp/serve.json", JSON.stringify({ args, pid: process.pid }));
  await Bun.sleep(60000);
} else {
  process.exit(1);
}
