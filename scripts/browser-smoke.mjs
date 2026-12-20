import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

function readGameSeconds(text) {
  const match = text.match(/(?:게임 시간\s*)?(?:⌛\s*)?(\d+)시간\s*(\d+)분\s*(\d+)초/);
  if (!match) throw new Error("Unexpected game-time label: " + text);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

async function gameSeconds() {
  return readGameSeconds(await page.locator(".hud-game-time").innerText());
}

try {
  await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "새로운 여정" }).waitFor();
  if (await page.locator(".landing-backdrop").count() !== 0) throw new Error("Legacy geometric landing backdrop must be removed");
  const landingBackground = await page.locator(".landing-screen").evaluate((element) => getComputedStyle(element).backgroundImage);
  if (landingBackground.includes("hero-realm.svg")) throw new Error("Legacy landing illustration is still referenced");
  await page.getByRole("button", { name: "새 게임 시작" }).click();
  await page.locator(".hud-game-time").waitFor();
  const villageAssets = await page.locator(".village-view .village-asset-sprite").evaluateAll((sprites) => sprites.map((sprite) => ({
    className: sprite.className,
    backgroundImage: getComputedStyle(sprite).backgroundImage,
  })));
  if (villageAssets.length < 11 || villageAssets.some((asset) => !asset.backgroundImage.includes("building-resource-atlas.webp"))) {
    throw new Error("Village sprite atlas references are missing: " + JSON.stringify(villageAssets));
  }
  const atlasUrl = villageAssets[0].backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
  if (!atlasUrl) throw new Error("Village sprite atlas URL could not be resolved");
  const atlasResponse = await page.request.get(new URL(atlasUrl, page.url()).toString());
  if (!atlasResponse.ok()) throw new Error("Village sprite atlas failed to load: HTTP " + atlasResponse.status());
  await page.getByRole("region", { name: "생산지" }).waitFor();
  await page.getByRole("region", { name: "마을 건물" }).waitFor();
  const villageBackground = await page.locator(".village-town-land").evaluate((element) => getComputedStyle(element).backgroundImage);
  if (villageBackground.includes("village-district.svg") || villageBackground.includes("url(")) {
    throw new Error("Legacy geometric village backdrop must be removed: " + villageBackground);
  }
  await page.locator(".village-site").filter({ hasText: "벌목장" }).click();
  await page.getByRole("button", { name: "건설 대기열 추가" }).click();
  await page.getByText(/벌목장 건설 대기열에 추가했습니다/).waitFor();
  await page.getByRole("button", { name: "세계 지도" }).click();
  const mapCanvas = page.locator(".map-host canvas");
  await mapCanvas.waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".map-host canvas")?.dataset.mapArtwork === "climate-terrain-paint", null, { timeout: 10000 }).catch(async () => { throw new Error("Climate terrain renderer did not initialize: " + JSON.stringify({ artwork: await mapCanvas.getAttribute("data-map-artwork"), pageErrors })); });
  const mapSize = await mapCanvas.evaluate((canvas) => ({
    width: canvas.width,
    height: canvas.height,
    worldWidth: Number(canvas.dataset.worldWidth),
    worldHeight: Number(canvas.dataset.worldHeight),
    mapArtwork: canvas.dataset.mapArtwork,
    mapProjection: canvas.dataset.mapProjection,
    mapAngleDegrees: Number(canvas.dataset.mapAngleDegrees),
    mapArtworkProjection: canvas.dataset.mapArtworkProjection,
    worldTileCount: Number(canvas.dataset.worldTileCount),
  }));
  if (mapSize.width <= 0 || mapSize.height <= 0) throw new Error("World map canvas has no renderable size");
  if (mapSize.mapArtwork !== "climate-terrain-paint") throw new Error("Climate terrain tiles were not initialized");
  if (mapSize.worldWidth !== 60 || mapSize.worldHeight !== 60 || mapSize.worldTileCount !== 3600) {
    throw new Error("New game world must be 60x60 (3,600 tiles): " + JSON.stringify(mapSize));
  }
  if (mapSize.mapArtwork !== "climate-terrain-paint") throw new Error("Climate-aware terrain renderer must be used for map tiles");
  if (mapSize.mapProjection !== "isometric" || mapSize.mapAngleDegrees !== 45) {
    throw new Error("World map must use the 45-degree isometric camera: " + JSON.stringify(mapSize));
  }
  if (mapSize.mapArtworkProjection !== "climate-tile-painter") {
    throw new Error("The isometric map must use the climate tile painter: " + JSON.stringify(mapSize));
  }

  const mapBounds = await mapCanvas.boundingBox();
  if (!mapBounds) throw new Error("World map canvas has no visible bounds");
  await page.mouse.click(mapBounds.x + mapBounds.width / 2, mapBounds.y + mapBounds.height / 2);
  const centerSelection = await page.locator(".hud-selection-footer").innerText();
  if (!/좌표 30, 30/.test(centerSelection)) {
    throw new Error("Isometric center-tile hit testing failed: " + centerSelection);
  }

  const keyboardMap = page.locator(".map-host canvas");
  await keyboardMap.focus();
  await page.keyboard.press("ArrowRight");
  const keyboardSelection = await page.locator(".hud-selection-footer").innerText();
  if (!/좌표 \d+, \d+/.test(keyboardSelection)) throw new Error("Keyboard map navigation did not select a tile");

  await page.getByRole("button", { name: "통치" }).click();
  await page.getByRole("heading", { name: "작위 및 통치 권한" }).waitFor();
  await page.getByRole("heading", { name: "왕 즉위" }).waitFor();
  await page.getByRole("heading", { name: "대영주 승급 조건" }).waitFor();
  await page.getByText(/수락 점수/).first().waitFor();
  await page.getByRole("heading", { name: "영구 외교 기록" }).waitFor();
  await page.getByRole("button", { name: "연대기" }).click();
  await page.getByRole("heading", { name: "세계 연대기" }).waitFor();
  await page.getByRole("heading", { name: "AI 세력 현황" }).waitFor();
  await page.getByTestId("world-chronicle").getByLabel("분류").selectOption("military");
  await page.getByTestId("world-chronicle").getByLabel("세력").waitFor();
  await page.getByRole("button", { name: "통치" }).click();

  const initial = await gameSeconds();
  await page.waitForTimeout(1500);
  const afterNormalSpeed = await gameSeconds();
  if (afterNormalSpeed <= initial) throw new Error("1x did not advance game time");

  await page.getByRole("button", { name: "일시정지" }).click();
  const pausedAt = await gameSeconds();
  await page.waitForTimeout(1300);
  const stillPausedAt = await gameSeconds();
  if (stillPausedAt !== pausedAt) throw new Error("Game time advanced while paused");

  await page.getByRole("button", { name: "재개" }).click();
  await page.getByRole("button", { name: "5x" }).click();
  const fiveXStart = await gameSeconds();
  await page.waitForTimeout(1300);
  const fiveXEnd = await gameSeconds();
  if (fiveXEnd - fiveXStart < 3) throw new Error("5x speed too slow: " + (fiveXEnd - fiveXStart) + "s in 1.3s");

  await page.getByRole("button", { name: "20x" }).click();
  const twentyXStart = await gameSeconds();
  await page.waitForTimeout(1200);
  const twentyXEnd = await gameSeconds();
  if (twentyXEnd - twentyXStart < 10) throw new Error("20x speed too slow: " + (twentyXEnd - twentyXStart) + "s in 1.2s");

  await page.getByRole("button", { name: "일시정지" }).click();
  await page.getByRole("button", { name: "재개" }).waitFor();
  const savedTime = await gameSeconds();
  await page.locator(".hud-utility-menu summary").click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByText("저장 완료", { exact: true }).waitFor({ timeout: 5000 });

  const [saveDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "내보내기", exact: true }).click(),
  ]);
  const exportedSavePath = await saveDownload.path();
  if (!exportedSavePath) throw new Error("Portable save export did not produce a file");

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "새로운 여정" }).waitFor();
  await page.getByRole("button", { name: "왕국 이어하기" }).click();
  await page.waitForTimeout(500);
  if (await page.locator(".hud-game-time").count() === 0) throw new Error("Continue action did not enter the HUD: " + JSON.stringify({ body: await page.locator("body").innerText(), pageErrors }));
  await page.locator(".hud-game-time").waitFor({ state: "visible", timeout: 5000 });
  const restoredTime = await gameSeconds();
  if (restoredTime < savedTime) throw new Error("Save restore lost elapsed time: saved " + savedTime + ", restored " + restoredTime);

  await page.getByRole("button", { name: "일시정지" }).click();
  await page.locator(".hud-utility-menu summary").click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "가져오기", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(exportedSavePath);
  await page.getByText("저장 파일을 불러왔습니다. 게임은 일시정지 상태입니다.", { exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "재개" }).waitFor();

  await page.getByRole("button", { name: "재개" }).waitFor();
  await page.getByRole("button", { name: "1x" }).waitFor();
  await page.getByRole("button", { name: "세계 지도" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".map-host canvas").waitFor({ state: "visible" });
  const mobileLayout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    rootWidth: document.querySelector(".hud-root")?.getBoundingClientRect().width ?? 0,
    mapWidth: document.querySelector(".map-host")?.getBoundingClientRect().width ?? 0,
    sideHeight: document.querySelector(".hud-side")?.getBoundingClientRect().height ?? 0,
  }));
  if (mobileLayout.rootWidth > mobileLayout.viewportWidth + 1 || mobileLayout.mapWidth <= 0 || mobileLayout.sideHeight <= 0) {
    throw new Error("Mobile HUD layout is not usable: " + JSON.stringify(mobileLayout));
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  const tabletWidth = await page.locator(".map-host").evaluate((element) => element.getBoundingClientRect().width);
  if (tabletWidth <= 0) throw new Error("Tablet map layout has no width");
  await page.setViewportSize({ width: 1280, height: 900 });

  if (pageErrors.length) throw new Error("Browser runtime errors: " + pageErrors.join("; "));

  console.log(JSON.stringify({
    result: "PASS",
    checks: ["new game", "60x60 world dimensions (3,600 tiles)", "original map background removed; diamond generated from tiles", "45-degree isometric map projection", "isometric tile hit testing", "Pixi world map canvas", "governance HUD and promotion requirements", "world chronicle panel and filters", "1x progression", "pause", "5x speed", "20x speed", "manual save", "portable save export", "reload restore", "portable save import", "keyboard map navigation", "mobile and tablet responsive layout"],
    savedGameSeconds: savedTime,
    restoredGameSeconds: restoredTime,
  }, null, 2));
} finally {
  await browser.close();
}
