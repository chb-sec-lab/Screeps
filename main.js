/**
 * main.js - SCOS Kernel (Modularisiert)
 * Role: Orchestrator / Main Event Loop / Audit Snapshots
 */
const rooms = require('config.rooms');
const roles = require('config.roles');
const logger = require('utils.logger');
const towerLogic = require('structure.tower');
const linkLogic = require('structure.link');
const labLogic = require('structure.lab');
const factoryLogic = require('structure.factory');
const observerLogic = require('structure.observer');
const powerSpawnLogic = require('structure.powerSpawn');
const planner = require('utils.planner');
const inventory = require('utils.inventory');
const market = require('utils.market');
const expander = require('utils.expansion');
const production = require('utils.production');
const harvesting = require('utils.harvesting');
const survival = require('utils.survival');
const utils = require('utils');
const Boardroom = require('Boardroom'); // MCA Architektur laden

const DEFENSE_COOLDOWN_TICKS = 200;
const TACTICAL_AUDIT_INTERVAL = 200;
const STRATEGIC_AUDIT_INTERVAL = 3600;
const AUDIT_RETENTION_TACTICAL = 120;
const AUDIT_RETENTION_STRATEGIC = 100;

// Initialisiere den Boardroom als Singleton
const myBoardroom = new Boardroom();

// --- GLOBAL PATHFINDER OVERRIDE ---
// Automatisches Blockieren von Räumen für alle Creeps
const originalMoveTo = Creep.prototype.moveTo;
Creep.prototype.moveTo = function(target, optsOrY, numericOpts) {
    const numericTarget = typeof target === 'number';
    const opts = Object.assign({}, numericTarget ? numericOpts : optsOrY);
    const userCallback = opts.costCallback;
    
    // 🛠️ FIX: Give PathFinder enough CPU headroom to calculate detours around blacklisted rooms!
    // CPU FIX: Nur für raumübergreifende Reisen maxOps erhöhen, lokal auf 2000 lassen!
    let isCrossRoom = false;
    if (target && target.roomName && target.roomName !== this.room.name) isCrossRoom = true;
    if (target && target.pos && target.pos.roomName !== this.room.name) isCrossRoom = true;
    if (!opts.maxOps) opts.maxOps = isCrossRoom ? 8000 : 2000;

    const creep = this;

    opts.costCallback = function(roomName, costMatrix) {
        const customMatrix = userCallback && userCallback(roomName, costMatrix);
        const matrix = customMatrix || costMatrix;
        let blocked = rooms.BLACKLIST && rooms.BLACKLIST.includes(roomName);

        // Scouts, pioneers and reservers avoid known hostile rooms while travelling.
        if (!blocked && creep.memory &&
            (creep.memory.role === 'scout' || creep.memory.role === 'pioneer' ||
                creep.memory.role === 'claimer') &&
            roomName !== creep.room.name) {
            blocked = survival.isRoomDangerous(roomName);
        }
        if (blocked && roomName !== creep.room.name) {
            for (let x = 0; x < 50; x++) {
                for (let y = 0; y < 50; y++) matrix.set(x, y, 255);
            }
        }
        return matrix;
    };
    
    return numericTarget ? originalMoveTo.call(this, target, optsOrY, opts) :
        originalMoveTo.call(this, target, opts);
};


// --- GLOBAL CONSOLE COMMANDS ---
global.intel = function() {
    if (!Memory.inventory || !Memory.inventory.rooms) return "Keine Inventar-Daten gefunden.";
    let intel = Memory.inventory.rooms;
    console.log(`--- SCOS SCOUT INTEL ---`);
    Object.keys(intel).forEach(r => {
        let d = intel[r];
        let owner = d.my ? 'ME' : (d.owner || d.reservation || 'None');
        let danger = '';
        if (d.dangerUntil && Game.time < d.dangerUntil) {
            danger = ` | ⚠️ DANGER (${d.dangerUntil - Game.time}t)`;
        } else if (d.hostileTowers > 0 && !d.my) {
            danger = ` | 🏰 ENEMY BASE`;
        }
        console.log(`🌍 [${r}] | 👑 Owner: ${owner} | ⚡ Src: ${d.sources} | 💎 ${d.mineralType || '-'}:${d.mineralAmount} | 👾 ${d.hostileCreeps || 0} (${(d.hostileOwners || []).join(',') || '-'}) / cores:${d.invaderCores || 0} | ⏱️ Scan: ${Game.time - d.lastUpdated}t ago${danger}`);
    });
    return "Intel report generated.";
};

global.expansionCandidates = function(limit = 20) {
    const empire = Memory.empire || {};
    const list = (empire.candidates || []).slice(0, Math.max(0, Math.min(50, limit)));
    console.log(`--- EXPANSION CANDIDATES (scanned at ${empire.candidatesUpdated || 'never'}) ---`);
    list.forEach(c => console.log(`${c.room} | ${c.eligible ? 'READY' : c.reasons.join(',')} | score:${c.score === null ? '-' : c.score} | route:${c.distance === null ? '-' : c.distance} | sources:${c.sources} | mineral:${c.mineralType || '-'} | owner:${c.owner || '-'} | threats:${(c.hostileOwners || []).join(',') || '-'} / cores:${c.invaderCores}`));
    return `${list.length} candidates listed; current target: ${empire.targetRoom || 'none'}`;
};

global.expansionStatus = function() {
    return JSON.stringify(expander.getStatus());
};

global.spawnExitStatus = function(spawnName) {
    const spawn = Game.spawns[spawnName];
    if (!spawn) return JSON.stringify({ spawn: spawnName, error: 'notFound' });
    const terrain = Game.map.getRoomTerrain(spawn.room.name);
    const exits = [];
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            if (!dx && !dy) continue;
            const x = spawn.pos.x + dx, y = spawn.pos.y + dy;
            const wall = x < 0 || x > 49 || y < 0 || y > 49 ||
                terrain.get(x, y) === TERRAIN_MASK_WALL;
            const structures = spawn.room.lookForAt(LOOK_STRUCTURES, x, y)
                .filter(s => OBSTACLE_OBJECT_TYPES.includes(s.structureType))
                .map(s => ({ id: s.id, type: s.structureType }));
            const sites = spawn.room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y)
                .filter(s => OBSTACLE_OBJECT_TYPES.includes(s.structureType))
                .map(s => ({ id: s.id, type: s.structureType }));
            const creeps = spawn.room.lookForAt(LOOK_CREEPS, x, y).map(c => c.name);
            exits.push({ x, y, wall, structures, sites, creeps,
                free: !wall && structures.length === 0 && sites.length === 0 && creeps.length === 0 });
        }
    }
    const repairOptions = exits.filter(exit => !exit.wall &&
        exit.structures.length === 1 && exit.sites.length === 0).map(exit => {
        let outwardOpen = 0;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const x = exit.x + dx, y = exit.y + dy;
                if (x < 0 || x > 49 || y < 0 || y > 49 ||
                    Math.max(Math.abs(x - spawn.pos.x), Math.abs(y - spawn.pos.y)) <= 1 ||
                    terrain.get(x, y) === TERRAIN_MASK_WALL) continue;
                if (spawn.room.lookForAt(LOOK_STRUCTURES, x, y).some(s =>
                    OBSTACLE_OBJECT_TYPES.includes(s.structureType)) ||
                    spawn.room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y).some(s =>
                        OBSTACLE_OBJECT_TYPES.includes(s.structureType))) continue;
                outwardOpen++;
            }
        }
        return { x: exit.x, y: exit.y, structure: exit.structures[0], outwardOpen };
    }).sort((a, b) => Number(b.structure.type === STRUCTURE_EXTENSION) -
        Number(a.structure.type === STRUCTURE_EXTENSION) || b.outwardOpen - a.outwardOpen);
    return JSON.stringify({ spawn: spawnName, room: spawn.room.name,
        x: spawn.pos.x, y: spawn.pos.y,
        spawning: spawn.spawning ? { name: spawn.spawning.name,
            remaining: spawn.spawning.remainingTime } : null,
        permanentOpen: exits.filter(exit => !exit.wall &&
            exit.structures.length === 0 && exit.sites.length === 0).length,
        freeNow: exits.filter(exit => exit.free).length, exits, repairOptions });
};

global.bootstrapStatus = function(roomName) {
    const room = Game.rooms[roomName];
    const spawnSites = room ? room.find(FIND_CONSTRUCTION_SITES, {
        filter: site => site.structureType === STRUCTURE_SPAWN
    }) : [];
    return JSON.stringify({ room: roomName, visible: !!room,
        owned: !!(room && room.controller && room.controller.my),
        spawns: room ? room.find(FIND_MY_SPAWNS).length : null,
        spawnSites: spawnSites.map(site => ({ x: site.pos.x, y: site.pos.y,
            progress: site.progress, total: site.progressTotal })),
        workers: Object.values(Game.creeps).filter(creep =>
            (creep.memory.targetRoom === roomName || creep.memory.workRoom === roomName) &&
            (creep.memory.role === 'pioneer' || creep.memory.role === 'builder'))
            .map(creep => ({ name: creep.name, role: creep.memory.role,
                room: creep.room.name, x: creep.pos.x, y: creep.pos.y,
                state: creep.memory.state || null, ttl: creep.ticksToLive || null,
                energy: creep.store[RESOURCE_ENERGY] || 0 })) });
};

global.outpostStatus = function(roomName) {
    const config = rooms.registry && rooms.registry[roomName];
    const assignment = Memory.remoteRooms && Memory.remoteRooms[roomName];
    const intel = Memory.inventory && Memory.inventory.rooms && Memory.inventory.rooms[roomName];
    const visible = Game.rooms[roomName];
    const mineral = visible && visible.find(FIND_MINERALS)[0];
    const actualType = mineral ? mineral.mineralType : intel && intel.mineralType;
    const controller = visible && visible.controller;
    const reservation = controller && controller.reservation;
    const extractor = visible ? visible.find(FIND_STRUCTURES, {
        filter: s => s.structureType === STRUCTURE_EXTRACTOR
    }).length > 0 : !!(intel && intel.extractors);
    const owned = !!(visible && visible.controller && visible.controller.my || intel && intel.my);
    const rcl = visible && visible.controller ? visible.controller.level : intel && intel.rcl || 0;
    const mineralReady = owned && rcl >= 6 && !!extractor &&
        (mineral ? mineral.mineralAmount : intel && intel.mineralAmount) > 0;
    const workers = Object.values(Game.creeps).filter(c => c.memory.targetRoom === roomName ||
        c.memory.workRoom === roomName);
    return JSON.stringify({ room: roomName, base: assignment && assignment.base || config && config.base,
        rcl, sourceCount: visible ? visible.find(FIND_SOURCES).length :
            intel && intel.sources || null,
        energyMiners: assignment && assignment.miners || 0,
        energyHaulers: assignment && assignment.haulers || 0,
        owner: controller ? controller.owner && controller.owner.username || null :
            intel && intel.owner || null,
        reservation: controller ? reservation && reservation.username || null :
            intel && intel.reservation || null,
        reservationRemaining: reservation ? reservation.ticksToEnd :
            intel && Math.max(0, (intel.reservationTicks || 0) -
                (Game.time - intel.lastUpdated)) || 0,
        controllerPos: controller ? { x: controller.pos.x, y: controller.pos.y } : null,
        intelAge: intel ? Game.time - intel.lastUpdated : null,
        expectedMineral: config && config.expectedMineral || null,
        actualMineral: actualType || null, mineralAmount: mineral ? mineral.mineralAmount :
            intel && intel.mineralAmount || 0, extractor, mineralReady,
        mineralBlocker: !actualType ? 'needsScout' :
            config && config.expectedMineral && actualType !== config.expectedMineral ? 'wrongMineral' :
            (!owned || rcl < 6) ? 'requiresOwnedRcl6' : !extractor ? 'noExtractor' :
            !mineralReady ? 'depleted' : null,
        sources: visible ? visible.find(FIND_SOURCES).map(source => {
            const containers = source.pos.findInRange(FIND_STRUCTURES, 1, {
                filter: s => s.structureType === STRUCTURE_CONTAINER
            });
            const sites = source.pos.findInRange(FIND_CONSTRUCTION_SITES, 1, {
                filter: s => s.structureType === STRUCTURE_CONTAINER
            });
            return { id: source.id, energy: source.energy,
                x: source.pos.x, y: source.pos.y,
                containerEnergy: containers.reduce((sum, s) =>
                    sum + (s.store[RESOURCE_ENERGY] || 0), 0),
                containerSites: sites.map(site => ({ x: site.pos.x, y: site.pos.y,
                    progress: site.progress, total: site.progressTotal })) };
        }) : null,
        workers: workers.map(c => ({ name: c.name, role: c.memory.role,
            room: c.room.name, x: c.pos.x, y: c.pos.y,
            ttl: c.ticksToLive || null, energy: c.store[RESOURCE_ENERGY] || 0,
            sourceId: c.memory.sourceId || null,
            controllerRange: controller && c.room.name === roomName &&
                c.memory.role === 'claimer' ? c.pos.getRangeTo(controller) : null })) });
};

global.workStatus = function(roomName) {
    const workers = Object.values(Game.creeps).filter(c =>
        c.memory.workRoom === roomName || c.memory.targetRoom === roomName ||
        c.room.name === roomName);
    return JSON.stringify({ room: roomName, bucket: Game.cpu.bucket,
        cpuLimit: Game.cpu.limit, workers: workers.map(c => ({ name: c.name,
            role: c.memory.role, currentRoom: c.room.name,
            assignedRoom: c.memory.workRoom || c.memory.targetRoom || c.memory.homeRoom || null,
            ttl: c.ticksToLive || null, energy: c.store[RESOURCE_ENERGY] || 0,
            idleCount: c.memory.idleCount || 0,
            state: c.memory.state || (c.memory.upgrading ? 'upgrading' :
                c.memory.working ? 'working' : c.memory.mining ? 'mining' : 'gathering'),
            lastIdleTick: c.memory.lastIdleTick || null,
            recycle: !!c.memory.recycle, target: c.memory.unreachableTargetId || null,
            lastError: c.memory.lastChemistError || null })) });
};

global.harvestStatus = function(roomName) {
    const room = Game.rooms[roomName];
    if (!room) return `No visible room: ${roomName}`;
    const plans = harvesting.getLocalPlans(room);
    const workers = Object.values(Game.creeps).filter(c =>
        (c.memory.role === 'harvester' || c.memory.role === 'remoteMiner') &&
        c.memory.targetRoom === roomName && !c.memory.recycle);
    return JSON.stringify({ room: roomName, owned: !!(room.controller && room.controller.my),
        energy: room.energyAvailable, capacity: room.energyCapacityAvailable,
        sources: room.find(FIND_SOURCES).map(source => {
            const plan = plans.find(p => p.sourceId === source.id);
            return { id: source.id, energy: source.energy, capacity: source.energyCapacity,
                regeneration: source.ticksToRegeneration, slots: plan.slots,
                adjacentBuffer: plan.buffered, desiredLocal: plan.desired,
                workers: workers.filter(c => c.memory.targetSourceId === source.id ||
                    c.memory.sourceId === source.id).map(c => `${c.memory.role}:${c.name}`) };
        }) });
};

global.industryStatus = function(roomName) {
    const room = Game.rooms[roomName];
    if (!room || !room.controller || !room.controller.my) return `No owned visible room: ${roomName}`;
    const production = require('utils.production');
    const layout = production.getLabLayout(room);
    const reaction = production.getReaction(room, layout);
    const factory = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
    const job = production.getFactoryJob(room, factory);
    const chemists = Object.values(Game.creeps).filter(c => c.memory.role === 'chemist' && c.memory.workRoom === roomName);
    const reagents = reaction ? reaction.map(r => `${r}:${production.stock(room, r)}`) : [];
    const allLabs = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_LAB });
    const labSites = room.find(FIND_CONSTRUCTION_SITES, { filter: s => s.structureType === STRUCTURE_LAB }).length;
    const labState = allLabs.map(lab => ({
        id: lab.id, role: layout && lab.id === layout.first.id ? 'input1' :
            layout && lab.id === layout.second.id ? 'input2' :
            layout && layout.outputs.some(output => output.id === lab.id) ? 'output' : 'unused',
        energy: lab.store[RESOURCE_ENERGY] || 0,
        mineral: lab.mineralType || null,
        amount: lab.mineralType ? lab.store[lab.mineralType] || 0 : 0
    }));
    const waits = [];
    if (Game.cpu.bucket < 2000) waits.push('cpuRecovery');
    if (reaction && layout) {
        for (let i = 0; i < 2; i++) {
            if (production.stock(room, reaction[i]) +
                (i === 0 ? layout.first : layout.second).store.getUsedCapacity(reaction[i]) < 5) {
                waits.push(`missing:${reaction[i]}`);
            }
        }
        if (labState.some(l => l.role !== 'unused' && l.energy === 0)) waits.push('emptyLabEnergy');
        if (production.stock(room, RESOURCE_ENERGY) <= 10000) waits.push('lowEnergyStock');
    }
    const components = job ? Object.keys(job.components).map(r =>
        `${r}:${factory.store[r] || 0}/${job.components[r]} (reserve ${production.stock(room, r)})`) : [];
    const chemistState = chemists.map(c => ({ name: c.name, room: c.room.name,
        x: c.pos.x, y: c.pos.y, cargo: Object.keys(c.store).reduce((cargo, r) => {
            if (c.store[r] > 0) cargo[r] = c.store[r];
            return cargo;
        }, {}),
        deliveryTarget: c.memory.deliveryTarget || null,
        idleCount: c.memory.idleCount || 0, lastError: c.memory.lastChemistError || null,
        recycle: !!c.memory.recycle }));
    return JSON.stringify({ room: roomName, autoIndustry: room.memory.autoIndustry !== false,
        chemists: chemists.length, labsReady: !!layout, reaction, reagents,
        labsBuilt: allLabs.length, labSites,
        labLimit: CONTROLLER_STRUCTURES[STRUCTURE_LAB][room.controller.level] || 0,
        labState, chemistState, waits, factory: !!factory, factoryJob: job && job.produce, components });
};

global.infrastructureStatus = function(roomName) {
    const reports = Object.values(Game.rooms).filter(room => room.controller && room.controller.my &&
        (!roomName || room.name === roomName)).map(room => {
        const structures = room.find(FIND_MY_STRUCTURES);
        const sites = room.find(FIND_CONSTRUCTION_SITES);
        const spawns = room.find(FIND_MY_SPAWNS);
        const nuker = structures.find(s => s.structureType === STRUCTURE_NUKER);
        return {
            room: room.name, rcl: room.controller.level,
            spawns: spawns.map(s => ({ name: s.name, busy: !!s.spawning })),
            spawnLimit: CONTROLLER_STRUCTURES[STRUCTURE_SPAWN][room.controller.level] || 0,
            spawnSites: sites.filter(s => s.structureType === STRUCTURE_SPAWN).length,
            labs: structures.filter(s => s.structureType === STRUCTURE_LAB).length,
            factory: structures.some(s => s.structureType === STRUCTURE_FACTORY),
            terminal: room.terminal ? { energy: room.terminal.store[RESOURCE_ENERGY] || 0,
                cooldown: room.terminal.cooldown } : null,
            powerSpawn: production.getPowerSpawnStatus(room),
            observer: structures.some(s => s.structureType === STRUCTURE_OBSERVER),
            observing: room.memory.observerPending && room.memory.observerPending.room || null,
            nuker: nuker ? { energy: nuker.store[RESOURCE_ENERGY] || 0,
                ghodium: nuker.store[RESOURCE_GHODIUM] || 0,
                cooldown: nuker.cooldown, arming: room.memory.armNuker === true } : null
        };
    });
    return JSON.stringify(reports);
};

function shouldSkipForCpu() {
    // Hysteresis prevents a full tick at 50 from draining the bucket again.
    if (Game.cpu.bucket < 50) Memory.scosCriticalCpuRecovery = true;
    if (!Memory.scosCriticalCpuRecovery) return false;
    if (Game.cpu.bucket >= 300) {
        delete Memory.scosCriticalCpuRecovery;
        return false;
    }
    if (Game.time % 20 === 0) {
        console.log(`⚠️ CRITICAL CPU BUCKET (${Game.cpu.bucket}). Pausing until 300.`);
    }
    return true;
}

module.exports.shouldSkipForCpu = shouldSkipForCpu;

module.exports.loop = function () {
    if (shouldSkipForCpu()) return;

    // --- AUTO-EXPANSION TARGET OVERRIDE ---
    if (Memory.empire && Memory.empire.targetRoom) {
        rooms.TARGET = Memory.empire.targetRoom;
    }

    // Observer vision arrives one tick later and must be captured before the
    // periodic inventory scan can skip this tick.
    if (Game.cpu.bucket >= 2000) {
        for (const room of Object.values(Game.rooms)) {
            if (room.controller && room.controller.my) observerLogic.run(room);
        }
    }

    // --- INVENTORY SCAN ---
    inventory.run();
    expander.run();

    // --- ACTIVE REGISTRY (Topology) ---
    var activeRegistry = {}; 
    if (rooms.registry) {
        for (let rn in rooms.registry) activeRegistry[rn] = rooms.registry[rn];
    }
    if (Memory.inventory && Memory.inventory.rooms) {
        Object.keys(Memory.inventory.rooms).forEach(rn => {
            if (Memory.inventory.rooms[rn].my) {
                if (!activeRegistry[rn]) activeRegistry[rn] = { type: 'CORE' };
                else activeRegistry[rn].type = 'CORE'; 
            }
        });
    }
    if (Memory.empire && Memory.empire.targetRoom && !activeRegistry[Memory.empire.targetRoom]) {
        activeRegistry[Memory.empire.targetRoom] = { type: 'CORE' };
    }

    // --- PASS 2: INFRASTRUCTURE ---
    Object.keys(activeRegistry).forEach(roomName => {
        const room = Game.rooms[roomName];
        if (room) {
            const towers = room.find(FIND_MY_STRUCTURES, {filter: {structureType: STRUCTURE_TOWER}});
            towers.forEach(t => {
                try { towerLogic.run(t); } catch (e) { logger.log('Tower Error: ' + e, 'error'); }
            });
            try { linkLogic.run(room); } catch (e) { logger.log('Link Error: ' + e, 'error'); }
            try { labLogic.run(room); } catch (e) { logger.log('Lab Error: ' + e, 'error'); }
            const factory = room.find(FIND_MY_STRUCTURES, {filter: {structureType: STRUCTURE_FACTORY}})[0];
            if (factory) {
                try { factoryLogic.run(factory); } catch (e) { logger.log('Factory Error: ' + e, 'error'); }
            }
            const powerSpawn = room.find(FIND_MY_STRUCTURES, {filter: {structureType: STRUCTURE_POWER_SPAWN}})[0];
            if (powerSpawn) {
                try { powerSpawnLogic.run(powerSpawn); } catch (e) { logger.log('Power Spawn Error: ' + e, 'error'); }
            }
        }
    });

    // --- PASS 3: BOARDROOM (Modular Colony Architecture) ---
    // Ersetzt den alten core.spawner komplett
    myBoardroom.run();

    // --- PASS 4: CREEP EXECUTION & LIFECYCLE ---
    // Bereinigung von toten Creeps
    for (let name in Memory.creeps) {
        if (!Game.creeps[name]) delete Memory.creeps[name];
    }

    let recyclingCount = 0;
    const recoveringCpu = Game.cpu.bucket < 2000;
    const recoveryGroups = {};
    if (recoveringCpu) {
        for (const creep of Object.values(Game.creeps)) {
            const role = creep.memory.role;
            const assigned = creep.memory.workRoom || creep.memory.targetRoom || creep.room.name;
            const room = Game.rooms[assigned];
            const limited = role === 'repairer' || role === 'chemist' ||
                role === 'builder' && room && room.controller && room.controller.level >= 4 ||
                role === 'upgrader' && room && room.controller && room.controller.level === 8;
            if (!limited || creep.memory.recycle) continue;
            const key = `${role}:${assigned}`;
            if (!recoveryGroups[key]) recoveryGroups[key] = [];
            recoveryGroups[key].push(creep.name);
        }
        for (const key in recoveryGroups) recoveryGroups[key].sort();
    }
    // Creep-Rollen ausführen
    for (const name in Game.creeps) {
        const creep = Game.creeps[name];
        if (creep.memory.recycle) {
            recyclingCount++;
            utils.handleRecycle(creep); // Ruft die globale Recycling-Logik auf
            continue;
        }
        if (recoveringCpu) {
            const assigned = creep.memory.workRoom || creep.memory.targetRoom || creep.room.name;
            const group = recoveryGroups[`${creep.memory.role}:${assigned}`];
            if (['mineralMiner', 'janitor', 'scavenger'].includes(creep.memory.role) ||
                creep.memory.role === 'scout' && Game.time % 5 !== 0 ||
                group && group[Game.time % group.length] !== name) continue;
        }
        if (Game.cpu.bucket >= 2000 && creep.room) creep.room.visual.text(creep.memory.role, creep.pos.x, creep.pos.y + 0.4, { font: 0.3, color: '#a2b9d1', opacity: 0.8 });
        utils.runCreep(creep);
    }
    const reportTick = Game.time % 20 === 0;
    const auditTick = Game.time % TACTICAL_AUDIT_INTERVAL === 0 ||
        Game.time % STRATEGIC_AUDIT_INTERVAL === 0;
    const mcaData = reportTick || auditTick ? myBoardroom.getHUDData() : null;

    if (reportTick) logger.report({
        recycling: recyclingCount,
        cpu: Game.cpu.getUsed(),
        cpuLimit: Game.cpu.limit,
        bucket: Game.cpu.bucket,
        credits: Game.market ? Game.market.credits : 0,
        earned: Memory.market ? Memory.market.earned : 0,
        pop: Object.keys(Game.creeps).length,
        cap: 60, // Temporärer Fallback (Hard Pop Cap)
        queue: mcaData.queue,
        deadlocks: mcaData.deadlocks,
        rooms: mcaData.rooms,
        defense: mcaData.defense,
        expansion: Game.time % 20 === 0 ? expander.getStatus() : null,
        powerSpawns: Game.time % 20 === 0 ? Object.values(Game.rooms)
            .filter(room => room.controller && room.controller.my)
            .map(room => ({ room: room.name, status: production.getPowerSpawnStatus(room) }))
            .filter(entry => entry.status) : null,
    });

    // --- PASS 5: AUDIT SNAPSHOTS (Tactical + Strategic) ---
    // Rekonstruiere roomThreats für die Audit-Funktion aus den MCA-Daten
    const roomThreats = {};
    if (mcaData && mcaData.defense && mcaData.defense.alerts) {
        mcaData.defense.alerts.forEach(alert => {
            roomThreats[alert.room] = alert.threat;
        });
    }

    const allSpawns = Object.values(Game.spawns);
    function getBufferedEnergy(room) {
        if (!room) return 0;
        return _.sum(
            room.find(FIND_STRUCTURES, {
                filter: s =>
                    s.store &&
                    (s.structureType === STRUCTURE_STORAGE ||
                        s.structureType === STRUCTURE_CONTAINER ||
                        s.structureType === STRUCTURE_LINK)
            }),
            s => s.store[RESOURCE_ENERGY] || 0
        );
    }

    function getLowRampartCount(room, floor) {
        if (!room) return 0;
        return room.find(FIND_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_RAMPART && s.hits < floor
        }).length;
    }

    function buildAuditSnapshot(tick) {
        const trackedRooms = [rooms.HOME, rooms.TARGET, rooms.EXPANSION];
        const roomSnapshots = trackedRooms.map(roomName => {
            const room = Game.rooms[roomName];
            const creepsInRoom = _.filter(Game.creeps, c => c.room.name === roomName);
            const rolePop = _.countBy(creepsInRoom, c => c.memory.role || 'unknown');
            return {
                name: roomName,
                visible: !!room,
                energyAvailable: room ? room.energyAvailable : 0,
                energyCapacity: room ? room.energyCapacityAvailable : 0,
                bufferedEnergy: getBufferedEnergy(room),
                hostiles: roomThreats[roomName] || 0,
                lowRamparts: getLowRampartCount(room, 50000),
                rolePopulation: rolePop
            };
        });

        return {
            tick: tick,
            totalBufferedEnergy: _.sum(roomSnapshots, r => r.bufferedEnergy || 0),
            totalHostiles: _.sum(roomSnapshots, r => r.hostiles || 0),
            spawnBusy: _.filter(allSpawns, s => s.spawning).length,
            spawnTotal: allSpawns.length,
            population: Object.keys(Game.creeps).length,
            rooms: roomSnapshots
        };
    }

    if (!Memory.audit) Memory.audit = {};
    if (!Memory.audit.tactical) Memory.audit.tactical = [];
    if (!Memory.audit.strategic) Memory.audit.strategic = [];

    if (Game.time % TACTICAL_AUDIT_INTERVAL === 0) {
        const tacticalSnapshot = buildAuditSnapshot(Game.time);
        Memory.audit.tactical.push(tacticalSnapshot);
        if (Memory.audit.tactical.length > AUDIT_RETENTION_TACTICAL) {
            Memory.audit.tactical = Memory.audit.tactical.slice(-AUDIT_RETENTION_TACTICAL);
        }
        logger.auditTactical(tacticalSnapshot);
    }

    if (Game.time % STRATEGIC_AUDIT_INTERVAL === 0) {
        const strategicSnapshot = buildAuditSnapshot(Game.time);
        Memory.audit.strategic.push(strategicSnapshot);
        if (Memory.audit.strategic.length > AUDIT_RETENTION_STRATEGIC) {
            Memory.audit.strategic = Memory.audit.strategic.slice(-AUDIT_RETENTION_STRATEGIC);
        }
        logger.auditStrategic(strategicSnapshot);
    }

    // --- PASS 6: PIXEL GENERATION (Market/CPU) ---
    if (Game.cpu.bucket === 10000 && Game.cpu.generatePixel) {
        Game.cpu.generatePixel();
        logger.log('💎 Pixel generated! (10,000 Bucket converted)', 'success');
    }

    // --- PASS 7: MARKET (Auto-Sell) ---
    if (Game.cpu.bucket >= 2000) market.run();

    // --- PASS 8: AUTOMATED BASE PLANNING ---
    if (Game.cpu.bucket >= 300 && Game.time % 199 === 0) {
        Object.values(Game.rooms).filter(r => r.controller && r.controller.my)
            .some(r => harvesting.planSourceBuffer(r));
    }
    // Alle 1001 Ticks prüfen. Verhindert CPU-Spikes und Kollisionen mit anderen Events.
    if (Game.cpu.bucket >= 2000 && Game.time % 1001 === 0) {
        Object.values(Game.rooms)
            .filter(r => r.controller && r.controller.my)
            .forEach(r => planner.run(r));
    }
};
