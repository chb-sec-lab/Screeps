/**
 * Boardroom.js
 * Zentrale Steuerlogik ("Boardroom"). Verwaltet alle eigenen Räume als "Offices".
 * NEU: Beinhaltet die globale Spawning-Logik, um den nächstgelegenen, verfügbaren Spawn zu nutzen.
 */
const Office = require('Office');
const roomsConfig = require('config.rooms');
const rolesConfig = require('config.roles');
const survival = require('utils.survival');

class Boardroom {
    constructor() {
        this.offices = {};
        this.activeAlerts = [];
    }

    run() {
        // Use the configured outposts as defaults; persistent Memory overrides remain authoritative.
        if (!Memory.remoteRooms) {
            Memory.remoteRooms = {};
            for (const name in roomsConfig.registry) {
                const config = roomsConfig.registry[name];
                if (config.type === 'REMOTE') {
                    Memory.remoteRooms[name] = {
                        base: config.base,
                        miners: config.knownSources || 1,
                        haulers: (config.knownSources || 1) * 2
                    };
                }
            }
        }
        // W8N7 is an explicit current mission even if older Memory predates
        // its outpost entry. Keep any existing operator quota above the minimum.
        const w8n7 = roomsConfig.registry && roomsConfig.registry.W8N7;
        if (w8n7 && w8n7.type === 'REMOTE') {
            if (!Memory.remoteRooms.W8N7) Memory.remoteRooms.W8N7 = { base: w8n7.base };
            Memory.remoteRooms.W8N7.base = w8n7.base;
            Memory.remoteRooms.W8N7.miners = Math.max(1, Memory.remoteRooms.W8N7.miners || 0);
            Memory.remoteRooms.W8N7.haulers = Math.max(1, Memory.remoteRooms.W8N7.haulers || 0);
        }

        this.activeAlerts = [];
        let globalSpawnQueue = [];

        // Iteriere dynamisch über alle sichtbaren Räume (keine fest kodierten Raumnamen)
        for (let roomName in Game.rooms) {
            let room = Game.rooms[roomName];
            if (room.controller && room.controller.my) {
                if (!this.offices[roomName]) this.offices[roomName] = new Office(roomName);
                const officeResult = this.offices[roomName].run();
                if (officeResult.alerts && officeResult.alerts.length > 0) this.activeAlerts.push(...officeResult.alerts);
                if (officeResult.queue && officeResult.queue.length > 0) globalSpawnQueue.push(...officeResult.queue);
            }
        }

        // Keep one scout exploring so the expander receives fresh room intel.
        const scoutQuota = rolesConfig.COUNTS.scout || 0;
        const scouts = Object.values(Game.creeps).filter(c => c.memory.role === 'scout' && !c.memory.recycle).length;
        if (scouts < scoutQuota && Object.keys(Game.spawns).length > 0) {
            const origin = Object.values(Game.spawns)[0].room.name;
            globalSpawnQueue.push({ role: 'scout', memory: { targetRoom: origin }, priority: 75 });
        }

        // A pioneer claims the target and stays until the first spawn is complete.
        const targetRoomName = Memory.empire ? Memory.empire.targetRoom : null;
        if (targetRoomName) {
            const inv = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms[targetRoomName] : null;
            const target = Game.rooms[targetRoomName];
            const owned = target && target.controller && target.controller.my;
            const needsSpawn = owned && target.find(FIND_MY_SPAWNS).length === 0;
            const canClaim = !owned && inv && !inv.owner &&
                (!inv.reservation || inv.reservation === Object.values(Game.spawns)[0]?.owner.username) &&
                Game.time - inv.lastUpdated <= 20000 &&
                inv.hostileCreeps === 0 && inv.hostileTowers === 0 && !inv.invaderCores &&
                (!inv.dangerUntil || Game.time >= inv.dangerUntil) &&
                Object.values(Game.rooms).filter(r => r.controller && r.controller.my).length < Game.gcl.level;

            if (needsSpawn || canClaim) {
                const pioneers = _.filter(Game.creeps, c => c.memory.role === 'pioneer' &&
                    c.memory.targetRoom === targetRoomName && !c.memory.recycle);
                const queuedPioneer = globalSpawnQueue.some(req => req.role === 'pioneer' && req.memory.targetRoom === targetRoomName);
                // A spawnless colony must have a replacement before the last
                // builder expires; travel and spawn time can exceed its final TTL.
                const hasReadyPioneer = pioneers.some(c => c.spawning ||
                    !c.ticksToLive || c.ticksToLive > (needsSpawn ? 300 : 0));
                if (!hasReadyPioneer && pioneers.length < 2 && !queuedPioneer) {
                    globalSpawnQueue.push({ role: 'pioneer', memory: { targetRoom: targetRoomName, claimMode: 'claim' }, priority: 12 });
                }
            }
        }

        // --- GLOBAL SPAWNER LOGIC ---
        // Verarbeitet die gesammelten Anfragen und wählt den besten Spawn im ganzen Imperium.
        if (Game.cpu.bucket < 2000) {
            const essential = new Set(['harvester', 'hauler', 'pioneer', 'defender', 'builder']);
            const priorityOutposts = roomsConfig.LOW_CPU_OUTPOSTS || [];
            globalSpawnQueue = globalSpawnQueue.filter(req => essential.has(req.role) &&
                (req.role !== 'builder' || Game.rooms[req.memory.workRoom] &&
                    Game.rooms[req.memory.workRoom].controller &&
                    Game.rooms[req.memory.workRoom].controller.level < 4) ||
                ['claimer', 'remoteMiner', 'remoteHauler'].includes(req.role) &&
                    priorityOutposts.includes(req.memory.targetRoom) &&
                    (req.role === 'claimer' || Game.cpu.bucket >= 500) ||
                req.role === 'scout' && Game.cpu.bucket >= 500);
        }
        this.processGlobalSpawnQueue(globalSpawnQueue);
    }

    /**
     * Processes the aggregated spawn queue from all offices, finding the best spawn for each request.
     * @param {Array} queue - The combined, unsorted spawn queue.
     */
    processGlobalSpawnQueue(queue) {
        if (queue.length === 0) return;

        // 1. Sortiere die globale Warteschlange nach Priorität
        queue.sort((a, b) => a.priority - b.priority);

        // 2. Finde alle verfügbaren Spawns im Imperium
        const idleSpawns = Object.values(Game.spawns).filter(s => !s.spawning);
        if (idleSpawns.length === 0) return;
        const remainingEnergy = {};
        for (const spawn of idleSpawns) {
            remainingEnergy[spawn.room.name] = spawn.room.energyAvailable;
        }

        const utils = require('utils');
        // 3. Iteriere durch die Anfragen und finde den besten Spawn für jede
        for (const request of queue) {
            let bestSpawn = null;
            let minDistance = Infinity;

            const targetRoom = request.memory.targetRoom || request.memory.workRoom || request.memory.office;
            if (!targetRoom) continue; // Kann keinen Creep ohne Ziel spawnen

            // Finde den nächstgelegenen, freien Spawn, der genug Energie hat
            for (const spawn of idleSpawns) {
                const body = utils.getOptimalBody(request.role, remainingEnergy[spawn.room.name], request.memory);
                if (!body) continue; // Nicht genug Energie im Raum dieses Spawns

                let distance = Game.map.getRoomLinearDistance(spawn.room.name, targetRoom);
                if (request.role === 'pioneer' || request.role === 'claimer') {
                    const route = Game.map.findRoute(spawn.room.name, targetRoom, {
                        routeCallback(roomName) {
                            if (roomsConfig.BLACKLIST && roomsConfig.BLACKLIST.includes(roomName)) return Infinity;
                            const intel = Memory.inventory && Memory.inventory.rooms && Memory.inventory.rooms[roomName];
                            if (intel && ((intel.my && survival.isRoomDangerous(roomName)) ||
                                (intel.owner && !intel.my) ||
                                (intel.dangerUntil && Game.time < intel.dangerUntil && !intel.my) ||
                                (intel.hostileTowers > 0 && !intel.my) || intel.invaderCores > 0)) return Infinity;
                            return 1;
                        }
                    });
                    distance = Array.isArray(route) ? route.length : Infinity;
                }
                if (distance < minDistance) {
                    minDistance = distance;
                    bestSpawn = spawn;
                }
            }

            if (bestSpawn) {
                const body = utils.getOptimalBody(request.role, remainingEnergy[bestSpawn.room.name], request.memory);
                const name = rolesConfig.generateName(request.role);
                const spawnMemory = Object.assign({ role: request.role, office: bestSpawn.room.name }, request.memory);

                const result = bestSpawn.spawnCreep(body, name, { memory: spawnMemory });
                if (result === OK) {
                    remainingEnergy[bestSpawn.room.name] -= body.reduce((cost, part) =>
                        cost + BODYPART_COST[part], 0);
                    console.log(`[Boardroom] Global Spawn: ${bestSpawn.name} in ${bestSpawn.room.name} is spawning ${request.role} for ${targetRoom}.`);
                    _.pull(idleSpawns, bestSpawn); // Entferne den Spawn aus der Liste der freien Spawns für diesen Tick
                    if (idleSpawns.length === 0) return; // Alle Spawns sind jetzt beschäftigt
                }
            }
        }
    }

    getHUDData() {
        let allQueues = [];
        
        // 1. Globale Warteschlange aus allen lokalen Office-Queues zusammenbauen
        for (let roomName in this.offices) {
            const officeQueue = this.offices[roomName].roomManager.spawnQueue;
            if (officeQueue) allQueues.push(...officeQueue);
        }
        allQueues.sort((a, b) => a.priority - b.priority);
        const queuePreview = allQueues.map(req => `${req.role}@${req.memory.targetRoom || req.memory.workRoom || '?'}`).slice(0, 5);

        // 2. Raum-Berichte für das HUD generieren
        const roomReports = [];
        const inv = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms : {};
        
        // 1. Alle Creeps einmalig einer "Heimat"-Basis für die Zählung zuweisen.
        // Verhindert doppelte Zählungen und "verlorene" Creeps im HUD.
        const creepsByRoom = {};
        for (const name in Game.creeps) {
            const creep = Game.creeps[name];
            const mem = creep.memory;
            // Die primäre Zuweisung bestimmt, zu welchem Raum ein Creep "gehört".
            const assignedRoom = mem.workRoom || mem.targetRoom ||
                mem.office || mem.homeRoom || creep.room.name;
            if (!creepsByRoom[assignedRoom]) {
                creepsByRoom[assignedRoom] = [];
            }
            creepsByRoom[assignedRoom].push(creep);
        }

        const roleMap = { harvester: 'HV', hauler: 'HAUL', builder: 'BLD', upgrader: 'UPG', repairer: 'REP', scavenger: 'SCAV', remoteMiner: 'RM', remoteHauler: 'RH', claimer: 'CLM', defender: 'DEF', janitor: 'JAN' };

        for (let rn in inv) {
            const rData = inv[rn];
            const isCore = this.offices[rn] !== undefined;
            const isRemote = Memory.remoteRooms && Memory.remoteRooms[rn];

            if (!isCore && !isRemote) continue; // Ignoriere fremde Räume

            const label = isCore ? 'CORE' : 'REMOTE';
            const activeRoom = Game.rooms[rn];
            // Greife auf die vorsortierte Liste zu, anstatt alle Creeps neu zu filtern.
            const myCreeps = (creepsByRoom[rn] || []).filter(c => c.ticksToLive);
            const avgTtl = myCreeps.length > 0 ? Math.floor(_.sum(myCreeps, 'ticksToLive') / myCreeps.length) : 'N/A';
            
            let spawnsInfo = [];
            if (activeRoom) {
                activeRoom.find(FIND_MY_SPAWNS).forEach(s => {
                    if (s.spawning) {
                        const spawningCreepName = s.spawning.name;
                        const role = Memory.creeps[spawningCreepName]?.role || 'ukn';
                        spawnsInfo.push(`${role}(${s.spawning.remainingTime}t)`);
                    } else {
                        spawnsInfo.push('IDLE');
                    }
                });
            }

            // Creep-Population dynamisch zählen
            const roleCounts = _.countBy(myCreeps, c => c.memory.role);
            const rolesStr = Object.entries(roleCounts).map(([role, count]) => `${roleMap[role] || role.substring(0,4).toUpperCase()}:${count}`).join(' ') || 'None';

            roomReports.push({ // FIX: 'office' memory key for janitor and pioneer
                name: rn, label: label, nrg: activeRoom ? activeRoom.energyAvailable : 0, cap: activeRoom ? activeRoom.energyCapacityAvailable : 0,
                rcl: rData.rcl || 0, my: rData.my || false, reservation: rData.reservation || null, phase: rData._activeQuotas ? rData._activeQuotas.name : (isCore ? 'MCA Active' : 'Outpost'),
                spawns: spawnsInfo, ttl: avgTtl, roles: rolesStr
            });
        }

        const defenseStatus = {
            active: this.activeAlerts.length > 0,
            alerts: this.activeAlerts
        };

        return { queue: queuePreview.length > 0 ? queuePreview : ['clear'], deadlocks: [], rooms: roomReports, defense: defenseStatus };
    }
}

module.exports = Boardroom;
