const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const http = require('http');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
app.use(express.static(path.join(__dirname, '../public')));

// ── CONSTANTS ──────────────────────────────────────────────────────
const TICK_MS       = 50;   // 20 ticks/sec
const WORLD_SIZE    = 512;
const CHUNK_SIZE    = 16;
const DAY_DURATION  = 1800; // ticks per full day (90s real time)
const NIGHT_START   = 0.65; // 65% through day = nightfall
const HORDE_DAY     = 7;
const MAX_ZOMBIES   = 80;
const GRAVITY       = -0.018;

// Loot tables
const LOOT_TABLES = {
  house:  [['wood',10],['scrap',5],['food',4],['ammo_pistol',8],['cloth',5],['medkit',1],['weapon_pistol',0.25],['weapon_knife',0.3],['grenades',0.15]],
  car:    [['scrap',15],['fuel',6],['ammo_pistol',10],['ammo_rifle',6],['weapon_smg',0.12],['weapon_rifle',0.1]],
  store:  [['food',12],['medkit',4],['wood',6],['cloth',10],['ammo_pistol',5],['weapon_crossbow',0.1]],
  crate:  [['ammo_rifle',15],['ammo_shell',10],['ammo_rocket',2],['ammo_arrow',12],['scrap',12],['medkit',2],['weapon_shotgun',0.15],['weapon_ak47',0.08],['weapon_sniper',0.05],['weapon_flamethrower',0.04]],
};

const RECIPES = {
  wood_wall:    { wood:10 }, metal_wall:   { scrap:15 },
  wood_floor:   { wood:6  }, barbed_wire:  { scrap:8, cloth:2 },
  campfire:     { wood:5, scrap:2 }, medkit: { cloth:4, food:1 },
  ammo_pistol:  { scrap:2 }, ammo_shell:   { scrap:4 },
  ammo_rifle:   { scrap:3 }, ammo_rocket:  { scrap:20, fuel:2 },
  ammo_arrow:   { wood:3, scrap:1 }, grenades: { scrap:15, fuel:1 },
  weapon_knife:        { scrap:8,  wood:2  },
  weapon_pistol:       { scrap:20, wood:5  },
  weapon_smg:          { scrap:35, wood:5  },
  weapon_shotgun:      { scrap:30, wood:8  },
  weapon_rifle:        { scrap:45, wood:10 },
  weapon_sniper:       { scrap:60, wood:12 },
  weapon_ak47:         { scrap:55, wood:8  },
  weapon_crossbow:     { wood:20,  cloth:5 },
  weapon_flamethrower: { scrap:50, fuel:10 },
};

const BLOCK_TYPES = {
  wood_wall:  { hp:100, color:0x8B6914 },
  metal_wall: { hp:300, color:0x607080 },
  wood_floor: { hp:80,  color:0xA0783C },
  barbed_wire:{ hp:40,  color:0x888888 },
  campfire:   { hp:60,  color:0xCC4400 },
};

// ── WORLD GENERATION ───────────────────────────────────────────────
function seededRand(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
}

function generateWorld() {
  const rng = seededRand(12345);
  const buildings = [];
  const lootSpawns = [];
  const roads = [];

  // Main road grid
  for (let i = 1; i < 4; i++) {
    roads.push({ x: i * 128 - WORLD_SIZE/2, z1: -WORLD_SIZE/2, z2: WORLD_SIZE/2, w: 8, axis: 'x' });
    roads.push({ z: i * 128 - WORLD_SIZE/2, x1: -WORLD_SIZE/2, x2: WORLD_SIZE/2, w: 8, axis: 'z' });
  }

  // Buildings scattered across world
  const buildingTypes = [
    { w:14, d:12, h:6,  type:'house',  floors:1 },
    { w:20, d:16, h:10, type:'store',  floors:2 },
    { w:8,  d:8,  h:4,  type:'house',  floors:1 },
    { w:30, d:20, h:16, type:'tower',  floors:3 },
    { w:16, d:14, h:8,  type:'store',  floors:2 },
  ];

  for (let i = 0; i < 60; i++) {
    const bt = buildingTypes[Math.floor(rng() * buildingTypes.length)];
    const x = (rng() - 0.5) * (WORLD_SIZE - 40);
    const z = (rng() - 0.5) * (WORLD_SIZE - 40);
    const rot = Math.floor(rng() * 4) * Math.PI / 2;
    buildings.push({ id: uuidv4(), x, z, rot, ...bt });
    // Place loot inside
    for (let f = 0; f < bt.floors; f++) {
      for (let l = 0; l < 2 + Math.floor(rng() * 3); l++) {
        lootSpawns.push({
          id: uuidv4(),
          x: x + (rng() - 0.5) * bt.w * 0.7,
          y: f * (bt.h / bt.floors) + 0.5,
          z: z + (rng() - 0.5) * bt.d * 0.7,
          type: bt.type,
          looted: false,
        });
      }
    }
  }

  // Scattered cars
  for (let i = 0; i < 30; i++) {
    lootSpawns.push({
      id: uuidv4(),
      x: (rng() - 0.5) * WORLD_SIZE,
      y: 0.5,
      z: (rng() - 0.5) * WORLD_SIZE,
      type: 'car', looted: false,
    });
  }

  // Crates
  for (let i = 0; i < 20; i++) {
    lootSpawns.push({
      id: uuidv4(),
      x: (rng() - 0.5) * WORLD_SIZE,
      y: 0.5,
      z: (rng() - 0.5) * WORLD_SIZE,
      type: 'crate', looted: false,
    });
  }

  return { buildings, lootSpawns, roads };
}

// ── ZOMBIE AI ──────────────────────────────────────────────────────
function makeZombie(x, z, type = 0) {
  const types = [
    { hp:80,  spd:0.06, dmg:15, name:'walker',  reward:10 },
    { hp:150, spd:0.10, dmg:25, name:'runner',  reward:25 },
    { hp:400, spd:0.04, dmg:50, name:'tank',    reward:100 },
    { hp:60,  spd:0.14, dmg:12, name:'crawler', reward:15 },
  ];
  const cfg = types[Math.min(type, 3)];
  return {
    id: uuidv4(), x, y: 0, z,
    hp: cfg.hp, maxHp: cfg.hp,
    spd: cfg.spd, dmg: cfg.dmg,
    name: cfg.name, type, reward: cfg.reward,
    target: null, atkCd: 0,
    dead: false, state: 'wander',
    wanderX: x, wanderZ: z,
    wanderTimer: 0,
  };
}

// ── GAME STATE ─────────────────────────────────────────────────────
const world = generateWorld();
const zombies = [];
const placedBlocks = new Map(); // "x,y,z" -> block data
let dayTick = 0;
let dayCount = 1;
let isNight = false;
let isHordeNight = false;
let tick = 0;
const players = new Map(); // ws.id -> player

// Spawn initial zombies
function spawnZombies(count, horde = false) {
  const rng = seededRand(Date.now());
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const r = horde ? 30 + rng() * 20 : 20 + rng() * (WORLD_SIZE / 2);
    const type = horde
      ? (rng() < 0.1 ? 2 : rng() < 0.3 ? 1 : 0)
      : Math.floor(rng() * 2);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    if (zombies.filter(z => !z.dead).length < MAX_ZOMBIES) {
      zombies.push(makeZombie(x, z, type));
    }
  }
}
spawnZombies(20);

// ── HELPERS ────────────────────────────────────────────────────────
function dist2(ax, az, bx, bz) {
  return Math.sqrt((ax - bx) ** 2 + (az - bz) ** 2);
}
function rollLoot(tableKey) {
  const table = LOOT_TABLES[tableKey] || LOOT_TABLES.crate;
  const result = {};
  for (const [item, chance] of table) {
    const qty = typeof chance === 'number' && chance < 1
      ? (Math.random() < chance ? 1 : 0)
      : Math.floor(Math.random() * chance + 1);
    if (qty > 0) result[item] = qty;
  }
  return result;
}
function broadcast(msg, excludeId = null) {
  const data = JSON.stringify(msg);
  for (const [id, p] of players) {
    if (id !== excludeId && p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}
function broadcastAll(msg) {
  const data = JSON.stringify(msg);
  for (const [, p] of players) {
    if (p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}
function send(ws, msg) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); }

// ── MAIN TICK ──────────────────────────────────────────────────────
function gameTick() {
  tick++;
  dayTick++;

  // Day/night cycle
  const dayProgress = (dayTick % DAY_DURATION) / DAY_DURATION;
  const wasNight = isNight;
  isNight = dayProgress >= NIGHT_START || dayProgress < 0.05;

  if (dayTick % DAY_DURATION === 0) {
    dayCount++;
    isHordeNight = dayCount % HORDE_DAY === 0;
    broadcastAll({ type: 'newDay', day: dayCount, horde: isHordeNight });
    if (isHordeNight) {
      broadcastAll({ type: 'announce', msg: `HORDE NIGHT — Day ${dayCount}! Fortify your base!` });
    }
  }

  if (isNight && !wasNight) {
    broadcastAll({ type: 'announce', msg: 'Night falls... the dead awaken.' });
    spawnZombies(isHordeNight ? 40 : 15, isHordeNight);
  }
  if (!isNight && wasNight) {
    broadcastAll({ type: 'announce', msg: 'Dawn breaks. Survivors persevere.' });
    // Respawn some loot
    for (const ls of world.lootSpawns) {
      if (ls.looted && Math.random() < 0.3) ls.looted = false;
    }
  }

  // Zombie AI
  const alivePlayers = [...players.values()].filter(p => !p.dead);
  const aliveZombies = zombies.filter(z => !z.dead);

  for (const z of aliveZombies) {
    z.atkCd = Math.max(0, z.atkCd - 1);
    z.wanderTimer = Math.max(0, z.wanderTimer - 1);

    // Find nearest player
    let nearest = null, nearestDist = Infinity;
    for (const p of alivePlayers) {
      const d = dist2(z.x, z.z, p.x, p.z);
      if (d < nearestDist) { nearestDist = d; nearest = p; }
    }

    const aggroRange = isNight ? 40 : 20;

    if (nearest && nearestDist < aggroRange) {
      z.state = 'chase';
      const dx = nearest.x - z.x, dz = nearest.z - z.z;
      const len = Math.sqrt(dx*dx + dz*dz) || 1;
      z.x += (dx / len) * z.spd;
      z.z += (dz / len) * z.spd;

      // Attack
      if (nearestDist < 1.8 && z.atkCd <= 0) {
        z.atkCd = 40;
        nearest.hp = Math.max(0, nearest.hp - z.dmg);
        send(nearest.ws, { type: 'damage', amount: z.dmg, from: 'zombie' });
        if (nearest.hp <= 0 && !nearest.dead) {
          nearest.dead = true;
          nearest.deathTimer = 200;
          broadcastAll({ type: 'playerDied', id: nearest.id, name: nearest.name });
        }
      }
    } else {
      // Wander
      z.state = 'wander';
      if (z.wanderTimer <= 0) {
        const a = Math.random() * Math.PI * 2;
        z.wanderX = z.x + Math.cos(a) * (5 + Math.random() * 10);
        z.wanderZ = z.z + Math.sin(a) * (5 + Math.random() * 10);
        z.wanderX = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, z.wanderX));
        z.wanderZ = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, z.wanderZ));
        z.wanderTimer = 60 + Math.floor(Math.random() * 80);
      }
      const dx = z.wanderX - z.x, dz = z.wanderZ - z.z;
      const len = Math.sqrt(dx*dx + dz*dz) || 1;
      if (len > 0.5) { z.x += (dx/len) * z.spd * 0.4; z.z += (dz/len) * z.spd * 0.4; }
    }

    // Clamp to world
    z.x = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, z.x));
    z.z = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, z.z));
  }

  // Respawn dead players
  for (const [, p] of players) {
    if (p.dead) {
      p.deathTimer--;
      if (p.deathTimer <= 0) {
        p.dead = false;
        p.hp = 80;
        p.x = (Math.random() - 0.5) * 20;
        p.z = (Math.random() - 0.5) * 20;
        send(p.ws, { type: 'respawn', x: p.x, y: 0, z: p.z });
      }
    }
  }

  // Broadcast state every 2 ticks
  if (tick % 2 === 0) {
    const visibleZombies = aliveZombies.map(z => ({
      id: z.id, x: z.x, y: z.y, z: z.z,
      hp: z.hp, maxHp: z.maxHp, type: z.type, state: z.state,
    }));
    const playerStates = [...players.values()].map(p => ({
      id: p.id, name: p.name, x: p.x, y: p.y, z: p.z,
      rotY: p.rotY, hp: p.hp, maxHp: p.maxHp, dead: p.dead,
    }));
    broadcastAll({
      type: 'state',
      tick,
      zombies: visibleZombies,
      players: playerStates,
      dayProgress,
      dayCount,
      isNight,
      isHordeNight,
    });
  }
}

// ── WS HANDLERS ────────────────────────────────────────────────────
wss.on('connection', ws => {
  ws.id = uuidv4();
  ws.isAlive = true;
  ws.on('pong', () => ws.isAlive = true);

  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const p = players.get(ws.id);

    // JOIN
    if (msg.type === 'join') {
      if (players.size >= 8) { send(ws, { type: 'full' }); return; }
      const spawnX = (Math.random() - 0.5) * 20;
      const spawnZ = (Math.random() - 0.5) * 20;
      const player = {
        ws, id: ws.id,
        name: (msg.name || 'Survivor').slice(0, 20),
        x: spawnX, y: 0, z: spawnZ, rotY: 0,
        hp: 100, maxHp: 100,
        hunger: 100, thirst: 100,
        inventory: { wood: 20, scrap: 10, food: 3 },
        dead: false, deathTimer: 0,
        stamina: 100,
      };
      players.set(ws.id, player);
      // Send world data
      send(ws, {
        type: 'init',
        playerId: ws.id,
        playerName: player.name,
        spawnX, spawnZ,
        world: {
          buildings: world.buildings,
          roads: world.roads,
          size: WORLD_SIZE,
        },
        lootSpawns: world.lootSpawns.filter(l => !l.looted),
        blocks: [...placedBlocks.values()],
        dayCount,
        dayProgress: (dayTick % DAY_DURATION) / DAY_DURATION,
        isNight,
        players: [...players.values()].filter(pl => pl.id !== ws.id).map(pl => ({
          id: pl.id, name: pl.name, x: pl.x, y: pl.y, z: pl.z,
        })),
      });
      broadcast({ type: 'playerJoined', id: ws.id, name: player.name, x: spawnX, z: spawnZ }, ws.id);
      broadcastAll({ type: 'announce', msg: `${player.name} joined the server` });
    }

    if (!p) return;

    // MOVE
    if (msg.type === 'move') {
      p.x = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, msg.x ?? p.x));
      p.y = msg.y ?? p.y;
      p.z = Math.max(-WORLD_SIZE/2, Math.min(WORLD_SIZE/2, msg.z ?? p.z));
      p.rotY = msg.rotY ?? p.rotY;
    }

    // SHOOT
    if (msg.type === 'shoot') {
      const { ox, oy, oz, dx, dy, dz, weapon, dmg, explosive, range } = msg;
      const weaponDmg = typeof dmg === 'number' ? Math.min(dmg, 400) : 35; // trust client dmg, cap it
      const weaponRange = typeof range === 'number' ? Math.min(range, 350) : 60;
      let hitCount = 0;

      if (explosive) {
        // AOE damage — hits all zombies within blast radius
        const blastX = ox + dx * Math.min(weaponRange, 30);
        const blastZ = oz + dz * Math.min(weaponRange, 30);
        for (const z of zombies.filter(z => !z.dead)) {
          if (dist2(blastX, blastZ, z.x, z.z) < 8) {
            const falloff = 1 - dist2(blastX, blastZ, z.x, z.z) / 8;
            const finalDmg = Math.floor(weaponDmg * falloff);
            z.hp -= finalDmg;
            broadcastAll({ type: 'zombieHit', id: z.id, hp: z.hp, dmg: finalDmg });
            if (z.hp <= 0 && !z.dead) { killEnemy(z, p); }
            hitCount++;
          }
        }
        // AOE damage to other players (friendly fire - half dmg)
        for (const [pid, other] of players) {
          if (pid === ws.id || other.dead || other.iframes > 0) continue;
          if (dist2(blastX, blastZ, other.x, other.z) < 6) {
            const ffDmg = Math.floor(weaponDmg * 0.3);
            other.hp = Math.max(0, other.hp - ffDmg);
            other.iframes = 30;
            send(other.ws, { type:'damage', amount: ffDmg, from: 'explosion' });
          }
        }
      } else {
        // Raycast hit detection
        for (const z of zombies.filter(z => !z.dead)) {
          const tx = z.x - ox, tz = z.z - oz;
          const t = (tx * dx + tz * dz);
          if (t < 0 || t > weaponRange) continue;
          const cx = ox + dx * t - z.x;
          const cz = oz + dz * t - z.z;
          const hitRadius = z.type === 2 ? 1.2 : 0.8;
          if (Math.sqrt(cx*cx + cz*cz) < hitRadius) {
            z.hp -= weaponDmg;
            broadcastAll({ type: 'zombieHit', id: z.id, hp: z.hp, dmg: weaponDmg });
            if (z.hp <= 0 && !z.dead) { killEnemy(z, p); }
            hitCount++;
            if (weapon !== 'ak47' && weapon !== 'smg' && weapon !== 'flamethrower') break; // penetrating weapons hit multiple
          }
        }
        // PvP raycast
        for (const [pid, other] of players) {
          if (pid === ws.id || other.dead || other.iframes > 0) continue;
          const tx = other.x - ox, tz = other.z - oz;
          const t = tx * dx + tz * dz;
          if (t < 0 || t > weaponRange) continue;
          const cx = ox + dx * t - other.x;
          const cz = oz + dz * t - other.z;
          if (Math.sqrt(cx*cx + cz*cz) < 0.6) {
            const pvpDmg = Math.floor(weaponDmg * 0.7);
            other.hp = Math.max(0, other.hp - pvpDmg);
            other.iframes = 35;
            send(other.ws, { type:'damage', amount: pvpDmg, from: weapon });
            if (other.hp <= 0 && !other.dead) {
              other.dead = true; other.deathTimer = 200;
              broadcastAll({ type:'playerDied', id: other.id, name: other.name });
              p.inventory.scrap = (p.inventory.scrap||0) + 5;
            }
          }
        }
      }
      broadcast({ type: 'shootEffect', ox, oy, oz, dx, dy, dz, weapon }, ws.id);
    }

    // MELEE
    if (msg.type === 'melee') {
      const range = 2.5;
      for (const z of zombies.filter(z => !z.dead)) {
        if (dist2(p.x, p.z, z.x, z.z) < range) {
          z.hp -= 30;
          broadcastAll({ type: 'zombieHit', id: z.id, hp: z.hp, dmg: 30 });
          if (z.hp <= 0) {
            z.dead = true;
            broadcastAll({ type: 'zombieDied', id: z.id, x: z.x, z: z.z });
            p.inventory.scrap = (p.inventory.scrap || 0) + 1;
            send(p.ws, { type: 'lootGain', items: { scrap: 1 }, msg: 'Zombie drop' });
          }
        }
      }
    }

    // LOOT
    if (msg.type === 'loot') {
      const spawn = world.lootSpawns.find(l => l.id === msg.id && !l.looted);
      if (spawn && dist2(p.x, p.z, spawn.x, spawn.z) < 4) {
        spawn.looted = true;
        const items = rollLoot(spawn.type);
        for (const [item, qty] of Object.entries(items)) {
          p.inventory[item] = (p.inventory[item] || 0) + qty;
        }
        send(p.ws, { type: 'lootGain', items, id: spawn.id });
        broadcastAll({ type: 'lootTaken', id: spawn.id });
      }
    }

    // CRAFT
    if (msg.type === 'craft') {
      const recipe = RECIPES[msg.item];
      if (!recipe) return;
      for (const [mat, qty] of Object.entries(recipe)) {
        if ((p.inventory[mat] || 0) < qty) {
          send(p.ws, { type: 'craftFail', msg: `Need more ${mat}` }); return;
        }
      }
      for (const [mat, qty] of Object.entries(recipe)) p.inventory[mat] -= qty;
      p.inventory[msg.item] = (p.inventory[msg.item] || 0) + 1;
      send(p.ws, { type: 'craftSuccess', item: msg.item, inventory: p.inventory });
    }

    // PLACE BLOCK
    if (msg.type === 'placeBlock') {
      const { bx, by, bz, blockType } = msg;
      if (!BLOCK_TYPES[blockType]) return;
      if ((p.inventory[blockType] || 0) < 1) {
        send(p.ws, { type: 'buildFail', msg: `No ${blockType} in inventory` }); return;
      }
      const key = `${Math.round(bx)},${Math.round(by)},${Math.round(bz)}`;
      if (placedBlocks.has(key)) return;
      p.inventory[blockType]--;
      const block = { id: uuidv4(), x: Math.round(bx), y: Math.round(by), z: Math.round(bz), type: blockType, hp: BLOCK_TYPES[blockType].hp, placedBy: p.id };
      placedBlocks.set(key, block);
      broadcastAll({ type: 'blockPlaced', block });
      send(p.ws, { type: 'craftSuccess', item: null, inventory: p.inventory });
    }

    // REMOVE BLOCK
    if (msg.type === 'removeBlock') {
      const key = `${Math.round(msg.bx)},${Math.round(msg.by)},${Math.round(msg.bz)}`;
      const block = placedBlocks.get(key);
      if (block && block.placedBy === p.id) {
        placedBlocks.delete(key);
        p.inventory[block.type] = (p.inventory[block.type] || 0) + 1;
        broadcastAll({ type: 'blockRemoved', key });
        send(p.ws, { type: 'craftSuccess', item: null, inventory: p.inventory });
      }
    }

    // CHAT
    if (msg.type === 'chat') {
      broadcastAll({ type: 'chat', name: p.name, msg: (msg.msg || '').slice(0, 100) });
    }

    // INVENTORY REQUEST
    if (msg.type === 'getInventory') {
      send(p.ws, { type: 'inventory', items: p.inventory });
    }
  });

  ws.on('close', () => {
    const p = players.get(ws.id);
    if (p) {
      broadcast({ type: 'playerLeft', id: ws.id, name: p.name }, ws.id);
      broadcastAll({ type: 'announce', msg: `${p.name} left the server` });
      players.delete(ws.id);
    }
  });
});

// Heartbeat
const hb = setInterval(() => {
  wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); });
}, 30000);
wss.on('close', () => clearInterval(hb));

// Game loop
setInterval(gameTick, TICK_MS);

const PORT = process.env.PORT || 8000;
server.listen(PORT, '0.0.0.0', () => console.log(`DeadZone server running on port ${PORT}`));
