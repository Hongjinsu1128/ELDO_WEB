$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$tsx = Join-Path $root "src/ui/hud/VillageView.tsx"
$css = Join-Path $root "src/styles.css"
if (!(Test-Path $tsx) -or !(Test-Path $css)) { throw "Run this script from the ELDO_WEB repository root." }
$t = [IO.File]::ReadAllText($tsx)
$old = '<div className="village-resource-landscape" aria-hidden="true"><span className="village-resource-ridge" /><span className="village-resource-river" /><span className="village-resource-center"><span className="village-asset-sprite asset-castle" style={{ backgroundImage: `url(${ASSET_ATLAS})` }} /></span></div>'
if (!$t.Contains($old)) { throw "VillageView.tsx has changed; refusing to patch." }
$t = $t.Replace($old,'<div className="village-resource-landscape" aria-hidden="true" />')
$pattern = '<span className=\{`village-asset-sprite asset-\$\{asset\}`\} style=\{\{ backgroundImage: `url\(\$\{ASSET_ATLAS\}\)` \}\} aria-hidden="true" />'
$t = [regex]::Replace($t,$pattern,'')
$t = $t.Replace('RESOURCE_SITES.map(({ building, asset, note })','RESOURCE_SITES.map(({ building, note })')
[IO.File]::WriteAllText($tsx,$t,[Text.UTF8Encoding]::new($false))
$c = @'
/* Illustrated village resource overview */
.village-resource-land {
  position: relative;
  isolation: isolate;
  width: 100%;
  min-height: 0;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border: 2px solid #8d764d;
  border-radius: 5px;
  background: #70884e;
}
.village-resource-landscape {
  position: absolute;
  inset: 0;
  background: url('/ELDO_WEB/assets/eldoria/village/village-resource-background.png') center / cover no-repeat;
  pointer-events: none;
}
.village-field-node {
  position: absolute;
  transform: translate(-50%, -50%);
  display: block;
  width: 22%;
  height: 22%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.village-field-node:hover,
.village-field-node.is-selected,
.village-field-node:focus-visible {
  background: transparent;
  outline: none;
}
.village-field-node:hover .village-field-label,
.village-field-node:focus-visible .village-field-label {
  color: #fff2bd;
  text-shadow: 0 1px 3px #261c0e;
}
.village-field-label {
  position: absolute;
  left: 50%;
  bottom: 0;
  transform: translateX(-50%);
  white-space: nowrap;
  padding: 3px 7px;
  border: 1px solid #8b754d;
  border-radius: 4px;
  background: #ead9aa;
  color: #3b2c19;
  font-size: 12px;
  font-weight: 700;
  text-shadow: none;
}
.village-field-node.is-selected .village-field-label {
  background: #f4e7b9;
  color: #3b2c19;
}
.village-field-level {
  position: absolute;
  right: 8%;
  bottom: 0;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 1px solid #8b754d;
  border-radius: 50%;
  background: #f4e7b9;
  color: #3b2c19;
  font-weight: 700;
}
.field-lumber_mill { left: 20%; top: 29%; }
.field-quarry { left: 82%; top: 30%; }
.field-iron_mine { left: 19%; top: 64%; }
.field-farm { left: 82%; top: 73%; }
.field-trading_post { left: 54%; top: 77%; }
@media (max-width: 600px) {
  .village-resource-land { aspect-ratio: 16 / 9; }
  .village-field-label { font-size: 9px; padding: 2px 4px; }
  .village-field-level { width: 19px; height: 19px; font-size: 10px; }
}
'@
# Use the configured Vite base rather than a hard-coded repository path.
$c = $c.Replace("url('/ELDO_WEB/assets/eldoria/village/village-resource-background.png')","url('./village-resource-background.png')")

# The TSX supplies the base-aware image URL.

[IO.File]::WriteAllText($css,[IO.File]::ReadAllText($css)+"`n"+$c,[Text.UTF8Encoding]::new($false))

Copy-Item -Force "public/assets/eldoria/village/village-resource-background.png" "src/village-resource-background.png"
Write-Host "Applied village background. Run npm run build to verify."
