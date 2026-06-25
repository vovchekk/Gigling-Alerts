# Gigling Alert Bot

Telegram bot for:

- Gigling Racing lobby alerts when a `Win Cambria Dungeon Keys` event appears.
- OpenSea Gigaverse Giglings listing alerts with filters for races, rarity, price, and faction.

## Setup

1. Copy `.env.example` to `.env`.
2. Add `TELEGRAM_BOT_TOKEN`.
3. Add `OPENSEA_API_KEY` if you want OpenSea listing alerts.
4. Run:

```bash
npm install
npm start
```

If Playwright asks for a browser install:

```bash
npx playwright install chromium
```

## Telegram UI

- `/start` or `/menu` opens the main button menu.
- `Cambria racing alerts` has one enable/disable button.
- `OpenSea listing alerts` has enable/disable plus filter buttons:
  - `Races Run`
  - `Rarity`: choose `Pet rarity` or `Egg Type`
  - `Price`
  - `Faction`

When `Egg Type` mode is selected, `Races Run` and `Faction` filters are ignored.

Text commands still work as a backup:

- `/filters`
- `/os_debug`
- `/os_status`
- `/os_check`
- `/os_catchup`
- `/os_block 0x1234...`
- `/os_unblock 0x1234...`
- `/os_blocklist`
- `/set_races 30`
- `/set_rarity Rare`
- `/set_price 5 8`
- `/set_faction any`
- `/set_faction none`
- `/set_faction with_faction`
