# ELDORIA Art Asset Guide

Game artwork is organized under `public/assets/eldoria/` by its runtime purpose and asset type. Keep new files in the matching category and update every runtime reference when moving or renaming an asset.

## Directory layout

- `buildings/`: individual building illustrations.
- `resources/`: resource and trade-cart icons.
- `terrain/`: terrain atlas, terrain tiles, and wasteland tile.
- `units/icons/`: compact unit artwork used as icons.
- `units/portraits/`: larger unit portraits used by the army UI.
- `settlements/`: village and settlement illustrations.
- `ui/actions/`: action icons.
- `ui/atlases/`: combined UI sprite sheets.
- `ui/branding/`: faction and game identity artwork.
- `ui/diplomacy/`: diplomacy action illustrations.
- `ui/system/`: chronicle and notification illustrations.

## Conventions

- Use lowercase kebab-case for filenames, except established domain identifiers such as `heavy_cavalry.webp`.
- Keep terrain artwork in the same painterly visual tone and tile proportions as the existing atlas.
- Prefer the shared atlas when the UI already uses atlas frames; do not duplicate individual sprites without a clear runtime need.
- When moving assets, update all code and documentation references in the same change.
