import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAdvisoryGitPort } from "../../src/runtime/daily-advisory-report.js";

// 一時リポジトリだけを対象にした実 git 検証。テスト対象外のリポジトリには触れない。
const roots: string[] = [];
const GIT_ENV = {
  PATH: process.env["PATH"] ?? "/usr/bin:/bin",
  HOME: "/nonexistent",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
  LC_ALL: "C",
};
const git = (cwd: string, ...args: string[]): void => {
  execFileSync("git", args, { cwd, env: GIT_ENV, stdio: "ignore" });
};
async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "justice-git-reason-"));
  roots.push(dir);
  return dir;
}
afterEach(async () => {
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
});
const signal = (): AbortSignal => AbortSignal.timeout(20_000);

async function committedRepo(): Promise<string> {
  const dir = await temp();
  git(dir, "init", "-q");
  await writeFile(join(dir, "a.txt"), "a\n");
  git(dir, "add", "a.txt");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

describe("Daily Advisory git reason codes (real git)", () => {
  it("clean HEAD -> OK", async () => {
    const dir = await committedRepo();
    const s = await createAdvisoryGitPort(dir).snapshot(signal());
    expect(s.state).toBe("OK");
  });

  it("modified and untracked files -> OK with both files", async () => {
    const dir = await committedRepo();
    await writeFile(join(dir, "a.txt"), "changed\n");
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub", "new.txt"), "n\n");
    const s = await createAdvisoryGitPort(dir).snapshot(signal());
    if (s.state !== "OK") throw new Error(`expected OK, got ${JSON.stringify(s)}`);
    expect([...s.files.keys()].sort()).toEqual(["a.txt", "sub/new.txt"]);
  });

  it("hashes an 8 MiB file and reports the next byte as TOO_LARGE", async () => {
    const dir = await committedRepo();
    const limitBytes = 8 * 1024 * 1024;
    await writeFile(join(dir, "at-limit.bin"), Buffer.alloc(limitBytes));
    await writeFile(join(dir, "over-limit.bin"), Buffer.alloc(limitBytes + 1));

    const snapshot = await createAdvisoryGitPort(dir).snapshot(signal());

    if (snapshot.state !== "OK") throw new Error(`expected OK, got ${JSON.stringify(snapshot)}`);
    expect(snapshot.files.get("at-limit.bin")).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshot.files.get("over-limit.bin")).toMatch(/^TOO_LARGE:/u);
  });

  it("not a git repository -> NOT_GIT_REPOSITORY", async () => {
    const dir = await temp();
    expect(await createAdvisoryGitPort(dir).snapshot(signal())).toEqual({
      state: "UNAVAILABLE",
      reason: "NOT_GIT_REPOSITORY",
    });
  });

  it("no commit yet -> UNBORN_HEAD", async () => {
    const dir = await temp();
    git(dir, "init", "-q");
    expect(await createAdvisoryGitPort(dir).snapshot(signal())).toEqual({
      state: "UNAVAILABLE",
      reason: "UNBORN_HEAD",
    });
  });

  it("staged changes -> STAGED_CHANGES_PRESENT", async () => {
    const dir = await committedRepo();
    await writeFile(join(dir, "b.txt"), "b\n");
    git(dir, "add", "b.txt");
    expect(await createAdvisoryGitPort(dir).snapshot(signal())).toEqual({
      state: "UNAVAILABLE",
      reason: "STAGED_CHANGES_PRESENT",
    });
  });
});
