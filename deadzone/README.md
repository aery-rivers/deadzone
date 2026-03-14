# DeadZone — 7D2D-style Multiplayer Survival

## Features
- **Up to 8 players** co-op survival
- **Full 3D world** with procedurally placed buildings, roads, trees
- **Day/night cycle** — zombies get aggressive at night
- **Horde Night every 7 days** — massive zombie wave
- **Base building** — place/remove walls, floors, barbed wire, campfires
- **Crafting system** — wood walls, metal walls, weapons, ammo, medkits
- **Scavenging** — loot houses, cars, crates for resources
- **Zombie AI** — walkers, runners, tanks, crawlers
- **FPS controls** with pointer lock
- **Chat system**
- **Kill feed + announcements**

## Deploy to Render (Free)

1. Push this folder to a GitHub repo
2. Go to render.com → New Web Service
3. Connect your GitHub repo
4. Settings:
   - Build: `npm install`
   - Start: `npm start`
   - Instance: Free
5. Deploy — get a live URL in ~2 min

## Run Locally

```bash
npm install
npm start
# Open http://localhost:3000
```

## Controls

| Key | Action |
|-----|--------|
| WASD | Move |
| Space | Jump |
| Shift | Sprint |
| LMB | Shoot / Attack |
| E | Loot nearby object |
| B | Toggle build mode |
| F | Place block (build mode) |
| G | Remove block (build mode) |
| 1/2/3 | Switch weapon |
| R | Reload |
| TAB | Inventory / Crafting |
| T | Chat |
| ESC | Release mouse |

## Crafting Recipes

| Item | Cost |
|------|------|
| Wood Wall | 10 wood |
| Metal Wall | 15 scrap |
| Wood Floor | 6 wood |
| Barbed Wire | 8 scrap + 2 cloth |
| Campfire | 5 wood + 2 scrap |
| Medkit | 4 cloth + 1 food |
| Ammo | 3 scrap |
| Pistol | 20 scrap + 5 wood |

## What to add next
- [ ] More weapon types (shotgun, rifle found in world)
- [ ] Vehicle driving
- [ ] Electricity / turrets
- [ ] Skill tree / leveling
- [ ] Persistent world saves
- [ ] Minimap
