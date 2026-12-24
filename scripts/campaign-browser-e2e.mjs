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
  const save = JSON.parse(await readFile(path, "utf8"));
  // Keep the utility popover from covering subsequent HUD controls. The menu
  // is a native <details> element, so close it through its own summary control.
  await page.locator(".hud-utility-menu summary").click();
  return save;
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
  // Read the actual persisted route duration rather than assuming every generated
  // neutral village is reachable within a fixed one-hour wall-clock window.
  const dispatchedState = (await exportCampaign()).state;
  const dispatchedMarch = dispatchedState.marches.find((march) => march.factionId === player.id
    && march.status === "outbound" && march.destination.x === target.position.x
    && march.destination.y === target.position.y);
  assert.ok(dispatchedMarch, "the player assault must persist an outbound march");
  const battleWaitMs = Math.ceil(dispatchedMarch.remainingSeconds / 20 * 1000) + 60000;
  await page.getByRole("button", { name: "재개" }).click();

  await page.getByRole("button", { name: "연대기" }).click();
  // Chronicle renders immutable settlement names/coordinates, not internal IDs.
  // Match the persisted territory snapshot label and the event type instead.
  const targetLocationLabel = `마을 (${target.position.x}, ${target.position.y})`;
  const targetBattle = page.locator('.chronicle-list li[data-event-type="battle_resolved"]')
    .filter({ hasText: targetLocationLabel });
  const targetCapture = page.locator('.chronicle-list li[data-event-type="territory_captured"]')
    .filter({ hasText: targetLocationLabel });
  const battleDeadline = Date.now() + battleWaitMs;
  let battleText = "";
  while (Date.now() < battleDeadline) {
    if (await targetBattle.count()) {
      battleText = await targetBattle.first().innerText();
      break;
    }
    // Runtime automatically pauses at 20x whenever any faction resolves a
    // battle. The HUD exposes those events in Chronicle rather than a toast.
    const resume = page.getByRole("button", { name: "재개" });
    if (await resume.isVisible().catch(() => false)) await resume.click();
    await page.waitForTimeout(250);
  }
  assert.ok(battleText.includes(targetLocationLabel),
    "no Chronicle battle event arrived for selected neutral village " + targetLocationLabel);
  assert.ok(battleText.includes("승리"), "successful assault must report an attacker victory");
  await targetCapture.waitFor({ state: "visible", timeout: 10000 });
  assert.ok((await targetCapture.first().innerText()).includes("확보"),
    "successful neutral assault must record the village as secured in the Chronicle");

  await page.getByRole("button", { name: "20x", exact: true }).click();
  await page.getByRole("button", { name: "재개" }).click();
  // Use the persisted march as the source of truth, not a rendered list that
  // may contain stale entries or another march belonging to the same faction.
  const afterBattle = await exportCampaign();
  const returningMarch = afterBattle.state.marches.find((march) =>
    march.id === dispatchedMarch.id && march.status === "returning");
  const returnWaitMs = returningMarch
    ? Math.ceil(returningMarch.remainingSeconds / 20 * 1000) + 60000
    : 0;
  const returnDeadline = Date.now() + returnWaitMs;
  let completed = afterBattle;
  while (returningMarch && Date.now() < returnDeadline) {
    const resume = page.getByRole("button", { name: "재개" });
    if (await resume.isVisible().catch(() => false)) await resume.click();
    await page.waitForTimeout(500);
    completed = await exportCampaign();
    if (!completed.state.marches.some((march) => march.id === dispatchedMarch.id)) break;
  }
  assert.ok(!completed.state.marches.some((march) => march.id === dispatchedMarch.id),
    "the player's returning march did not complete before the browser E2E timeout; "
      + JSON.stringify(completed.state.marches.find((march) => march.id === dispatchedMarch.id)));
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

  // A captured village starts with no buildings or stockpile. Build a market
  // in the capital, then use the real transport UI to deliver local resources
  // before constructing a barracks and recruiting directly into that village.
  async function dismissBattleAlert() {
    const alert = page.locator(".hud-battle-alert");
    if (await alert.isVisible().catch(() => false)) {
      await alert.getByRole("button", { name: "알림 닫기" }).click();
    }
  }

  async function advanceGame(seconds) {
    const deadline = Date.now() + seconds * 1000;
    while (Date.now() < deadline) {
      // Battle notifications intentionally remain visible until acknowledged.
      // Dismiss them before resuming or interacting with controls beneath the sticky HUD.
      await dismissBattleAlert();
      const resume = page.getByRole("button", { name: "재개" });
      if (await resume.isVisible().catch(() => false)) await resume.click();
      await page.waitForTimeout(200);
    }
    await dismissBattleAlert();
  }

  await page.getByRole("button", { name: /마을 관리/ }).click();
  await page.getByLabel("관리 정착지").selectOption(capital.id);
  await page.locator(".village-site").filter({ hasText: "교역소" }).click();
  const enqueueConstruction = page.getByRole("button", { name: "건설 대기열 추가" });
  // The HUD header is sticky in the campaign layout. Center the control in
  // the scroll viewport before clicking so the header cannot intercept it.
  await enqueueConstruction.evaluate((element) =>
    element.scrollIntoView({ block: "center", inline: "nearest" }));
  await enqueueConstruction.click();
  await page.getByText(new RegExp(capital.id + ": 교역소 건설을 예약했습니다")).waitFor();
  await advanceGame(5);
  let logisticsState = (await exportCampaign()).state;
  const logisticsCapital = logisticsState.territories.find((territory) => territory.id === capital.id);
  assert.equal(logisticsCapital?.combatState.localBuildings.trading_post, 1,
    "the capital market must finish construction before it can dispatch resources");

  const transportDistance = Math.abs(capital.position.x - target.position.x)
    + Math.abs(capital.position.y - target.position.y);
  const transportTravelSeconds = Math.max(60, transportDistance * 60);
  const deliveries = [
    ["wood", 120],
    ["stone", 70],
    ["iron", 2],
    ["food", 2],
  ];
  await page.getByLabel("출발 정착지").selectOption(capital.id);
  await page.getByLabel("도착 정착지").selectOption(target.id);
  for (const [resource, amount] of deliveries) {
    await page.getByLabel("수송 자원").selectOption(resource);
    await page.getByLabel(/수송 수량/).fill(String(amount));
    await page.getByRole("button", { name: "자원 수송 출발" }).click();
    await page.getByText(new RegExp("수송을 시작했습니다")).waitFor();
    await advanceGame(Math.ceil(transportTravelSeconds / 20) + 2);
    logisticsState = (await exportCampaign()).state;
    const destination = logisticsState.territories.find((territory) => territory.id === target.id);
    assert.ok(destination?.economyState.resources[resource] >= amount,
      target.id + " must receive transported " + resource + " before local construction/training");
    assert.equal((logisticsState.resourceTransports ?? []).filter((transport) => transport.factionId === player.id).length, 0,
      "each player delivery must complete before the next player convoy is dispatched");
  }

  await dismissBattleAlert();
  await page.getByLabel("관리 정착지").selectOption(target.id);
  await page.locator(".village-building-barracks").click();
  await dismissBattleAlert();
  await page.getByRole("button", { name: "건설 대기열 추가" }).click();
  await page.getByText(new RegExp(target.id + ": 병영 건설을 예약했습니다")).waitFor();
  await advanceGame(5);
  logisticsState = (await exportCampaign()).state;
  const villageBeforeTraining = logisticsState.territories.find((territory) => territory.id === target.id);
  assert.equal(villageBeforeTraining?.combatState.localBuildings.barracks, 1,
    "the captured village must have its own completed barracks");
  assert.equal(villageBeforeTraining?.combatState.localGarrison.spearman ?? 0, 0,
    "captured-village recruitment must not be confused with the returning capital garrison");

  await page.getByRole("button", { name: "군사" }).click();
  await page.getByLabel("훈련 정착지").selectOption(target.id);
  await page.getByLabel("훈련 수량").fill("1");
  await page.getByRole("button", { name: "훈련 시작" }).click();
  await page.getByText(new RegExp(target.id + ": 창병 1명 훈련을 시작했습니다")).waitFor();
  await advanceGame(3);
  const recruitedState = (await exportCampaign()).state;
  const recruitedVillage = recruitedState.territories.find((territory) => territory.id === target.id);
  assert.equal(recruitedVillage?.combatState.localGarrison.spearman, 1,
    "a spearman recruited in the captured village must enter that village's local garrison");
  assert.equal(recruitedVillage?.economyState.unitQueue.length, 0,
    "completed local recruitment must leave no stale training queue");
  const recruitmentCapital = recruitedState.territories.find((territory) => territory.id === capital.id);
  assert.equal(recruitmentCapital?.combatState.localGarrison.spearman, returnedCapital.combatState.localGarrison.spearman,
    "local village recruitment must not modify the capital garrison");

  await page.locator(".hud-utility-menu summary").click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByText("저장 완료", { exact: true }).waitFor({ timeout: 10000 });
  await page.locator(".hud-utility-menu summary").click();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "새로운 여정" }).waitFor();
  await page.getByRole("button", { name: "왕국 이어하기" }).click();
  await page.locator(".hud-game-time").waitFor();
  const restoredCampaign = (await exportCampaign()).state;
  const restoredVillage = restoredCampaign.territories.find((territory) => territory.id === target.id);
  const restoredCapital = restoredCampaign.territories.find((territory) => territory.id === capital.id);
  assert.equal(restoredVillage?.combatState.localGarrison.spearman, 1,
    "browser save/load must preserve the newly recruited captured-village garrison");
  assert.equal(restoredVillage?.combatState.localBuildings.barracks, 1,
    "browser save/load must preserve the captured village's barracks");
  assert.equal(restoredVillage?.economyState.unitQueue.length, 0,
    "browser save/load must preserve the completed, empty local training queue");
  assert.equal(restoredCapital?.combatState.localGarrison.spearman,
    returnedCapital.combatState.localGarrison.spearman,
    "save/load must keep the capital garrison separate from the captured village");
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
      "capital market construction and four resource deliveries through the transport UI",
      "captured village builds its own barracks",
      "captured village recruits one spearman into its local garrison",
      "capital and captured-village garrisons remain separate",
      "local recruitment and buildings survive manual save and browser reload/continue",
      "no uncaught browser runtime errors",
    ],
    targetTerritoryId: target.id,
    targetPosition: target.position,
    battle: battleText,
    returnedGarrison: returnedCapital.combatState.localGarrison,
    capturedVillageGarrison: restoredVillage.combatState.localGarrison,
    capturedVillageBuildings: restoredVillage.combatState.localBuildings,
  }, null, 2));
} finally {
  await browser.close();
}
