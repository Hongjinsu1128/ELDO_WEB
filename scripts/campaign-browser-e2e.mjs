import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function exportCampaign() {
  const menuOpen = await page.locator(".hud-utility-menu").evaluate((element) => element.open);
  if (!menuOpen) await page.locator(".hud-utility-menu summary").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "내보내기", exact: true }).click(),
  ]);
  const path = await download.path();
  assert.ok(path, "campaign export must produce a downloadable save");
  return JSON.parse(await readFile(path, "utf8"));
}

try {
  await page.goto("http://127.0.0.1:4173/first/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "새로운 여정" }).waitFor();
  await page.getByRole("button", { name: "새 게임 시작" }).click();
  await page.locator(".hud-game-time").waitFor();

  // Freeze the clock while selecting the target and issuing the real HUD command.
  await page.getByRole("button", { name: "일시정지" }).click();
  const initialSave = await exportCampaign();
  const initial = initialSave.state;
  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player, "new game must create a human player faction");
  const capital = initial.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(capital, "new game must create the player's capital");
  assert.equal(capital.combatState.localGarrison.spearman, 5,
    "the player must begin with five spearmen in the capital");
  const target = initial.territories
    .filter((territory) => territory.kind === "village" && territory.ownerFactionId === null)
    .sort((a, b) =>
      Math.hypot(a.position.x - capital.position.x, a.position.y - capital.position.y)
        - Math.hypot(b.position.x - capital.position.x, b.position.y - capital.position.y)
      || a.id.localeCompare(b.id))[0];
  assert.ok(target, "generated world must contain a neutral village");

  await page.getByRole("button", { name: "군사" }).click();
  const canvas = page.locator(".map-host canvas");
  await canvas.waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const element = document.querySelector(".map-host canvas");
    return element && element.dataset.worldWidth && element.dataset.mapProjection === "isometric";
  });

  // Convert the generated village's actual tile coordinate into the Pixi
  // canvas screen coordinate, then click it as a player would.
  const point = await page.evaluate(({ x, y }) => {
    const element = document.querySelector(".map-host canvas");
    if (!element) throw new Error("World map canvas is missing");
    const bounds = element.getBoundingClientRect();
    const width = Number(element.dataset.worldWidth);
    const height = Number(element.dataset.worldHeight);
    const tileSize = 24;
    const stepX = tileSize / Math.SQRT2;
    const stepY = tileSize / Math.SQRT2 * 0.58;
    const artWidth = 36;
    const artHeight = 30;
    const originX = (height - 1) * stepX + artWidth / 2;
    const originY = artHeight * 0.6;
    const worldWidth = (width + height - 2) * stepX + artWidth;
    const worldHeight = (width + height - 2) * stepY + artHeight;
    const zoom = Math.max(0.12, Math.min(1.35,
      Math.min((bounds.width - 48) / worldWidth, (bounds.height - 88) / worldHeight)));
    const pivotY = originY + ((width + height) * stepY) / 2;
    const tileCenterX = originX + (x - y) * stepX;
    const tileCenterY = originY + (x + y) * stepY;
    return {
      x: bounds.left + bounds.width / 2 + zoom * (tileCenterX - originX),
      y: bounds.top + bounds.height / 2 + zoom * (tileCenterY - pivotY),
    };
  }, target.position);
  await page.mouse.click(point.x, point.y);
  await page.getByText("목표 소유: 중립", { exact: true }).waitFor();
  assert.match(await page.locator(".hud-selection-footer").innerText(),
    new RegExp("좌표 " + target.position.x + ", " + target.position.y));

  const spearmanInput = page.getByLabel(/창병 \(출발 거점 5\)/);
  await spearmanInput.fill("5");
  await page.getByRole("button", { name: "20x", exact: true }).click();
  await page.getByRole("button", { name: "선택 정착지에서 출정" }).click();
  await page.getByText(new RegExp(target.id + " 방향으로 ASSAULT 출정했습니다\\." )).waitFor();
  await page.getByRole("button", { name: "재개" }).click();

  const battleAlert = page.locator(".hud-battle-alert");
  const battleDeadline = Date.now() + 180000;
  let battleText = "";
  while (Date.now() < battleDeadline) {
    if (await battleAlert.isVisible().catch(() => false)) {
      battleText = await battleAlert.innerText();
      if (battleText.includes(target.id)) break;
      // Other factions may resolve battles first at 20x and pause the shared
      // clock. Dismiss unrelated notifications and resume until our target
      // settlement's battle is reported.
      await page.getByRole("button", { name: "알림 닫기" }).click();
      const resume = page.getByRole("button", { name: "재개" });
      if (await resume.isVisible().catch(() => false)) await resume.click();
      battleText = "";
    }
    await page.waitForTimeout(250);
  }
  assert.ok(battleText.includes(target.id),
    "no battle report arrived for selected neutral village " + target.id + "; last alert: " + battleText);
  assert.ok(battleText.includes("점령"), "successful assault must report the village capture");

  await page.getByRole("button", { name: "연대기" }).click();
  await page.getByRole("button", { name: "20x", exact: true }).click();
  await page.getByRole("button", { name: "재개" }).click();
  const marchHeading = page.locator(".hud-panel-content h4")
    .filter({ hasText: "진행 중인 행군" });
  const marchList = marchHeading.locator("xpath=following-sibling::*[1]");
  const returnDeadline = Date.now() + 180000;
  let playerMarchActive = true;
  while (Date.now() < returnDeadline) {
    playerMarchActive = (await marchList.innerText()).includes(player.name);
    if (!playerMarchActive) break;
    // AI battles can also pause the shared 20x clock during the return leg.
    // Resume those pauses so the player's returning march can finish.
    const resume = page.getByRole("button", { name: "재개" });
    if (await resume.isVisible().catch(() => false)) await resume.click();
    await page.waitForTimeout(250);
  }
  assert.equal(playerMarchActive, false,
    "the player's returning march did not complete before the browser E2E timeout");

  const completed = await exportCampaign();
  const finalState = completed.state;
  const captured = finalState.territories.find((territory) => territory.id === target.id);
  assert.equal(captured?.ownerFactionId, player.id,
    "the browser-issued assault must change neutral-village ownership");
  assert.equal(finalState.marches.filter((march) => march.factionId === player.id).length, 0,
    "the player's assault must complete its automatic return leg");
  const returnedCapital = finalState.territories.find((territory) => territory.id === capital.id);
  const captureEvent = finalState.chronicle.find((event) =>
    event.type === "territory_captured" && event.territoryId === target.id);
  assert.ok(captureEvent, "capture must be recorded in the persisted world chronicle");
  assert.equal(returnedCapital.combatState.localGarrison.spearman,
    5 - (finalState.chronicle.find((event) =>
      event.type === "battle_resolved" && event.territoryId === target.id)?.data.attackerLosses ?? 0),
  "surviving spearmen must return to their original capital garrison");
  assert.ok((finalState.combatReplays ?? []).length > 0,
    "the browser campaign must persist a Combat V2 replay");

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByText("저장 완료", { exact: true }).waitFor({ timeout: 10000 });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "새로운 여정" }).waitFor();
  await page.getByRole("button", { name: "왕국 이어하기" }).click();
  await page.locator(".hud-game-time").waitFor();
  assert.equal(pageErrors.length, 0, "browser must not emit uncaught runtime errors: " + pageErrors.join("; "));

  console.log(JSON.stringify({
    result: "PASS",
    checks: [
      "new game through the title-screen UI",
      "player capital starts with five spearmen",
      "select a generated neutral village on the interactive map",
      "dispatch the player garrison through the military HUD",
      "Combat V2 resolves and captures the neutral village",
      "captured ownership and battle replay persist",
      "surviving troops return to the original capital",
      "manual save and browser reload/continue",
      "no uncaught browser runtime errors",
    ],
    targetTerritoryId: target.id,
    targetPosition: target.position,
    battle: battleText,
    returnedGarrison: returnedCapital.combatState.localGarrison,
  }, null, 2));
} finally {
  await browser.close();
}
