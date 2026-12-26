import { describe, expect, test } from "bun:test";
import { failedUnitCheck, oomCheck, report, scratchEnv, sharingChecks, spaceCheck } from "../src/doctor.ts";

describe("doctor", () => {
  const x11Only = { x11: true, follower: true, route: true, upstream: false, compositor: false };

  test("a working X11 follower is sufficient without a Sway desktop", () => {
    const checks = sharingChecks(x11Only);
    expect(report(checks).status).toBe("ok");
    expect(checks.find((c) => c.id === "display.compositor")?.metrics?.temporaryDesktopInstalled).toBe(0);
    expect(checks.find((c) => c.id === "display.x11")?.metrics).toEqual({
      followerActive: 1,
      routeVerified: 1,
    });
  });

  test("the X11 fork takes priority when the temporary desktop is also installed", () => {
    const checks = sharingChecks({ ...x11Only, upstream: true, compositor: true });
    expect(checks.find((c) => c.id === "display.compositor")?.metrics).toEqual({
      temporaryDesktopInstalled: 1,
      temporaryMode: 0,
    });
  });

  test("a missing X11 route or inactive installed follower warrants investigation", () => {
    const noRoute = sharingChecks({ ...x11Only, route: false });
    expect(report(noRoute).status).toBe("warn");
    expect(noRoute.find((c) => c.id === "display.x11")?.metrics).toEqual({
      followerActive: 1,
      routeVerified: 0,
    });
    expect(report(sharingChecks({ ...x11Only, route: false, follower: false })).status).toBe("warn");
  });

  test("a new host requires the upstream package and compositor when there is no X11 fork", () => {
    const fresh = { x11: false, follower: false, route: false, upstream: true, compositor: true };
    const checks = sharingChecks(fresh);
    expect(report(checks).status).toBe("ok");
    expect(checks.find((c) => c.id === "display.compositor")?.metrics?.temporaryDesktopInstalled).toBe(1);
    expect(report(sharingChecks({ ...fresh, upstream: false })).status).toBe("fail");
    expect(report(sharingChecks({ ...fresh, compositor: false })).status).toBe("fail");
  });

  test("failed transient scopes warn without exposing task details", () => {
    const rows = Array.from(
      { length: 11 },
      (_, i) => `  task-${i}.scope   loaded failed failed Secret command`,
    );
    const result = failedUnitCheck("systemd.user", rows.join("\n"));
    expect(result.status).toBe("warn");
    expect(result.metrics).toEqual({ failed: 11, failedOther: 0, failedScopes: 11, unreadable: 0 });
    expect(JSON.stringify(result)).not.toContain("Secret");
  });

  test("failed services and non-scope units still fail even alongside unreadable rows", () => {
    const result = failedUnitCheck(
      "systemd.system",
      [
        "job.scope loaded failed failed Task",
        "worker.service loaded failed failed Background job",
        "var.mount loaded failed failed Mount",
        "truncated",
      ].join("\n"),
    );
    expect(result.status).toBe("fail");
    expect(result.metrics).toEqual({ failed: 3, failedOther: 2, failedScopes: 1, unreadable: 1 });
  });

  test("only a successful empty systemctl listing is clear", () => {
    expect(failedUnitCheck("systemd.user", "").status).toBe("ok");
    expect(failedUnitCheck("systemd.user", undefined).status).toBe("warn");
    expect(failedUnitCheck("systemd.user", "worker.service loaded failed").status).toBe("warn");
    expect(failedUnitCheck("systemd.user", "something unexpected").status).toBe("warn");
  });

  test("separates kernel OOM evidence without passing process details through", () => {
    const history = oomCheck(
      [
        "Memory cgroup out of memory: Killed process 111 (secret-app)",
        "Out of memory: Killed process 222 (secret-app)",
        "Memory cgroup out of memory: Killed process 333 (secret-app)",
      ].join("\n"),
    );
    expect(history.metrics).toEqual({ systemKills: 1, cgroupKills: 2 });
    expect(history.status).toBe("warn");
    expect(JSON.stringify(history)).not.toContain("secret");
  });

  test("missing journal access does not report a clean history", () => {
    expect(oomCheck(undefined).status).toBe("warn");
    expect(oomCheck("").status).toBe("ok");
  });

  test("classifies pressure at the actual thresholds without rounding", () => {
    const measure = (available: number) => spaceCheck("storage.root", available, 1000);
    expect(measure(201).status).toBe("ok");
    expect(measure(200).status).toBe("warn");
    expect(measure(101).status).toBe("warn");
    expect(measure(100).status).toBe("fail");
    expect(measure(0).metrics?.availableBytes).toBe(0);
    expect(spaceCheck("storage.root", 0, 0).status).toBe("warn");
  });

  test("requires both unit variables and never prints environment data", () => {
    const vars = "TMPDIR=/var/tmp/agents CLAUDE_CODE_TMPDIR=/var/tmp/agents";
    const valid = scratchEnv(`API_KEY=secret ${vars}`);
    expect(JSON.stringify(valid)).not.toContain("secret");
    expect(valid.status).toBe("ok");
    expect(scratchEnv(vars + "-old").status).toBe("fail");
    expect(scratchEnv("OTHER_" + vars).status).toBe("fail");
    expect(scratchEnv(undefined).status).toBe("fail");
  });

  test("returns a versioned report with the worst status", () => {
    const ok = oomCheck("");
    const warning = oomCheck(undefined);
    const failure = scratchEnv("");
    const result = report([warning, failure, ok]);
    expect(result.schemaVersion).toBe(1);
    expect(new Date(result.checkedAt).toISOString()).toBe(result.checkedAt);
    expect(result.status).toBe("fail");
    expect(report([warning, ok]).status).toBe("warn");
    expect(report([ok]).status).toBe("ok");
  });
});
