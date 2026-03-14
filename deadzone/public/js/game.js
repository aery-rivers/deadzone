// ── CONSTANTS ──────────────────────────────────────────────────────
const WORLD_SIZE = 512;
const MOVE_SPEED = 0.14;
const SPRINT_MULT = 1.9;
const JUMP_FORCE = 0.22;
const GRAVITY = -0.018;
const PLAYER_HEIGHT = 1.7;

const BLOCK_COLORS = {
  wood_wall:  0x8B6914, metal_wall: 0x607080,
  wood_floor: 0xA0783C, barbed_wire:0x888888, campfire:0xCC4400,
};
const RECIPES = {
  wood_wall:    { wood:10 }, metal_wall:  { scrap:15 },
  wood_floor:   { wood:6  }, barbed_wire: { scrap:8, cloth:2 },
  campfire:     { wood:5, scrap:2 }, medkit: { cloth:4, food:1 },
  ammo_pistol:  { scrap:2 },
  ammo_shell:   { scrap:4 },
  ammo_rifle:   { scrap:3 },
  ammo_rocket:  { scrap:20, fuel:2 },
  ammo_arrow:   { wood:3, scrap:1 },
  grenades:     { scrap:15, fuel:1 },
  weapon_knife:       { scrap:8,  wood:2  },
  weapon_pistol:      { scrap:20, wood:5  },
  weapon_smg:         { scrap:35, wood:5  },
  weapon_shotgun:     { scrap:30, wood:8  },
  weapon_rifle:       { scrap:45, wood:10 },
  weapon_sniper:      { scrap:60, wood:12 },
  weapon_ak47:        { scrap:55, wood:8  },
  weapon_crossbow:    { wood:20,  cloth:5 },
  weapon_flamethrower:{ scrap:50, fuel:10 },
};

const WEAPONS = [
  { name:'Fists',        key:'fists',        dmg:15,  rate:400,  ammoKey:null,           range:2.5,  auto:false, spread:0,     pellets:1, flashCol:0xffffff, desc:'Always available'           },
  { name:'Knife',        key:'knife',        dmg:55,  rate:280,  ammoKey:null,           range:2.0,  auto:false, spread:0,     pellets:1, flashCol:0xffffff, desc:'Silent fast melee'          },
  { name:'Pistol',       key:'pistol',       dmg:35,  rate:500,  ammoKey:'ammo_pistol',  range:60,   auto:false, spread:0.02,  pellets:1, flashCol:0xffee44, desc:'Reliable sidearm'           },
  { name:'SMG',          key:'smg',          dmg:22,  rate:110,  ammoKey:'ammo_pistol',  range:40,   auto:true,  spread:0.06,  pellets:1, flashCol:0xffcc22, desc:'Full auto high ROF'         },
  { name:'Shotgun',      key:'shotgun',      dmg:18,  rate:900,  ammoKey:'ammo_shell',   range:18,   auto:false, spread:0.14,  pellets:8, flashCol:0xff8800, desc:'8 pellets close range'      },
  { name:'Rifle',        key:'rifle',        dmg:70,  rate:800,  ammoKey:'ammo_rifle',   range:140,  auto:false, spread:0.01,  pellets:1, flashCol:0xffffff, desc:'Long range precision'       },
  { name:'Sniper',       key:'sniper',       dmg:150, rate:2200, ammoKey:'ammo_rifle',   range:300,  auto:false, spread:0,     pellets:1, flashCol:0xffffff, desc:'One shot one kill'          },
  { name:'AK-47',        key:'ak47',         dmg:38,  rate:175,  ammoKey:'ammo_rifle',   range:80,   auto:true,  spread:0.04,  pellets:1, flashCol:0xff6600, desc:'Full auto assault rifle'    },
  { name:'RPG',          key:'rpg',          dmg:300, rate:3000, ammoKey:'ammo_rocket',  range:200,  auto:false, spread:0,     pellets:1, flashCol:0xff4400, desc:'Explosive area damage', explosive:true },
  { name:'Crossbow',     key:'crossbow',     dmg:90,  rate:1200, ammoKey:'ammo_arrow',   range:100,  auto:false, spread:0.005, pellets:1, flashCol:0x88ff88, desc:'Silent no bullet drop'      },
  { name:'Flamethrower', key:'flamethrower', dmg:8,   rate:80,   ammoKey:'fuel',         range:10,   auto:true,  spread:0.20,  pellets:5, flashCol:0xff3300, desc:'Continuous fire damage'     },
  { name:'Grenade',      key:'grenade',      dmg:200, rate:2000, ammoKey:'grenades',     range:30,   auto:false, spread:0,     pellets:1, flashCol:0x88ff00, desc:'Thrown explosive', explosive:true },
];

let equippedWeapons = ['fists', null, null, null]; // up to 4 slots

// ── STATE ──────────────────────────────────────────────────────────
let ws = null;
let myId = null;
let playerName = '';
let scene, camera, renderer, clock;
let yaw = 0, pitch = 0;
let velY = 0, onGround = true;
let camX = 0, camY = PLAYER_HEIGHT, camZ = 0;
let keys = {};
let lastShot = 0;
let currentWeaponIdx = 0;
let buildMode = false;
let selectedBlockType = 'wood_wall';
let buildGhost = null;
let inventory = { wood:20, scrap:10, food:3 };
let hp = 100, maxHp = 100, hunger = 100, stamina = 100;
let dead = false;
let isNight = false;
let dayCount = 1;

const zombieMeshes = {};
const playerMeshes = {};
const blockMeshes = {};
const lootMeshes  = {};

let announceTimer = 0;
let hitFlashTimer = 0;
let pointerLocked = false;

// ── SCREENS ───────────────────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById(id);
  if (el) el.classList.add('active');
}
function doJoin() {
  playerName = document.getElementById('name-input').value.trim() || 'Survivor';
  showScreen('wait-screen');
  initThree();
  connectWS();
}
function cancelJoin() { if(ws) ws.close(); showScreen('title-screen'); }

// ── WEBSOCKET ─────────────────────────────────────────────────────
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => {
    document.getElementById('wait-msg').textContent = 'Joined! Loading world...';
    ws.send(JSON.stringify({ type:'join', name: playerName }));
  };
  ws.onmessage = ev => handleMsg(JSON.parse(ev.data));
  ws.onclose = () => showAnnounce('Disconnected from server');
}
function send(msg) { if(ws && ws.readyState===1) ws.send(JSON.stringify(msg)); }

function handleMsg(msg) {
  switch(msg.type) {
    case 'init':       onInit(msg);      break;
    case 'state':      onState(msg);     break;
    case 'damage':     onDamage(msg);    break;
    case 'respawn':    onRespawn(msg);   break;
    case 'playerDied': onPlayerDied(msg);break;
    case 'zombieDied': onZombieDied(msg);break;
    case 'zombieHit':  onZombieHit(msg); break;
    case 'blockPlaced':onBlockPlaced(msg);break;
    case 'blockRemoved':onBlockRemoved(msg);break;
    case 'lootTaken':  onLootTaken(msg); break;
    case 'lootGain':   onLootGain(msg);  break;
    case 'craftSuccess':onCraftSuccess(msg);break;
    case 'craftFail':  showAnnounce(msg.msg); break;
    case 'buildFail':  showAnnounce(msg.msg); break;
    case 'newDay':     onNewDay(msg);    break;
    case 'announce':   showAnnounce(msg.msg); break;
    case 'chat':       addChat(msg.name, msg.msg); break;
    case 'playerJoined':addChatSys(`${msg.name} joined`); break;
    case 'playerLeft': addChatSys(`${msg.name} left`); break;
    case 'shootEffect':onShootEffect(msg);break;
    case 'inventory':  inventory = msg.items; renderInv(); break;
    case 'full':       showAnnounce('Server full (8/8)'); break;
  }
}

function onInit(msg) {
  myId = msg.playerId;
  camX = msg.spawnX; camZ = msg.spawnZ; camY = PLAYER_HEIGHT;
  inventory = { wood:20, scrap:10, food:3 };
  buildWorld(msg.world);
  buildLootObjects(msg.lootSpawns);
  msg.blocks.forEach(b => placeBlockMesh(b));
  msg.players.forEach(p => spawnPlayerMesh(p));
  dayCount = msg.dayCount;
  isNight = msg.isNight;
  showScreen('');
  document.getElementById('hud').classList.add('active');
  document.getElementById('chat-wrap').style.display = 'block';
  document.getElementById('ctrl-bar').style.display = 'flex';
  updateSky(msg.dayProgress, msg.isNight);
  showAnnounce('Welcome to DeadZone. Survive.');
  canvas.addEventListener('click', () => { canvas.requestPointerLock(); });
  renderInv();
}

function onState(msg) {
  // Update zombies
  const seen = new Set();
  msg.zombies.forEach(zd => {
    seen.add(zd.id);
    if (!zombieMeshes[zd.id]) spawnZombieMesh(zd);
    const m = zombieMeshes[zd.id];
    m.position.set(zd.x, zd.y, zd.z);
    const t = Date.now()/300;
    m.rotation.y = Math.atan2(
      (camX - zd.x), (camZ - zd.z)
    ) + Math.PI;
    // bob
    if (m._body) m._body.position.y = 0.9 + Math.sin(t + zd.id.charCodeAt(0))*0.04;
    if (m._hpBar) updateHpBar3D(m._hpBar, zd.hp/zd.maxHp);
  });
  Object.keys(zombieMeshes).forEach(id => {
    if (!seen.has(id)) { scene.remove(zombieMeshes[id]); delete zombieMeshes[id]; }
  });

  // Update other players
  msg.players.forEach(pd => {
    if (pd.id === myId) return;
    if (!playerMeshes[pd.id]) spawnPlayerMesh(pd);
    const m = playerMeshes[pd.id];
    m.position.set(pd.x, pd.y, pd.z);
    m.rotation.y = pd.rotY;
    if (pd.dead) m.visible = false; else m.visible = true;
  });

  // Day/night
  updateSky(msg.dayProgress, msg.isNight);
  isNight = msg.isNight;
  dayCount = msg.dayCount;
  updateDayHUD(msg.dayProgress, msg.isNight, msg.isHordeNight, msg.dayCount);
  updateServerInfo(msg.players.length + 1);
}

function onDamage(msg) {
  hp = Math.max(0, hp - msg.amount);
  updateVitals();
  const flash = document.getElementById('dmg-flash');
  flash.classList.add('hit');
  setTimeout(() => flash.classList.remove('hit'), 150);
  document.getElementById('crosshair').classList.remove('hit');
  addKillFeed(`You took ${msg.amount} damage`);
}
function onRespawn(msg) {
  dead = false;
  hp = 80; maxHp = 100;
  camX = msg.x; camY = PLAYER_HEIGHT; camZ = msg.z;
  document.getElementById('death-screen').classList.remove('show');
  updateVitals();
}
function onPlayerDied(msg) {
  if (msg.id === myId) {
    dead = true;
    document.getElementById('death-screen').classList.add('show');
    let c = 10;
    document.getElementById('respawn-count').textContent = c;
    const t = setInterval(() => {
      c--;
      document.getElementById('respawn-count').textContent = c;
      if (c <= 0) clearInterval(t);
    }, 1000);
  }
  addKillFeed(`${msg.name} was killed`);
}
function onZombieDied(msg) {
  spawnDeathParticles(msg.x, 0.5, msg.z);
  addKillFeed('Zombie eliminated');
}
function onZombieHit(msg) {
  const m = zombieMeshes[msg.id];
  if (m && m._hpBar) updateHpBar3D(m._hpBar, msg.hp / 100);
  document.getElementById('crosshair').classList.add('hit');
  setTimeout(() => document.getElementById('crosshair').classList.remove('hit'), 120);
}
function onBlockPlaced(msg) { placeBlockMesh(msg.block); }
function onBlockRemoved(msg) {
  if (blockMeshes[msg.key]) { scene.remove(blockMeshes[msg.key]); delete blockMeshes[msg.key]; }
}
function onLootTaken(msg) {
  if (lootMeshes[msg.id]) { scene.remove(lootMeshes[msg.id]); delete lootMeshes[msg.id]; }
}
function onLootGain(msg) {
  const items = Object.entries(msg.items).map(([k,v]) => `${v}x ${k}`).join(', ');
  showAnnounce(`Looted: ${items}`);
  Object.entries(msg.items).forEach(([k,v]) => { inventory[k] = (inventory[k]||0)+v; });
  if (msg.id && lootMeshes[msg.id]) { scene.remove(lootMeshes[msg.id]); delete lootMeshes[msg.id]; }
  renderInv();
}
function onCraftSuccess(msg) {
  if (msg.inventory) inventory = msg.inventory;
  if (msg.item) {
    showAnnounce(`Crafted: ${msg.item.replace(/_/g,' ')}`);
    if (msg.item.startsWith('weapon_')) equipWeaponFromInventory(msg.item);
  }
  renderInv();
}
function onLootGain(msg) {
  const items = Object.entries(msg.items).map(([k,v]) => `${v}x ${k.replace(/_/g,' ')}`).join(', ');
  showAnnounce(`Looted: ${items}`);
  Object.entries(msg.items).forEach(([k,v]) => {
    inventory[k] = (inventory[k]||0)+v;
    if (k.startsWith('weapon_')) equipWeaponFromInventory(k);
  });
  if (msg.id && lootMeshes[msg.id]) { scene.remove(lootMeshes[msg.id]); delete lootMeshes[msg.id]; }
  if (msg.id && lootMeshes[msg.id+'_icon']) { scene.remove(lootMeshes[msg.id+'_icon']); delete lootMeshes[msg.id+'_icon']; }
  renderInv();
}
function onNewDay(msg) {
  dayCount = msg.day;
  if (msg.horde) showAnnounce(`HORDE NIGHT DAY ${msg.day} — Defend yourself!`);
}
function onShootEffect(msg) {
  const mat = new THREE.LineBasicMaterial({ color: 0xffff88, transparent: true, opacity: 0.7 });
  const pts = [new THREE.Vector3(msg.ox, msg.oy, msg.oz), new THREE.Vector3(msg.ox+msg.dx*40, msg.oy+msg.dy*40, msg.oz+msg.dz*40)];
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  setTimeout(() => scene.remove(line), 80);
}

// ── THREE.JS INIT ─────────────────────────────────────────────────
const canvas = document.getElementById('game-canvas');
let renderer2;

function initThree() {
  renderer2 = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer2.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer2.setSize(window.innerWidth, window.innerHeight);
  renderer2.shadowMap.enabled = true;
  renderer2.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer2.toneMapping = THREE.ACESFilmicToneMapping;
  renderer2.toneMappingExposure = 0.8;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a1a0a, 0.008);

  camera = new THREE.PerspectiveCamera(75, window.innerWidth/window.innerHeight, 0.05, 600);
  clock = new THREE.Clock();

  buildStaticLights();
  buildTerrain();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth/window.innerHeight;
    camera.updateProjectionMatrix();
    renderer2.setSize(window.innerWidth, window.innerHeight);
  });

  // Pointer lock
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });
  document.addEventListener('mousemove', e => {
    if (!pointerLocked) return;
    yaw   -= e.movementX * 0.002;
    pitch -= e.movementY * 0.002;
    pitch = Math.max(-1.4, Math.min(1.4, pitch));
  });
  document.addEventListener('mousedown', e => {
    if (e.button === 0 && pointerLocked && !dead) {
      keys['_mousedown'] = true;
      const w = WEAPONS[currentWeaponIdx];
      if (w?.auto) startAutoFire();
      else handleShoot();
    }
  });
  document.addEventListener('mouseup', e => {
    if (e.button === 0) { keys['_mousedown'] = false; stopAutoFire(); }
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

  animate();
}

function buildStaticLights() {
  scene.add(new THREE.AmbientLight(0x334433, 0.8));
  const sun = new THREE.DirectionalLight(0xfff8e0, 1.4);
  sun.position.set(80, 120, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -150; sun.shadow.camera.right = 150;
  sun.shadow.camera.top = 150; sun.shadow.camera.bottom = -150;
  sun.shadow.camera.far = 400;
  scene.add(sun);
  scene.add(new THREE.DirectionalLight(0x334466, 0.3).position.set(-40, 20, -40));
}

function buildTerrain() {
  // Ground
  const groundGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 64, 64);
  const groundMat = new THREE.MeshStandardMaterial({ color:0x1a2a14, roughness:0.95, metalness:0 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Grass patches
  const patchGeo = new THREE.PlaneGeometry(4, 4);
  const patchMat = new THREE.MeshStandardMaterial({ color:0x1e3a16, roughness:1 });
  const rng = seededRand2(99);
  for (let i = 0; i < 200; i++) {
    const p = new THREE.Mesh(patchGeo, patchMat);
    p.rotation.x = -Math.PI/2;
    p.position.set((rng()-0.5)*WORLD_SIZE, 0.01, (rng()-0.5)*WORLD_SIZE);
    scene.add(p);
  }

  // Trees
  for (let i = 0; i < 120; i++) {
    const x = (rng()-0.5)*WORLD_SIZE, z = (rng()-0.5)*WORLD_SIZE;
    addTree(x, z, rng);
  }

  // Road surfaces
  const roadMat = new THREE.MeshStandardMaterial({ color:0x2a2a2a, roughness:0.9 });
  for (let i = 1; i < 4; i++) {
    const r1 = new THREE.Mesh(new THREE.PlaneGeometry(8, WORLD_SIZE), roadMat);
    r1.rotation.x=-Math.PI/2; r1.position.set(i*128-WORLD_SIZE/2, 0.02, 0); scene.add(r1);
    const r2 = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE, 8), roadMat);
    r2.rotation.x=-Math.PI/2; r2.position.set(0, 0.02, i*128-WORLD_SIZE/2); scene.add(r2);
  }

  // World border
  const wallMat = new THREE.MeshStandardMaterial({ color:0x111111, roughness:0.9 });
  const hw = WORLD_SIZE/2;
  [[-hw,0,0],[hw,0,0],[0,0,-hw],[0,0,hw]].forEach(([x,y,z],i) => {
    const axis = i < 2 ? 'x' : 'z';
    const wg = axis==='x' ? new THREE.BoxGeometry(1, 20, WORLD_SIZE) : new THREE.BoxGeometry(WORLD_SIZE, 20, 1);
    const wall = new THREE.Mesh(wg, wallMat);
    wall.position.set(x, 10, z);
    scene.add(wall);
  });
}

function addTree(x, z, rng) {
  const h = 4 + rng()*4;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.22, h, 8),
    new THREE.MeshStandardMaterial({ color:0x3d2a1a, roughness:0.9 })
  );
  trunk.position.set(x, h/2, z);
  trunk.castShadow = true;
  scene.add(trunk);
  const foliage = new THREE.Mesh(
    new THREE.ConeGeometry(1.2+rng()*0.8, 3+rng()*2, 7),
    new THREE.MeshStandardMaterial({ color:0x1a3d10+Math.floor(rng()*0x050500), roughness:1 })
  );
  foliage.position.set(x, h+1.2, z);
  foliage.castShadow = true;
  scene.add(foliage);
}

function seededRand2(seed) {
  let s = seed;
  return () => { s = (s*1664525+1013904223)&0xffffffff; return (s>>>0)/0xffffffff; };
}

// ── WORLD BUILDING ─────────────────────────────────────────────────
function buildWorld(worldData) {
  const wallMat = new THREE.MeshStandardMaterial({ color:0x4a4030, roughness:0.85, metalness:0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color:0x3a2a20, roughness:0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color:0x334455, roughness:0.2, metalness:0.3, transparent:true, opacity:0.4 });

  worldData.buildings.forEach(b => {
    const wallH = b.h;
    // Floor slab
    const floor = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.3, b.d), new THREE.MeshStandardMaterial({color:0x3a3020,roughness:0.9}));
    floor.position.set(b.x, 0.15, b.z);
    floor.receiveShadow = true;
    scene.add(floor);

    // Walls per floor
    for (let f = 0; f < b.floors; f++) {
      const fy = f * (wallH/b.floors);
      const fh = wallH/b.floors;
      // 4 walls with window gaps
      const wallDefs = [
        { pos:[0, fy+fh/2, -b.d/2], size:[b.w, fh, 0.35] },
        { pos:[0, fy+fh/2,  b.d/2], size:[b.w, fh, 0.35] },
        { pos:[-b.w/2, fy+fh/2, 0], size:[0.35, fh, b.d] },
        { pos:[ b.w/2, fy+fh/2, 0], size:[0.35, fh, b.d] },
      ];
      wallDefs.forEach(wd => {
        const wm = new THREE.Mesh(new THREE.BoxGeometry(...wd.size), wallMat);
        wm.position.set(b.x+wd.pos[0], wd.pos[1], b.z+wd.pos[2]);
        wm.castShadow = true; wm.receiveShadow = true;
        scene.add(wm);
      });
      // Windows
      if (f > 0 || b.type === 'store') {
        const wwin = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.0), glassMat);
        wwin.position.set(b.x, fy+fh*0.6, b.z-b.d/2-0.01);
        scene.add(wwin);
      }
    }

    // Roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w+0.4, 0.3, b.d+0.4), roofMat);
    roof.position.set(b.x, wallH+0.15, b.z);
    roof.castShadow = true;
    scene.add(roof);

    // Door opening hint
    const doorMat = new THREE.MeshStandardMaterial({ color:0x1a1008, roughness:0.9 });
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 0.4), doorMat);
    door.position.set(b.x, 1.1, b.z-b.d/2);
    scene.add(door);
  });
}

function buildLootObjects(spawns) {
  spawns.forEach(s => {
    if (s.looted) return;
    const geo = s.type==='car'
      ? new THREE.BoxGeometry(4, 1.4, 2)
      : s.type==='crate'
      ? new THREE.BoxGeometry(0.8, 0.7, 0.8)
      : new THREE.BoxGeometry(1, 0.8, 0.6);
    const colors = { car:0x445566, crate:0x8B6914, house:0x8B6914, store:0x556644 };
    const mat = new THREE.MeshStandardMaterial({ color: colors[s.type]||0x888888, roughness:0.8 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(s.x, s.y, s.z);
    mesh.castShadow = true;
    mesh._lootId = s.id;
    scene.add(mesh);
    lootMeshes[s.id] = mesh;

    // Loot icon above
    const iconGeo = new THREE.SphereGeometry(0.15, 8, 8);
    const iconMat = new THREE.MeshBasicMaterial({ color:0xf59e0b });
    const icon = new THREE.Mesh(iconGeo, iconMat);
    icon.position.set(s.x, s.y + 1.2, s.z);
    icon._pulse = Math.random()*Math.PI*2;
    scene.add(icon);
    lootMeshes[s.id+'_icon'] = icon;
  });
}

function spawnZombieMesh(zd) {
  const typeColors = [0x3d6b3d, 0x8b2000, 0x4a0080, 0x2d5a2d];
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.32, 1.0, 8),
    new THREE.MeshStandardMaterial({ color: typeColors[zd.type]||0x3d6b3d, roughness:0.9 })
  );
  body.position.y = 0.9;
  body.castShadow = true;
  group.add(body);
  group._body = body;

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 10),
    new THREE.MeshStandardMaterial({ color:0x8a7a6a, roughness:0.9 })
  );
  head.position.y = 1.62;
  head.castShadow = true;
  group.add(head);

  // Arms
  const armGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.7, 6);
  const armMat = new THREE.MeshStandardMaterial({ color: typeColors[zd.type]||0x3d6b3d, roughness:0.9 });
  const armL = new THREE.Mesh(armGeo, armMat.clone());
  armL.position.set(-0.42, 0.9, 0.2); armL.rotation.set(-0.8, 0, 0.4);
  const armR = new THREE.Mesh(armGeo, armMat.clone());
  armR.position.set(0.42, 0.9, 0.2); armR.rotation.set(-0.8, 0, -0.4);
  group.add(armL, armR);

  // Eyes glow
  const eyeM = new THREE.MeshBasicMaterial({ color: zd.type===2 ? 0xff00ff : 0xff2200 });
  [-0.1,0.1].forEach(ox => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05,6,6), eyeM);
    eye.position.set(ox, 1.68, 0.22);
    group.add(eye);
  });

  // HP bar above
  const hpBar = makeWorldHpBar();
  hpBar.position.set(0, 2.2, 0);
  group.add(hpBar);
  group._hpBar = hpBar;

  group.position.set(zd.x, zd.y, zd.z);
  scene.add(group);
  zombieMeshes[zd.id] = group;
}

function spawnPlayerMesh(pd) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 1.2, 8),
    new THREE.MeshStandardMaterial({ color:0x2a5a3a, roughness:0.7 })
  );
  body.position.y = 0.8;
  group.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 10, 10),
    new THREE.MeshStandardMaterial({ color:0xFFD5B0, roughness:0.8 })
  );
  head.position.y = 1.7;
  group.add(head);

  // Name tag
  const nameSprite = makeNameTag(pd.name);
  nameSprite.position.set(0, 2.2, 0);
  group.add(nameSprite);

  group.position.set(pd.x, pd.y, pd.z);
  scene.add(group);
  playerMeshes[pd.id] = group;
}

function placeBlockMesh(block) {
  const color = BLOCK_COLORS[block.type] || 0x888888;
  const isFence = block.type === 'barbed_wire';
  const geo = isFence
    ? new THREE.BoxGeometry(1, 0.4, 1)
    : new THREE.BoxGeometry(1, 2, 1);
  const mat = new THREE.MeshStandardMaterial({ color, roughness:0.8, metalness: block.type==='metal_wall'?0.3:0 });
  const mesh = new THREE.Mesh(geo, mat);
  const yOff = isFence ? 0.2 : 1;
  mesh.position.set(block.x, block.y + yOff, block.z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  const key = `${block.x},${block.y},${block.z}`;
  blockMeshes[key] = mesh;
}

// ── HP BARS / SPRITES ─────────────────────────────────────────────
function makeWorldHpBar() {
  const cv = document.createElement('canvas'); cv.width=64; cv.height=10;
  const c = cv.getContext('2d');
  c.fillStyle='#111'; c.fillRect(0,2,64,6);
  c.fillStyle='#4ade80'; c.fillRect(0,2,64,6);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.SpriteMaterial({ map:tex, transparent:true });
  const s = new THREE.Sprite(mat); s.scale.set(1.2,0.2,1);
  s._cv=cv; s._tex=tex; return s;
}
function updateHpBar3D(sprite, ratio) {
  if (!sprite._cv) return;
  const cv=sprite._cv, c=cv.getContext('2d');
  c.clearRect(0,0,64,10); c.fillStyle='#111'; c.fillRect(0,2,64,6);
  c.fillStyle=ratio>.5?'#4ade80':ratio>.25?'#f59e0b':'#ef4444';
  c.fillRect(0,2,Math.round(64*Math.max(0,ratio)),6);
  sprite._tex.needsUpdate=true;
}
function makeNameTag(name) {
  const cv=document.createElement('canvas'); cv.width=128; cv.height=32;
  const c=cv.getContext('2d'); c.fillStyle='#4ade80'; c.font='bold 18px sans-serif';
  c.textAlign='center'; c.fillText(name,64,22);
  const mat=new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true});
  const s=new THREE.Sprite(mat); s.scale.set(1.5,0.35,1); return s;
}

// ── PARTICLES ─────────────────────────────────────────────────────
const particlePool = [];
function spawnDeathParticles(x, y, z) {
  for (let i=0; i<20; i++) {
    const geo=new THREE.SphereGeometry(0.08,4,4);
    const mat=new THREE.MeshBasicMaterial({color:0x4ade80,transparent:true,opacity:1});
    const m=new THREE.Mesh(geo,mat);
    m.position.set(x,y,z);
    const v=new THREE.Vector3((Math.random()-.5)*.3,Math.random()*.3+.05,(Math.random()-.5)*.3);
    scene.add(m);
    particlePool.push({m,v,life:1});
  }
}

// ── INPUT ─────────────────────────────────────────────────────────
function onKey(e) {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (!myId) return;

  if (k==='tab') { e.preventDefault(); toggleInv(); }
  if (k==='t' && !document.getElementById('chat-in').matches(':focus')) {
    e.preventDefault();
    document.getElementById('chat-in').focus();
  }
  if (k==='b') toggleBuildMode();
  if (k==='e') tryLoot();
  if (k==='f' && buildMode) tryPlaceBlock();
  if (k==='g' && buildMode) tryRemoveBlock();
  if (k==='r') reloadWeapon();
  if (k==='1') selectWeapon(0);
  if (k==='2') selectWeapon(1);
  if (k==='3') selectWeapon(2);
  if (k==='4') selectWeapon(3);
  if (k==='escape') { document.exitPointerLock(); }
}

let autoFireInterval = null;

function handleShoot() {
  const w = WEAPONS[currentWeaponIdx];
  if (!w) return;
  const now = Date.now();
  if (now - lastShot < w.rate) return;
  if (w.ammoKey && (inventory[w.ammoKey]||0) < 1) { showAnnounce(`Out of ${w.ammoKey.replace('ammo_','')} ammo! Craft more.`); return; }
  lastShot = now;
  if (w.ammoKey) { inventory[w.ammoKey] = Math.max(0,(inventory[w.ammoKey]||0)-1); renderInv(); }

  const forward = new THREE.Vector3(0,0,-1).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));

  // Fire pellets (shotgun fires multiple)
  for (let p = 0; p < (w.pellets||1); p++) {
    const dir = forward.clone();
    if (w.spread > 0) {
      dir.x += (Math.random()-0.5)*w.spread;
      dir.y += (Math.random()-0.5)*w.spread*0.5;
      dir.z += (Math.random()-0.5)*w.spread;
      dir.normalize();
    }
    const isFlame = w.key === 'flamethrower';
    const isGrenade = w.key === 'grenade' || w.key === 'rpg';
    send({
      type: w.key==='fists'||w.key==='knife' ? 'melee' : 'shoot',
      ox:camX, oy:camY-0.1, oz:camZ,
      dx:dir.x, dy:dir.y, dz:dir.z,
      weapon: w.key, dmg: w.dmg, explosive: !!w.explosive, range: w.range,
    });
    spawnMuzzleEffect(camX, camY-0.1, camZ, dir, w);
  }
  updateAmmoHUD();
  // Screen kick
  pitch += (Math.random()-0.5)*0.012;
}

function startAutoFire() {
  const w = WEAPONS[currentWeaponIdx];
  if (!w?.auto) return;
  if (autoFireInterval) return;
  handleShoot();
  autoFireInterval = setInterval(() => {
    if (!keys['_mousedown'] || dead || !pointerLocked) { stopAutoFire(); return; }
    handleShoot();
  }, WEAPONS[currentWeaponIdx]?.rate || 200);
}
function stopAutoFire() { clearInterval(autoFireInterval); autoFireInterval = null; }

function spawnMuzzleEffect(ox, oy, oz, dir, w) {
  // Tracer line
  if (w.key !== 'flamethrower' && w.key !== 'grenade') {
    const tracerLen = w.range || 60;
    const mat = new THREE.LineBasicMaterial({ color: w.flashCol||0xffff88, transparent:true, opacity:0.8 });
    const end = new THREE.Vector3(ox+dir.x*tracerLen, oy+dir.y*tracerLen, oz+dir.z*tracerLen);
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox,oy,oz), end]);
    const line = new THREE.Line(geo, mat);
    scene.add(line);
    setTimeout(()=>scene.remove(line), w.key==='sniper'?150:60);
  }

  // Muzzle flash light
  const flash = new THREE.PointLight(w.flashCol||0xffee88, w.key==='rpg'?8:w.key==='shotgun'?6:3, w.key==='flamethrower'?6:3);
  flash.position.set(ox+dir.x*0.6, oy+dir.y*0.6, oz+dir.z*0.6);
  scene.add(flash);
  setTimeout(()=>scene.remove(flash), w.key==='flamethrower'?120:80);

  // Flame particles
  if (w.key === 'flamethrower') {
    for (let i=0;i<4;i++) {
      const geo2 = new THREE.SphereGeometry(0.12+Math.random()*0.1,4,4);
      const mat2 = new THREE.MeshBasicMaterial({color:Math.random()<0.5?0xff4400:0xff8800,transparent:true,opacity:0.85});
      const m = new THREE.Mesh(geo2,mat2);
      const spread=0.15;
      m.position.set(ox+dir.x*1.5+(Math.random()-.5)*spread,oy+dir.y*1.5+(Math.random()-.5)*spread*0.3,oz+dir.z*1.5+(Math.random()-.5)*spread);
      const v = new THREE.Vector3(dir.x*(0.3+Math.random()*0.2)+(Math.random()-.5)*0.08,dir.y*(0.2+Math.random()*0.1)+0.04,dir.z*(0.3+Math.random()*0.2)+(Math.random()-.5)*0.08);
      scene.add(m);
      particlePool.push({m,v,life:0.7+Math.random()*0.4,decay:0.06});
    }
  }

  // RPG / Grenade explosion preview
  if (w.explosive) {
    setTimeout(()=>{
      spawnDeathParticles(ox+dir.x*Math.min(w.range,30), oy+dir.y*Math.min(w.range,30), oz+dir.z*Math.min(w.range,30));
      const boomLight = new THREE.PointLight(0xff6600,12,20);
      boomLight.position.set(ox+dir.x*Math.min(w.range,30),oy,oz+dir.z*Math.min(w.range,30));
      scene.add(boomLight);
      setTimeout(()=>scene.remove(boomLight),300);
    }, w.key==='rpg'?400:600);
  }
}

function tryLoot() {
  const nearest = Object.values(lootMeshes).find(m => m._lootId && m.position.distanceTo(new THREE.Vector3(camX,camY,camZ)) < 4);
  if (nearest) send({ type:'loot', id: nearest._lootId });
}
function reloadWeapon() { showAnnounce('Reloading...'); }

function selectWeapon(idx) {
  currentWeaponIdx = idx;
  stopAutoFire();
  document.querySelectorAll('.wslot').forEach((el,i) => el.classList.toggle('active', i===idx));
  const w = WEAPONS[currentWeaponIdx];
  document.getElementById('weapon-name').textContent = w?.name || 'Fists';
  const descEl = document.getElementById('weapon-desc');
  if (descEl) descEl.textContent = w?.desc || '';
  updateAmmoHUD();
}
function updateAmmoHUD() {
  const w = WEAPONS[currentWeaponIdx];
  const ammoEl = document.getElementById('ammo-count');
  if (!ammoEl) return;
  if (!w?.ammoKey) { ammoEl.textContent = '∞'; return; }
  const qty = inventory[w.ammoKey] || 0;
  ammoEl.textContent = `${qty} ${w.ammoKey.replace('ammo_','').toUpperCase()}`;
  ammoEl.style.color = qty < 5 ? '#ef4444' : qty < 15 ? '#f59e0b' : '#4ade80';
}

function equipWeaponFromInventory(weaponKey) {
  const w = WEAPONS.find(ww => ww.key === weaponKey.replace('weapon_',''));
  if (!w) return;
  // Find empty slot or replace slot 1+
  for (let i=1;i<4;i++) {
    if (!equippedWeapons[i]) { equippedWeapons[i]=w.key; updateWeaponSlotUI(i,w); selectWeapon(i); return; }
  }
  // Replace current slot
  equippedWeapons[currentWeaponIdx] = w.key;
  updateWeaponSlotUI(currentWeaponIdx, w);
  selectWeapon(currentWeaponIdx);
}
function updateWeaponSlotUI(slot, w) {
  const el = document.getElementById('ws'+(slot+1));
  if (el) { el.textContent = w.name.slice(0,3).toUpperCase(); el.title = w.name; }
}

function toggleBuildMode() {
  buildMode = !buildMode;
  const bi = document.getElementById('build-indicator');
  if (buildMode) { bi.classList.add('show'); buildGhostCreate(); }
  else { bi.classList.remove('show'); if(buildGhost){scene.remove(buildGhost);buildGhost=null;} }
}
function buildGhostCreate() {
  if (buildGhost) scene.remove(buildGhost);
  const color = BLOCK_COLORS[selectedBlockType]||0x888888;
  buildGhost = new THREE.Mesh(
    new THREE.BoxGeometry(1, 2, 1),
    new THREE.MeshBasicMaterial({ color, transparent:true, opacity:0.45, wireframe:false })
  );
  scene.add(buildGhost);
}
function tryPlaceBlock() {
  if (!buildGhost) return;
  const pos = buildGhost.position;
  send({ type:'placeBlock', bx:Math.round(pos.x), by:Math.round(pos.y-1), bz:Math.round(pos.z), blockType: selectedBlockType });
}
function tryRemoveBlock() {
  if (!buildGhost) return;
  const pos = buildGhost.position;
  send({ type:'removeBlock', bx:Math.round(pos.x), by:Math.round(pos.y-1), bz:Math.round(pos.z) });
}

// ── INVENTORY UI ──────────────────────────────────────────────────
function toggleInv() {
  const panel = document.getElementById('inv-panel');
  const open = panel.classList.toggle('open');
  if (open) { document.exitPointerLock(); renderInv(); send({ type:'getInventory' }); }
  else canvas.requestPointerLock();
}
function closeInv() {
  document.getElementById('inv-panel').classList.remove('open');
  canvas.requestPointerLock();
}
function renderInv() {
  const el = document.getElementById('inv-items');
  el.innerHTML = '';
  const ignore = ['weapon_pistol','weapon_rifle','weapon_shotgun'];
  Object.entries(inventory).forEach(([k,v]) => {
    if (v <= 0) return;
    const div = document.createElement('div');
    div.className = 'inv-item';
    div.innerHTML = `<span class="inv-item-name">${k.replace('_',' ')}</span><span class="inv-item-qty">${v}</span>`;
    el.appendChild(div);
    // Auto-equip weapons
    if (k==='weapon_pistol' && v>0) { WEAPONS[1].name='Pistol'; document.getElementById('ws2').textContent='P'; }
    if (k==='weapon_rifle'  && v>0) { WEAPONS[2].name='Rifle';  document.getElementById('ws3').textContent='R'; }
  });
  renderCrafting();
}
function renderCrafting() {
  const el = document.getElementById('craft-list');
  el.innerHTML = '';
  Object.entries(RECIPES).forEach(([item, cost]) => {
    const canCraft = Object.entries(cost).every(([m,q]) => (inventory[m]||0) >= q);
    const div = document.createElement('div');
    div.className = 'recipe-row' + (canCraft ? ' can-craft':'');
    const costStr = Object.entries(cost).map(([m,q]) => `${q}x${m}`).join(', ');
    div.innerHTML = `<div><div class="recipe-name">${item.replace(/_/g,' ')}</div><div class="recipe-cost">${costStr}</div></div><button class="recipe-btn" ${canCraft?'':'disabled'} onclick="doCraft('${item}')">CRAFT</button>`;
    el.appendChild(div);
  });
}
function doCraft(item) { send({ type:'craft', item }); }

// ── CHAT ──────────────────────────────────────────────────────────
function sendChat() {
  const inp = document.getElementById('chat-in');
  const msg = inp.value.trim();
  if (msg) { send({ type:'chat', msg }); inp.value=''; }
  inp.blur();
  canvas.requestPointerLock();
}
function addChat(name, msg) {
  const box = document.getElementById('chat-msgs');
  const div = document.createElement('div'); div.className='chat-line';
  div.innerHTML=`<span class="cn">${name}</span>: ${msg}`;
  box.appendChild(div); box.scrollTop=box.scrollHeight;
  while(box.children.length>40) box.removeChild(box.children[0]);
}
function addChatSys(msg) {
  const box = document.getElementById('chat-msgs');
  const div = document.createElement('div'); div.className='chat-line sys';
  div.textContent=msg; box.appendChild(div); box.scrollTop=box.scrollHeight;
}

// ── HUD HELPERS ────────────────────────────────────────────────────
function updateVitals() {
  const bar=(id,pct)=>{ const el=document.getElementById(id); if(el) el.style.width=Math.max(0,pct*100).toFixed(1)+'%'; };
  bar('hp-fill', hp/maxHp);
  bar('hg-fill', hunger/100);
  bar('st-fill', stamina/100);
  const hv=document.getElementById('hp-val'); if(hv) hv.textContent=Math.round(hp);
  const hgv=document.getElementById('hg-val'); if(hgv) hgv.textContent=Math.round(hunger);
  const stv=document.getElementById('st-val'); if(stv) stv.textContent=Math.round(stamina);
}
function updateDayHUD(prog, night, horde, day) {
  const el=document.getElementById('day-info');
  if (!el) return;
  if (horde && night) { el.className='day-info horde'; el.textContent=`HORDE NIGHT — DAY ${day}`; }
  else if (night) { el.className='day-info night'; el.textContent=`NIGHT — DAY ${day}`; }
  else { el.className='day-info'; const pct=Math.round(prog*100); el.textContent=`DAY ${day} — ${pct<65?'DAYTIME':'DUSK'}`; }
  const fill=document.getElementById('sky-fill');
  if (fill) {
    fill.style.width=(prog*100)+'%';
    fill.style.background=night?'#334':'#f59e0b';
  }
}
function updateServerInfo(count) {
  const el=document.getElementById('server-info'); if(el) el.textContent=`${count}/8 SURVIVORS`;
}
function showAnnounce(text) {
  const el=document.getElementById('announce'); el.textContent=text; el.classList.add('show');
  clearTimeout(window._aTimer); window._aTimer=setTimeout(()=>el.classList.remove('show'),3000);
}
function addKillFeed(text) {
  const kf=document.getElementById('killfeed');
  const div=document.createElement('div'); div.className='kf-line'; div.textContent=text;
  kf.appendChild(div);
  setTimeout(()=>div.remove(),3000);
  while(kf.children.length>5) kf.removeChild(kf.children[0]);
}

// ── SKY ────────────────────────────────────────────────────────────
let skyMesh;
function updateSky(prog, night) {
  const dayCol   = new THREE.Color(0x87ceeb);
  const sunsetCol= new THREE.Color(0xff7733);
  const nightCol = new THREE.Color(0x050a14);
  let skyCol;
  if (night) skyCol = nightCol;
  else if (prog > 0.55) skyCol = sunsetCol.clone().lerp(nightCol, (prog-0.55)/0.1);
  else skyCol = dayCol.clone().lerp(sunsetCol, Math.max(0,(prog-0.4)/0.15));
  scene.background = skyCol;
  scene.fog.color = night ? new THREE.Color(0x020508) : skyCol.clone().multiplyScalar(0.6);
}

// ── MAIN LOOP ─────────────────────────────────────────────────────
function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();

  if (myId && !dead && pointerLocked) {
    // Movement
    const sprint = keys['shift'] && stamina > 5;
    const spd = MOVE_SPEED * (sprint ? SPRINT_MULT : 1);
    let mx=0, mz=0;
    if (keys['w']||keys['arrowup'])    { mx+=Math.sin(yaw)*spd; mz+=Math.cos(yaw)*spd; }
    if (keys['s']||keys['arrowdown'])  { mx-=Math.sin(yaw)*spd; mz-=Math.cos(yaw)*spd; }
    if (keys['a']||keys['arrowleft'])  { mx+=Math.cos(yaw)*spd; mz-=Math.sin(yaw)*spd; }
    if (keys['d']||keys['arrowright']) { mx-=Math.cos(yaw)*spd; mz+=Math.sin(yaw)*spd; }

    if (keys[' '] && onGround) { velY = JUMP_FORCE; onGround = false; }

    velY += GRAVITY;
    camX += mx; camZ += mz;
    camY += velY;
    if (camY <= PLAYER_HEIGHT) { camY = PLAYER_HEIGHT; velY = 0; onGround = true; }

    // Clamp to world
    const hw = WORLD_SIZE/2 - 1;
    camX = Math.max(-hw, Math.min(hw, camX));
    camZ = Math.max(-hw, Math.min(hw, camZ));

    // Stamina
    if (sprint && (Math.abs(mx)>0||Math.abs(mz)>0)) stamina=Math.max(0,stamina-0.3);
    else stamina=Math.min(100,stamina+0.15);
    if (isNight) hunger=Math.max(0,hunger-0.005);
    updateVitals();

    // Hunger damage
    if (hunger<=0 && Math.random()<0.001) { hp=Math.max(0,hp-1); updateVitals(); }

    // Send position
    send({ type:'move', x:camX, y:camY-PLAYER_HEIGHT, z:camZ, rotY:yaw });

    // Build ghost update
    if (buildMode && buildGhost) {
      const fwd = new THREE.Vector3(Math.sin(yaw)*3, 0, Math.cos(yaw)*3);
      buildGhost.position.set(
        Math.round(camX+fwd.x), 1,
        Math.round(camZ+fwd.z)
      );
    }
  }

  // Camera
  camera.position.set(camX, camY, camZ);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;

  // Compass
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  const di=Math.round(((yaw%(Math.PI*2))/(Math.PI*2)+1)*8)%8;
  const compass=document.getElementById('compass');
  if(compass) compass.textContent=dirs[di];

  // Loot icon pulse
  Object.values(lootMeshes).forEach(m => {
    if (m._pulse!==undefined) {
      m._pulse += dt*2;
      m.position.y = m.position.y + Math.sin(m._pulse)*0.003;
    }
  });

  // Particles
  for(let i=particlePool.length-1;i>=0;i--){
    const p=particlePool[i]; p.life-=0.04;
    p.m.position.add(p.v); p.v.y+=GRAVITY;
    p.m.material.opacity=p.life;
    if(p.life<=0){scene.remove(p.m);particlePool.splice(i,1);}
  }

  renderer2.render(scene, camera);
}

// Start background anim immediately
const clock2 = new THREE.Clock();
