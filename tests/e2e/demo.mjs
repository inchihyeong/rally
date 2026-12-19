import { chromium } from "playwright";
import assert from "node:assert/strict";
import { open, call } from "../../tools/demo/db.mjs";
import fs from "node:fs";
fs.mkdirSync("screens", { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 970 },
  });
  page.on("pageerror", (e) => console.log(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  page.setDefaultTimeout(6500);
  const db = await open();
  await page.route("**/api/run", async (route) => {
    const { op, p, demoUid } = route.request().postDataJSON();
    if (op === "demoRegister") {
      const uid = (
        await db.query("insert into auth.users default values returning id")
      ).rows[0].id;
      return route.fulfill({ json: await call(db, "profile", p, uid) });
    }
    await route.fulfill({ json: await call(db, op, p, demoUid || undefined) });
  });
  const base = "http://127.0.0.1:5173";
  for (const path of ["/.keys", "/.demo-v3/PG_VERSION"]) {
    const response = await page.request.get(base + path);
    assert.equal(response.status(), 403, path);
  }
  const press = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
    )
      throw Error(name + " overflow");
    await page.screenshot({ path: "screens/" + name + ".png", fullPage: true });
  };
  await page.goto(base + "/design.html");
  await page.getByRole("heading", { name: "디자인 시스템" }).waitFor();
  await page.goto(base + "/login");
  await page.locator(".social.google").waitFor();
  await capture("login");
  await press("푸시 알림 미리보기");
  await capture("preview");
  await press("참석");
  await page.getByText("참석으로 투표했어요").waitFor();
  await press("다시 체험하기");
  await press("iPhone");
  await press("알림 열기");
  await press("늦게 참석");
  await page.getByText("늦게 참석으로 투표했어요").waitFor();
  await press("돌아가기");
  await page.getByRole("link", { name: "회원가입" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await press("카카오로 가입하기");
  await capture("signup");
  await press("뒤로");
  await press("Google로 가입하기");
  await page.getByPlaceholder("예시) 김민준").fill("랠리테스트");
  await press("체험 가입 완료");
  await page.getByText("내 모임", { exact: true }).waitFor();
  await press("내 정보");
  await press("로그아웃");
  await press("Google로 로그인");
  await page.getByText("내 모임", { exact: true }).waitFor();
  await page.goto(base + "/preview");
  await capture("preview-mobile");
  await page.goto(base + "/login");
  await page.setViewportSize({ width: 1360, height: 970 });

  await page.getByRole("button", { name: "회장 계정으로 둘러보기" }).click();
  await page.locator(".hero").waitFor();
  await page.evaluate(() => document.fonts.ready);
  console.log((await page.locator("body").innerText()).slice(0, 250));
  await page.screenshot({ path: "screens/home.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "screens/mobile.png" });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  if (/출석|회비|공지사항|미납/.test(await page.locator("body").innerText()))
    throw Error("숨긴 메뉴 노출");
  await click("일정");
  await page.getByRole("button", { name: /^미응답 / }).click();
  await page.locator(".filters button:last-child[aria-pressed=true]").waitFor();
  await click("홈");
  await click("일정 만들기");
  await page.locator("dialog input[name=alarm]").waitFor();
  await click("닫기");
  await click("상세 보기");
  await page
    .locator("dialog")
    .getByText(/미응답/)
    .first()
    .waitFor();
  await click("닫기");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const t of ["일정", "회원", "내 정보", "홈"]) {
      await click(t);
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error("Overflow " + t);
      if (t === "회원") {
        await page.getByLabel("회원 검색").fill("존재하지않음");
        await page.getByRole("status").waitFor();
      }
      if (t === "내 정보") await page.getByLabel("이름 또는 닉네임").waitFor();
    }
  }
  for (const choice of ["참석", "늦게 참석", "참석 취소", "늦게 참석"]) {
    await click(choice);
    if (choice === "참석 취소") {
      await page
        .locator(".choice[aria-pressed=true]")
        .waitFor({ state: "hidden" });
      continue;
    }
    await page
      .locator(".choice[aria-pressed=true]", { hasText: choice })
      .waitFor();
  }
  await page.reload();
  await page
    .locator(".choice[aria-pressed=true]", { hasText: "늦게 참석" })
    .waitFor();
  await click("일정 만들기");
  await page.locator("[name=title]").fill("자동화 테스트");
  await page.locator("dialog .primary").click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await click("일정");
  await page.getByText("자동화 테스트", { exact: false }).first().waitFor();
  await db.close();
  console.log("UI passed");
} finally {
  await browser.close();
}
