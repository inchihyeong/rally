import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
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
const config = {
  root: fileURLToPath(new URL("../../frontend/", import.meta.url)),
  envFile: false,
  logLevel: "error",
  build: { outDir },
};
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
  const manifest = JSON.parse(
    await readFile(join(outDir, "manifest.webmanifest"), "utf8"),
  );
  assert.equal(manifest.start_url, "/");
  assert.deepEqual(
    manifest.icons.map((icon) => icon.src),
    ["/icons/192.png", "/icons/512.png"],
  );
  for (const asset of [
    "_headers",
    "sw.js",
    "images/volleyball.svg",
    "images/court.svg",
    ...manifest.icons.map((icon) => icon.src.slice(1)),
  ]) {
    assert.deepEqual(
      await readFile(join(outDir, asset)),
      await readFile(join(config.root, "public", asset)),
      asset,
    );
  }
  console.log("PASS PWA assets and Cloudflare headers");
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
  const venues = [],
    rules = [],
    sessions = [];
  const decisions = [];
  let applied = false;
  await page.route("https://rally.invalid/rest/v1/rpc/**", (route) => {
    const request = route.request();
    const rpc = new URL(request.url()).pathname.split("/").pop();
    calls.push(rpc);
    if (rpc === "rally_registered") return route.fulfill({ json: registered });
    if (rpc === "get_invite") return route.fulfill({ json: "test" });
    if (rpc === "request_join") {
      applied = request.postDataJSON().p_code === "test";
      return route.fulfill({ json: applied });
    }
    if (rpc === "my_memberships")
      return route.fulfill({
        json: applied
          ? [{ id: "3", name: "초대 테스트 모임", status: "pending" }]
          : [],
      });
    if (rpc === "list_members")
      return route.fulfill({
        json: [
          { id: "a", name: "신청자 가", status: "pending" },
          { id: "b", name: "신청자 나", status: "pending" },
          { id: "c", name: "활동 회원", status: "active" },
        ],
      });
    if (rpc === "review_member") {
      decisions.push(request.postDataJSON());
      return route.fulfill({ json: true });
    }
    if (rpc === "preview_invite") {
      return route.fulfill({
        json:
          request.postDataJSON().p_code === "test" ? "초대 테스트 모임" : null,
      });
    }
    if (rpc === "get_poll") {
      return route.fulfill({
        json:
          request.postDataJSON().p_event === "e"
            ? {
                title: "링크 운동",
                start_at: "2030-01-04T10:00:00Z",
                vote_deadline_at: "2030-01-04T09:00:00Z",
                capacity: 12,
                is_cancelled: false,
              }
            : null,
      });
    }
    if (rpc === "my_clubs") return route.fulfill({ json: clubs });
    const body = request.postDataJSON();
    if (rpc === "save_venue") {
      venues.push({
        id: "gym",
        name: body.p_name,
        latitude: body.p_latitude,
        longitude: body.p_longitude,
        is_active: true,
        is_primary: body.p_primary,
      });
      return route.fulfill({ json: "gym" });
    }
    if (rpc === "list_rules") return route.fulfill({ json: rules });
    if (rpc === "save_rule") {
      rules[0] = {
        id: "weekly",
        is_active: true,
        venue_id: body.p_venue,
        schedule_spec: {
          title: body.p_title,
          capacity: body.p_capacity,
          days: body.p_days,
        },
      };
      return route.fulfill({ json: "weekly" });
    }
    if (rpc === "stop_rule") {
      rules[0].is_active = false;
      return route.fulfill({ json: true });
    }
    if (rpc === "save_event") {
      Object.assign(sessions[0], {
        title: body.p_title,
        capacity: body.p_capacity,
      });
      return route.fulfill({ json: body.p_event === "once" });
    }
    if (rpc === "cancel_event") {
      sessions.pop();
      return route.fulfill({ json: body.p_event === "once" });
    }
    if (rpc === "create_event") {
      sessions.push({
        id: "once",
        title: body.p_title,
        venue_id: body.p_venue,
        start_at: body.p_start,
        vote_deadline_at: body.p_deadline,
        remind_at: body.p_remind,
      });
      return route.fulfill({ json: "once" });
    }
    if (rpc === "list_events" && body.p_club === "1")
      return route.fulfill({ json: sessions });
    if (rpc === "list_venues" && body.p_club === "1")
      return route.fulfill({ json: venues });
    if (rpc === "list_venues")
      return route.fulfill({ json: [{ id: "v", name: "서울 체육관" }] });
    if (rpc === "list_events") {
      const events =
        request.postDataJSON().p_club === "2"
          ? [
              {
                id: "e",
                title: "금요일 정기 운동",
                start_at: "2030-01-04T10:00:00Z",
                venue_id: "v",
                is_cancelled: false,
              },
            ]
          : [];
      return route.fulfill({ json: events });
    }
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
  await page.goto(origin + "?code=callback");
  await page.locator("input[autocomplete=nickname]").fill(" 테스트 ");
  await page.getByRole("button", { name: "가입 완료" }).click();
  await page.setViewportSize({ width: 390, height: 660 });
  await page.getByText("초대 테스트 모임").waitFor();
  await page.screenshot({ path: "screens/return-invite.png" });
  assert.equal(page.url(), origin);
  await page.getByRole("button", { name: "가입 신청", exact: true }).click();
  await page.getByText(/승인 대기 중/).waitFor();
  await page.getByText("내 모임 보기").click();
  const logout = page.getByRole("button", { name: "로그아웃" });
  await page.getByText("승인 대기", { exact: true }).waitFor();
  await page.getByText("아직 활동 중인 모임이 없어요").waitFor();
  await page.getByRole("button", { name: "모임 만들기" }).click();
  const submit = page.getByRole("button", { name: "만들기", exact: true });
  await page.getByLabel("모임 이름").fill("   ");
  await submit.click();
  await page.getByRole("alert").waitFor();
  await page.getByLabel("모임 이름").fill(" 저녁 배구 모임 ");
  await page.getByLabel("모임 소개").fill("화요일과 금요일에 만나요.");
  await submit.click();
  const home = page.getByRole("heading", { name: "저녁 배구 모임", level: 1 });
  await home.waitFor();
  await page.getByText("예정된 운동이 없어요").waitFor();
  assert.equal(await page.getByText("hidden-code").count(), 0);
  await page.goto(origin);
  await home.waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.rallyReturn),
    undefined,
  );
  assert.deepEqual(calls.slice(0, 8), [
    "rally_registered",
    "save_profile",
    "preview_invite",
    "request_join",
    "rally_registered",
    "my_clubs",
    "my_memberships",
    "create_club",
  ]);
  await page.getByRole("button", { name: "모임 정보" }).click();
  const detail = page.getByRole("dialog", { name: "모임 상세" });
  await detail.getByText("저녁 배구 모임").waitFor();
  await detail.getByText("화요일과 금요일에 만나요.").waitFor();
  await detail.getByText("회장").waitFor();
  await detail.getByRole("button", { name: "모임 홈으로 돌아가기" }).click();
  await detail.waitFor({ state: "hidden" });
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (url) => {
          window.copied = url;
        },
      },
    }),
  );
  await page.getByText("초대 링크 복사").click();
  await page.getByText("초대 링크를 복사했어요.").waitFor();
  assert.equal(
    await page.evaluate(() => window.copied),
    origin + "?invite=test",
  );
  await page.getByRole("button", { name: "가입 신청 확인" }).click();
  await page.getByText("신청자 가").waitFor();
  assert.equal(await page.getByText("활동 회원").count(), 0);
  await page.screenshot({ path: "screens/review.png", fullPage: true });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "거절", exact: true }).first().click();
  await page.getByText(/거절했어요/).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "승인", exact: true }).click();
  await page.getByText("대기 중인 신청이 없어요.").waitFor();
  assert.deepEqual(decisions, [
    { p_club: "1", p_user: "a", p_approve: false },
    { p_club: "1", p_user: "b", p_approve: true },
  ]);
  clubs[0].role = "manager";
  await page.reload();
  await page.getByText("가입 신청 확인").waitFor();
  assert.equal(await page.getByText("초대 링크 복사").count(), 0);
  await page.getByRole("button", { name: "장소·운동일 설정" }).click();
  const settingsDialog = page.getByRole("dialog", { name: "장소·운동일 설정" });
  const clickSetting = (name) =>
    settingsDialog.getByRole("button", { name, exact: true }).click();
  const input = (name) => settingsDialog.locator('[name="' + name + '"]');
  await clickSetting("장소 추가");
  await input("name").fill("한강 체육관");
  await input("lat").fill("37.5");
  await input("lng").fill("127");
  await clickSetting("저장하기");
  await settingsDialog.getByText("한강 체육관 · 대표").waitFor();
  assert.equal(venues[0].latitude, 37.5);
  await clickSetting("정기 운동 추가");
  await clickSetting("저장하기");
  await settingsDialog.getByText("운동 요일을 선택해 주세요.").waitFor();
  for (const day of ["화", "금", "일"])
    await settingsDialog.getByText(day, { exact: true }).click();
  await input("start7").fill("09:00");
  await clickSetting("저장하기");
  await settingsDialog.getByText(/일요일 알림/).waitFor();
  await input("before7").selectOption("1");
  await input("early5").fill("30");
  await clickSetting("저장하기");
  await settingsDialog.getByText("화 19:00 · 금 19:00 · 일 09:00").waitFor();
  assert.equal(rules[0].venue_id, "gym");
  assert.equal(rules[0].schedule_spec.days[5].early, 30);
  assert.equal(rules[0].schedule_spec.days[7].days_before, 1);
  assert.ok(
    await settingsDialog.evaluate((d) => d.scrollWidth <= d.clientWidth),
  );
  await page.screenshot({ path: "screens/workout-settings.png" });
  await clickSetting("반복 수정");
  assert.equal(await input("start7").inputValue(), "09:00");
  await settingsDialog.evaluate((d) => (d.scrollTop = 0));
  await page.screenshot({ path: "screens/workout-days.png" });
  await clickSetting("뒤로");
  page.once("dialog", (dialog) => dialog.accept());
  await clickSetting("반복 중지");
  await settingsDialog.getByText("수정 후 재개").waitFor();
  await clickSetting("하루 운동 추가");
  await input("title").fill("주말 연습");
  await input("start").fill("2099-01-01T14:00");
  await input("remind").fill("2099-01-01T09:00");
  await clickSetting("저장하기");
  await settingsDialog.getByText("운동 일정을 저장했어요.").waitFor();
  assert.equal(sessions[0].vote_deadline_at, "2099-01-01T14:00+09:00");
  await clickSetting("닫기");
  await page.getByRole("heading", { name: "주말 연습" }).waitFor();
  await page.getByRole("button", { name: "장소·운동일 설정" }).click();
  await clickSetting("일정 수정");
  assert.equal(await input("start").inputValue(), "2099-01-01T14:00");
  await input("title").fill("주말 운동");
  await clickSetting("저장하기");
  await settingsDialog.getByText("주말 운동").waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await clickSetting("일정 취소");
  await settingsDialog.getByText("일정을 취소했어요.").waitFor();
  await clickSetting("닫기");
  await page.getByText("예정된 운동이 없어요").waitFor();
  const switchClub = page.getByRole("button", { name: "모임 전환" });
  await switchClub.click();
  await page.getByRole("button", { name: "저녁 배구 모임" }).waitFor();
  clubs.push({
    id: "2",
    name: "주말 배구 모임",
    role: "member",
    description: null,
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "주말 배구 모임" }).click();
  await page.getByText("금요일 정기 운동").waitFor();
  await page.reload();
  await page.getByText("서울 체육관").waitFor();
  assert.equal(await page.getByText("가입 관리").count(), 0);
  assert.equal(
    await page.getByRole("button", { name: "장소·운동일 설정" }).count(),
    0,
  );
  clubs.pop();
  await page.reload();
  await page.getByText(/해당 모임에 접근/).waitFor();
  await page.getByRole("button", { name: "저녁 배구 모임" }).click();
  await home.waitFor();
  await logout.click();
  await page.locator(".social.google").waitFor();
  await page.goto(origin + "?event=e&extra=ignore");
  await page.locator(".social.google").waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.rallyReturn),
    "event=e",
  );
  await page.evaluate((value) => {
    localStorage.setItem("sb-rally-auth-token", JSON.stringify(value));
  }, session);
  await page.goto(origin);

  await page.getByText("링크 운동").waitFor();
  await page.getByText(/12명/).waitFor();
  await page.screenshot({ path: "screens/return-event.png" });
  await page.goto(origin + "?event=missing");
  await page.getByText(/접근 권한이 없어요/).waitFor();
  await page.goto(origin + "?invite=expired");
  await page.getByText(/유효하지 않은 초대/).waitFor();
  await page.reload();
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
