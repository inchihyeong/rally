import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { build, preview } from "vite";

const settings = {
  VITE_SUPABASE_URL: "https://rally.invalid",
  VITE_SUPABASE_ANON_KEY: "test-anon",
  VITE_VAPID_PUBLIC: "test-public",
};
Object.assign(process.env, settings);
const outDir = await mkdtemp(join(tmpdir(), "rally-production-"));
const config = { envFile: false, logLevel: "error", build: { outDir } };
let server;
let browser;
try {
  for (const [name, value] of Object.entries(settings)) {
    delete process.env[name];
    await assert.rejects(
      build(config),
      new RegExp("필수 환경 변수 누락: " + name),
    );
    process.env[name] = "   ";
    await assert.rejects(
      build(config),
      new RegExp("필수 환경 변수 누락: " + name),
    );
    process.env[name] = value;
    console.log("PASS missing and blank", name);
  }

  await build(config);
  server = await preview({
    ...config,
    preview: { host: "127.0.0.1", port: 0 },
  });
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    sessionStorage.rallyDemo = "owner";
    localStorage["demo-google"] = "owner";
    localStorage["demo-kakao"] = "owner";
  });
  const demoRequests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      demoRequests.push(request.url());
  });
  await page.route("https://rally.invalid/**", (route) =>
    route.fulfill({ status: 204 }),
  );
  for (const path of ["", "login", "signup", "?invite=test"]) {
    await page.goto(origin + path);
    await page.locator(".social.google").waitFor();
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /체험 계정|체험 모드|회장 계정/,
    );
    for (const provider of ["google", "kakao"]) {
      const oauth = page.waitForRequest((request) => {
        const url = new URL(request.url());
        return (
          url.origin === settings.VITE_SUPABASE_URL &&
          url.pathname === "/auth/v1/authorize" &&
          url.searchParams.get("provider") === provider
        );
      });
      await page.locator(".social." + provider).click();
      await oauth;
    }
    console.log("PASS OAuth only", origin + path);
  }
  assert.deepEqual(demoRequests, []);
} finally {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
}
