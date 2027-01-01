/**
 * RemoteManager.js
 * Verwaltet "Territories" (Remote-Räume). Setzt Miner auf Container, Hauler auf Edge-Links.
 */
const planner = require('utils.planner');
class RemoteManager {
    constructor(officeName) {
        this.officeName = officeName;
    }

    run(roomManager) {
        if (!Memory.remoteRooms) return;

        // Finde alle Territorien, die zu diesem Office gehören
        const territories = Object.keys(Memory.remoteRooms).filter(r => Memory.remoteRooms[r].base === this.officeName);

        territories.forEach(territory => {
            // A former outpost that has become a colony uses its own economy.
            if (Game.rooms[territory] && Game.rooms[territory].controller &&
                Game.rooms[territory].controller.my) {
                for (const creep of Object.values(Game.creeps)) {
                    if (creep.memory.targetRoom === territory &&
                        ['remoteMiner', 'remoteHauler', 'claimer'].includes(creep.memory.role)) {
                        creep.memory.recycle = true;
                    }
                }
                return;
            }
            this.manageTerritory(territory, roomManager);
            // Edge-link placement searches a path; it need not run every tick.
            if (Game.cpu.bucket >= 2000 && Game.time % 200 === 0) this.planInfrastructure(territory);
        });
    }

    manageTerritory(territoryName, roomManager) {
        const config = Memory.remoteRooms[territoryName];
        const inv = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms[territoryName] : null;
        const mySpawn = Object.values(Game.spawns)[0];
        const myUsername = mySpawn && mySpawn.owner.username;
        const fresh = inv && Game.time - inv.lastUpdated <= 20000;
        const safe = fresh && !inv.owner &&
            (!inv.reservation || inv.reservation === myUsername) &&
            !inv.hostileCreeps && !inv.hostileTowers && !inv.invaderCores &&
            (!inv.dangerUntil || inv.dangerUntil <= Game.time);
        if (!safe || !myUsername) return;

        const currentMiners = this.countCreeps('remoteMiner', territoryName, roomManager);
        const currentHaulers = this.countCreeps('remoteHauler', territoryName, roomManager);
        
        for (let i = currentMiners; i < Math.min(config.miners || 0, currentMiners + 3); i++) {
            roomManager.queueSpawn('remoteMiner', { targetRoom: territoryName, homeRoom: this.officeName }, 40);
        }
        for (let i = currentHaulers; i < Math.min(config.haulers || 0, currentHaulers + 3); i++) {
            roomManager.queueSpawn('remoteHauler', { targetRoom: territoryName, homeRoom: this.officeName }, 45);
        }

        // --- RESERVATION LOGIC ---
        // Ensure remote rooms are reserved to prevent them from being claimed by others.
        if (inv) {
            const remaining = Math.max(0, (inv.reservationTicks || 0) -
                (Game.time - inv.lastUpdated));
            const needsReservation = !inv.reservation ||
                (inv.reservation === myUsername && remaining < 1000);
            if (needsReservation) {
                const claimerCount = this.countCreeps('claimer', territoryName, roomManager, 150);
                if (claimerCount < 1) {
                    console.log(`[RemoteManager] Requesting Claimer to reserve ${territoryName}`);
                    roomManager.queueSpawn('claimer', { targetRoom: territoryName, homeRoom: this.officeName, claimMode: 'reserve' }, 35);
                }
            }
        }
    }

    planInfrastructure(territoryName) {
        // 1. Straßenbau von Basis-Quellen in den Remote-Raum
        // 2. Container-Platzierung auf den Sources im Remote-Raum
        // 3. Edge-Links: 
        const baseRoom = Game.rooms[this.officeName];
        if (baseRoom && baseRoom.controller.level >= 5) {
            this.planEdgeLink(baseRoom, territoryName);
        }
    }

    planEdgeLink(baseRoom, territoryName) {
        const exitDir = baseRoom.findExitTo(territoryName);
        if (exitDir !== ERR_NO_PATH && exitDir !== ERR_INVALID_ARGS) {
            const exits = baseRoom.find(exitDir);
            if (exits.length > 0) {
                // Den Ausgangs-Block finden, der dem Storage am nächsten liegt (oder die Mitte des Ausgangs)
                let exitPos;
                if (baseRoom.storage && baseRoom.storage.pos) {
                    exitPos = baseRoom.storage.pos.findClosestByRange(exits);
                } else {
                    exitPos = exits[Math.floor(exits.length / 2)];
                }
                if (exitPos) {
                    // 1. Prüfen, ob hier im Umkreis von 3 Feldern schon ein Link steht oder geplant ist
                    const nearbyLinks = exitPos.findInRange(FIND_MY_STRUCTURES, 3, { filter: s => s.structureType === STRUCTURE_LINK });
                    const nearbySites = exitPos.findInRange(FIND_CONSTRUCTION_SITES, 3, { filter: s => s.structureType === STRUCTURE_LINK });

                    if (nearbyLinks.length === 0 && nearbySites.length === 0) {
                        // 2. Weg in Richtung Basis-Zentrum berechnen
                        const targetPos = baseRoom.storage ? baseRoom.storage.pos : new RoomPosition(25, 25, baseRoom.name);
                        const path = baseRoom.findPath(exitPos, targetPos, { ignoreCreeps: true });
                        
                        // path[0] ist 1 Feld vom Ausgang, path[1] ist 2 Felder entfernt (sicher vor Ping-Pong)
                        if (path.length >= 2) {
                            const linkPos = new RoomPosition(path[1].x, path[1].y, baseRoom.name);
                            if (!planner.isReservedSpawnExit(baseRoom, linkPos.x, linkPos.y) &&
                                baseRoom.createConstructionSite(linkPos, STRUCTURE_LINK) === OK) {
                                console.log(`[RemoteManager] Planned Edge-Link at ${linkPos} for territory ${territoryName}`);
                            }
                        }
                    }
                }
            }
        }
    }

    countCreeps(role, territoryName, roomManager, minTtl = 0) {
        // Zähle lebende Creeps UND die, die bereits in der Warteschlange sind, um Überproduktion zu vermeiden
        const live = _.filter(Game.creeps, c =>
            c.memory.role === role &&
            c.memory.targetRoom === territoryName &&
            !c.memory.recycle && (c.spawning || !c.ticksToLive || c.ticksToLive > minTtl)
        ).length;
        const queued = roomManager.spawnQueue.filter(q =>
            q.role === role &&
            q.memory.targetRoom === territoryName
        ).length;
        return live + queued;
    }
}

module.exports = RemoteManager;
