# Eldoria Web — Player Guide

## Starting and controlling a game

- New games use a 60×60 isometric world. Existing saves keep the dimensions with which they were created.
1. Start a new game from the opening screen.
2. Use the map to select a tile. Click to select, drag to move the map, and use the mouse wheel to zoom.
3. Focus the map canvas and use the arrow keys to move the selected tile. Home selects the top-left tile; End selects the bottom-right tile.
4. Use the time controls to pause or resume and choose 1x, 5x, or 20x simulation speed. A battle at 20x automatically pauses the game.

## Kingdom management
- **내정:** queue buildings and review construction progress.
- **병영:** train units, inspect the garrison, and dispatch units to a selected territory.
- **유산:** review acquired house and imperial legacies.
- **통치:** review rank requirements, vassal acceptance scores, tribute policies, discontent, and joint-attack requests.
- **연대기:** review world events, battles, AI faction status, and recent AI actions.

## Saving and backups
- **저장** writes the current game to the browser's local save storage.
- **내보내기** downloads a portable JSON save file. Keep a backup copy outside the browser.
- **가져오기** validates a JSON save before replacing the current game. Confirm the replacement prompt. Imported games open paused at 1x.
- Do not edit save JSON manually. Unsupported or corrupt files are rejected.

## Political and victory systems
- The governance panel displays the current rank, promotion requirements, direct vassals, and tribute/discontent information.
- A king can achieve hegemony when the king's coalition controls every climate zone and every hostile faction has no territory and no active march.
- Exact promotion/coronation requirements are shown in the in-game governance panel.

## Current limitations
- The separate CORE SPEC command modes raid, skirmish, assault, reinforce, and vassal_strike are not yet integrated into the current web march model. The current battle behavior remains the existing implementation; see PHASE12_BATTLE_ORDERS.md.
- Known differences between the setting documents, CORE SPEC, and web implementation are listed in PROJECT_STATUS.md. They have not been silently reconciled.

- The world map is drawn from the generated terrain tiles; the original static map image is not used as a background.
