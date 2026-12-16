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
  const session = {
    access_token: "test-access",
    refresh_token: "test-refresh",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "test-user", user_metadata: {} },
  };
  await page.evaluate((value) => {
    localStorage.setItem("sb-rally-auth-token", JSON.stringify(value));
  }, session);
  let registered = false;
  const clubs = [];
  const calls = [];
  await page.route("https://rally.invalid/rest/v1/rpc/**", (route) => {
    const request = route.request();
    const rpc = new URL(request.url()).pathname.split("/").pop();
    calls.push(rpc);
    if (rpc === "rally_registered") return route.fulfill({ json: registered });
    if (rpc === "my_clubs") return route.fulfill({ json: clubs });
    if (rpc === "get_club") {
      assert.equal(request.postDataJSON().p_club, "1");
      return route.fulfill({ json: clubs[0] });
    }
    if (rpc === "remove_device")
      return route.fulfill({
        json:
          request.postDataJSON().p_endpoint === "https://example.test/device",
      });
    if (rpc === "create_club") {
      const { p_name, p_description } = request.postDataJSON();
      clubs.push({
        id: "1",
        name: p_name,
        description: p_description,
        role: "owner",
      });
      return route.fulfill({ json: { id: "1", invite_code: "hidden-code" } });
    }
    if (rpc === "save_profile" && request.postDataJSON().p_name === "테스트") {
      registered = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin + "?invite=test");
  await page.locator("input[autocomplete=nickname]").fill(" 테스트 ");
  await page.getByRole("button", { name: "가입 완료" }).click();
  const logout = page.getByRole("button", { name: "로그아웃" });
  await page.getByText("아직 활동 중인 모임이 없어요").waitFor();
  await page.getByRole("button", { name: "모임 만들기" }).click();
  const submit = page.getByRole("button", { name: "만들기", exact: true });
  await page.getByLabel("모임 이름").fill("   ");
  await submit.click();
  await page.getByRole("alert").waitFor();
  await page.getByLabel("모임 이름").fill(" 저녁 배구 모임 ");
  await page.getByLabel("모임 소개").fill("화요일과 금요일에 만나요.");
  await submit.click();
  const club = page.getByRole("article").filter({ hasText: "저녁 배구 모임" });
  await club.getByText("회장").waitFor();
  assert.equal(await page.getByText("hidden-code").count(), 0);
  await page.reload();
  await club.getByText("화요일과 금요일에 만나요.").waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.rallyReturn),
    "?invite=test",
  );
  assert.deepEqual(calls, [
    "rally_registered",
    "save_profile",
    "my_clubs",
    "create_club",
    "rally_registered",
    "my_clubs",
  ]);
  await club.click();
  const detail = page.getByRole("dialog", { name: "모임 상세" });
  await detail.getByText("저녁 배구 모임").waitFor();
  await detail.getByText("화요일과 금요일에 만나요.").waitFor();
  await detail.getByText("회장").waitFor();
  await detail.getByRole("button", { name: "내 모임으로 돌아가기" }).click();
  await detail.waitFor({ state: "hidden" });
  await logout.click();
  await page.locator(".social.google").waitFor();
  await page.evaluate((value) => {
    localStorage.setItem("sb-rally-auth-token", JSON.stringify(value));
  }, session);
  await page.goto(origin);
  await logout.waitFor();
  await page.evaluate(() => {
    navigator.serviceWorker.getRegistration = async () => ({
      pushManager: {
        getSubscription: async () => ({
          endpoint: "https://example.test/device",
        }),
      },
    });
  });
  await logout.click();
  await page.locator(".social.google").waitFor();
  assert.equal(calls.at(-1), "remove_device");
  console.log(
    "PASS signup, club creation, reload and logout with mock Supabase",
  );
  assert.deepEqual(demoRequests, []);
} finally {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
}
