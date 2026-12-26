#!/usr/bin/env bun
import { doctor } from "./doctor.ts";
import { type Host, hostPlan, localHost, provision } from "./host.ts";
import { share, setupTailremote, tailremotePlan } from "./tailremote.ts";

const usage = `Usage: bun src/cli.ts <command>
  plan [--docker]         Print the setup plan without changing the host (default)
  apply [--docker]        Provision this dedicated Ubuntu user and host
  browser <url>           Open an HTTP(S) URL via iglo.code
  doctor [--json]         Check host readiness
  share --existing        Show the verified URL of a running X11 follower
  share -- PROGRAM ...    Start a temporary TailRemote desktop`;

export function openBrowser(host: Pick<Host, "home" | "uid" | "run">, args: string[]) {
  if (host.uid <= 0) throw new Error("Run browser as the agent account.");
  const [url] = args;
  if (args.length !== 1 || !/^https?:\/\//i.test(url) || !URL.canParse(url))
    throw new Error("Usage: browser <http(s)://...>");
  host.run([`${host.home}/.local/bin/iglo.code`, "browser", "open", url]);
}

export async function main([command = "plan", ...args]: string[]): Promise<number> {
  if (command === "browser") {
    openBrowser(localHost(), args);
    return 0;
  }
  if (command === "doctor") return doctor(args);
  if (command === "share") {
    await share(args);
    return 0;
  }
  if (command === "--help" || command === "-h") {
    console.log(usage);
    return 0;
  }
  if (!["plan", "apply"].includes(command) || args.length > 1 || (args.length && args[0] !== "--docker")) {
    console.error(usage);
    return 2;
  }
  const docker = args.includes("--docker");
  const plan = [...hostPlan(docker), ...tailremotePlan()];
  for (const [index, step] of plan.entries()) console.log(`${index + 1}. ${step}`);
  if (command === "apply") {
    await provision(localHost(), docker);
    await setupTailremote();
    console.log("Setup completed. See docs/provisioning.md for access, pairing and verification.");
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(Bun.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  });
}
