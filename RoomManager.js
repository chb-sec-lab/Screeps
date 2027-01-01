/**
 * RoomManager.js
 * Kümmert sich um lokale Infrastruktur, Spawning-Queues und den "Janitor" (Wartung).
 */
const utils = require('utils');
const roomsConfig = require('config.rooms');
const rolesConfig = require('config.roles');
const production = require('utils.production');
const harvesting = require('utils.harvesting');
const planner = require('utils.planner');

class RoomManager {
    constructor(roomName) {
        this.roomName = roomName;
        this.spawnQueue = [];
    }

    evaluateNeeds() {
        this.spawnQueue = []; // Warteschlange jeden Tick leeren (Just-In-Time)
        
        this.evaluateEconomyAndCull();
        this.runJanitor();
        if (Game.cpu.bucket >= 2000 && Game.time % 200 === 0) this.planCoreLinks();
    }

    evaluateEconomyAndCull() {
        const room = Game.rooms[this.roomName];
        if (!room || !room.controller || !room.controller.my) return;

        const rcl = room.controller.level;
        const inv = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms[this.roomName] : null;
        const config = roomsConfig.registry ? roomsConfig.registry[this.roomName] : {};

        // --- 1. EVOLUTION PROTOCOL (Phasen berechnen) ---
        let b = 0, u = 0, r = 0, h = 0, s = 0, phaseName = 'Unknown';
        if (inv) {
            const sites = inv.constructionSites, drops = inv.droppedEnergy;
            if (rcl <= 2) {
                const noSp = inv.spawns === 0;
                b = sites > 0 ? (sites > 5 ? 3 : 2) : (noSp ? 1 : 0);
                u = sites > 0 ? 1 : 2;
                // OPTIMIZATION: Haulers are only useful if containers exist.
                if (inv.containers > 0) { h = 1; phaseName = 'Phase 1 (Logistics)'; }
                else { h = 0; phaseName = noSp ? 'Bootstrap (No Spawn)' : 'Phase 1 (Pioneers)'; }
            } else if (rcl === 3) {
                b = sites > 0 ? (sites > 5 ? 3 : 2) : 0; u = sites > 0 ? 1 : 3; r = 1; h = 2; s = drops > 1 ? 1 : 0; phaseName = 'Phase 2 (Basic Infra)';
            } else {
                // OPTIMIZATION: At RCL 8, only one upgrader is needed to prevent decay.
                // OPTIMIZATION: Increased hauler baseline to 2 for better high-RCL logistics.
                b = sites > 0 ? (sites > 5 ? 3 : 2) : 0;
                u = (rcl === 8) ? 1 : (sites > 0 ? 1 : 2);
                r = 1;
                h = 2;
                s = drops > 1 ? 1 : 0;
                phaseName = (rcl === 8) ? 'Phase 4 (Maintenance)' : 'Phase 3 (Empire)';
            }
            
            // Self-Healing Logistics
            if (inv.my) {
                if (inv.overflowingContainers > 0) h += inv.overflowingContainers;
                if (inv.droppedEnergy > 3) s += 1;
            }
        }

        // Legacy-Overrides aus config.rooms.js respektieren
        if (config) {
            if (config.builders !== undefined) b = config.builders;
            if (config.upgraders !== undefined) u = config.upgraders;
            if (config.repairers !== undefined) r = config.repairers;
            if (config.haulers !== undefined) h = config.haulers;
            if (config.scavengers !== undefined) s = config.scavengers;
            if (config.maxBuilders !== undefined) b = Math.min(b, config.maxBuilders);
            if (config.maxHaulers !== undefined) h = Math.min(h, config.maxHaulers);
        }

        // Daten für das Boardroom-HUD sichern
        if (inv) inv._activeQuotas = { name: phaseName, builder: b, upgrader: u, repairer: r, hauler: h, scav: s };

        // --- 2. WARTESCHLANGE FÜLLEN ---
        const count = (role, memoryKey, minTtl = 0) => {
            const live = _.filter(Game.creeps, c => c.memory.role === role &&
                c.memory[memoryKey] === this.roomName && !c.memory.recycle &&
                (c.spawning || !c.ticksToLive || c.ticksToLive > minTtl)).length;
            const queued = this.spawnQueue.filter(q => q.role === role && q.memory[memoryKey] === this.roomName).length;
            return live + queued;
        };
        const requestMissing = (role, memoryKey, desired, memory, priority, minTtl = 0) => {
            const missing = Math.min(3, Math.max(0, desired - count(role, memoryKey, minTtl)));
            for (let i = 0; i < missing; i++) this.queueSpawn(role, memory, priority);
        };

        // A source with a reachable adjacent buffer needs one strong worker;
        // a source without one gets a second worker, up to its walkable slots.
        const sourcePlans = harvesting.getLocalPlans(room);
        let maxHarvesters = sourcePlans.reduce((total, plan) => total + plan.desired, 0);
        if (config && config.harvesters !== undefined) maxHarvesters = config.harvesters;
        else if (rolesConfig.COUNTS.harvester !== undefined) maxHarvesters = rolesConfig.COUNTS.harvester;
        if (inv && inv._activeQuotas) inv._activeQuotas.harvester = maxHarvesters;

        const activeHarvesters = _.filter(Game.creeps, c => c.memory.role === 'harvester' &&
            c.memory.targetRoom === this.roomName && !c.memory.recycle);
        const assigned = {};
        for (const plan of sourcePlans) assigned[plan.sourceId] = 0;
        for (const creep of activeHarvesters) {
            if (assigned[creep.memory.targetSourceId] !== undefined) {
                assigned[creep.memory.targetSourceId]++;
            }
        }
        const missingHarvesters = Math.min(3, Math.max(0, maxHarvesters - activeHarvesters.length));
        for (let i = 0; i < missingHarvesters; i++) {
            const plan = sourcePlans.filter(p => assigned[p.sourceId] < p.desired)
                .sort((a, b) => assigned[a.sourceId] / a.desired -
                    assigned[b.sourceId] / b.desired || a.sourceId.localeCompare(b.sourceId))[0];
            const memory = { targetRoom: this.roomName };
            if (plan) {
                memory.targetSourceId = plan.sourceId;
                memory.harvestMode = plan.harvestMode;
                assigned[plan.sourceId]++;
            }
            this.queueSpawn('harvester', memory, 10);
        }
        requestMissing('hauler', 'workRoom', h, { workRoom: this.roomName }, 20);
        requestMissing('upgrader', 'targetRoom', 1, { targetRoom: this.roomName }, 22); // Anti-Downgrade
        const spawnlessBootstrap = rcl <= 2 && room.find(FIND_MY_SPAWNS).length === 0;
        requestMissing('builder', 'workRoom', b, { workRoom: this.roomName },
            spawnlessBootstrap ? 15 : 30, spawnlessBootstrap ? 150 : 0);
        requestMissing('upgrader', 'targetRoom', u, { targetRoom: this.roomName }, 40);
        requestMissing('repairer', 'workRoom', r, { workRoom: this.roomName }, 50);
        requestMissing('scavenger', 'workRoom', s, { workRoom: this.roomName }, 60);

        // --- Advanced Economy (RCL 6+) ---
        if (rcl >= 6) {
            if (inv && inv.extractors > 0 && inv.mineralAmount > 0 && count('mineralMiner', 'workRoom') < 1) {
                this.queueSpawn('mineralMiner', { workRoom: this.roomName }, 80);
            }
            if (production.hasWork(room) && count('chemist', 'workRoom') < 1) {
                this.queueSpawn('chemist', { workRoom: this.roomName }, 85);
            }
        }

        // --- 3. CULL SURPLUS (Überschuss recyceln) ---
        this.cullSurplus('harvester', 'targetRoom', maxHarvesters);
        this.cullSurplus('hauler', 'workRoom', h);
        this.cullSurplus('builder', 'workRoom', b);
        this.cullSurplus('upgrader', 'targetRoom', u);
        this.cullSurplus('repairer', 'workRoom', r);
        this.cullSurplus('scavenger', 'workRoom', s);
        // The pioneer owns the first-spawn mission and recycles itself once it is built.
    }

    cullSurplus(role, memoryKey, maxAllowed) {
        const creeps = _.filter(Game.creeps, c => c.memory.role === role && !c.memory.recycle && c.memory[memoryKey] === this.roomName);
        let liveActive = _.filter(creeps, c => !c.spawning);
        
        // Pre-Spawn Fix: Schreddere nicht sofort Creeps, die gerade erst ersetzt werden
        if (maxAllowed > 0) {
            liveActive = _.filter(liveActive, c => c.ticksToLive > 100); 
        }

        if (liveActive.length > maxAllowed) {
            const sorted = _.sortBy(liveActive, 'ticksToLive');
            for (let i = 0; i < (liveActive.length - maxAllowed); i++) { 
                sorted[i].memory.recycle = true; 
            }
        }
    }

    // Öffentliche API für andere Manager, um Creeps anzufordern
    queueSpawn(role, memory, priority = 50) {
        this.spawnQueue.push({ role, memory, priority });
    }

    runJanitor() {
        const inv = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms[this.roomName] : null;
        const room = Game.rooms[this.roomName];
        if (!inv || !room || inv.rcl < 3) return;

        // Fordere einen Janitor an, wenn Straßen oder Container verfallen
        const decayingRoads = room.find(FIND_STRUCTURES, { filter: s => s.structureType === STRUCTURE_ROAD && s.hits < s.hitsMax * 0.5 }).length > 0;
        const decayingContainers = room.find(FIND_STRUCTURES, { filter: s => s.structureType === STRUCTURE_CONTAINER && s.hits < s.hitsMax * 0.8 }).length > 0;
        
        const currentJanitors = _.filter(Game.creeps, c => c.memory.role === 'janitor' && c.memory.office === this.roomName && !c.memory.recycle).length +
                                this.spawnQueue.filter(q => q.role === 'janitor' && q.memory.office === this.roomName).length;

        if ((decayingRoads || decayingContainers) && currentJanitors < 1) {
            this.queueSpawn('janitor', { office: this.roomName }, 70);
        }
    }

    planCoreLinks() {
        const room = Game.rooms[this.roomName];
        if (!room || !room.controller || !room.controller.my || room.controller.level < 5) return;

        const allowed = CONTROLLER_STRUCTURES[STRUCTURE_LINK][room.controller.level] || 0;
        const current = room.find(FIND_MY_STRUCTURES, {filter: s => s.structureType === STRUCTURE_LINK}).length +
                        room.find(FIND_CONSTRUCTION_SITES, {filter: s => s.structureType === STRUCTURE_LINK}).length;

        if (current >= allowed) return;

        let placed = current;

        // Prioritätenliste der Standorte: 1. Storage, 2. Quellen, 3. Controller
        const targets = [];
        if (room.storage) targets.push(room.storage);
        targets.push(...room.find(FIND_SOURCES));
        targets.push(room.controller);

        for (const target of targets) {
            if (placed >= allowed) break;

            const nearbyLinks = target.pos.findInRange(FIND_MY_STRUCTURES, 2, {filter: s => s.structureType === STRUCTURE_LINK});
            const nearbySites = target.pos.findInRange(FIND_CONSTRUCTION_SITES, 2, {filter: s => s.structureType === STRUCTURE_LINK});

            if (nearbyLinks.length === 0 && nearbySites.length === 0) {
                let spotFound = false;
                // Suche bevorzugt in exakt 2 Feldern Abstand (d=2), um Platz am Container zu lassen. Wenn blockiert, d=1.
                for (let d = 2; d >= 1 && !spotFound; d--) {
                    for (let dx = -d; dx <= d && !spotFound; dx++) {
                        for (let dy = -d; dy <= d && !spotFound; dy++) {
                            if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;

                            const x = target.pos.x + dx;
                            const y = target.pos.y + dy;
                            if (x < 1 || x > 48 || y < 1 || y > 48) continue;
                            if (planner.isReservedSpawnExit(room, x, y)) continue;
                            const pos = new RoomPosition(x, y, room.name);
                            const terrain = Game.map.getRoomTerrain(room.name).get(pos.x, pos.y);
                            if (terrain === TERRAIN_MASK_WALL) continue;

                            const hasBlockingStructure = pos.lookFor(LOOK_STRUCTURES).some(s => s.structureType !== STRUCTURE_ROAD);
                            const hasBlockingSite = pos.lookFor(LOOK_CONSTRUCTION_SITES).some(s => s.structureType !== STRUCTURE_ROAD);

                            if (!hasBlockingStructure && !hasBlockingSite) {
                                if (room.createConstructionSite(pos, STRUCTURE_LINK) === OK) {
                                    console.log(`[RoomManager] Planned Core-Link at ${pos} for target ${target.structureType || 'source'}`);
                                    placed++;
                                    spotFound = true;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

module.exports = RoomManager;
