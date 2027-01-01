/**
 * utils.inventory.js - SCOS Room Inventory
 * Entkoppelt die Raum-Analyse von der Entscheidungslogik, spart CPU und verhindert Deadlocks.
 */
module.exports = {
    run: function() {
        if (!Memory.inventory) Memory.inventory = { rooms: {}, lastRun: 0 };
        
        // Run full inventory every 20 ticks to save CPU
        if (Game.time % 20 !== 0 && Memory.inventory.lastRun !== 0) {
            // A newly claimed room must be available to the quota logic immediately.
            for (const roomName in Game.rooms) {
                const room = Game.rooms[roomName];
                if (room.controller && room.controller.my &&
                    (!Memory.inventory.rooms[roomName] || !Memory.inventory.rooms[roomName].my)) {
                    this.scanRoom(room);
                }
            }
            return;
        }
        
        for (let roomName in Game.rooms) {
            this.scanRoom(Game.rooms[roomName]);
        }
        Memory.inventory.lastRun = Game.time;
    },

    scanRoom: function(room) {
        if (!Memory.inventory) Memory.inventory = { rooms: {}, lastRun: 0 };
        const previous = Memory.inventory.rooms[room.name];
        const allies = require('config.rooms').ALLIES || [];
        const hostileUnits = room.find(FIND_HOSTILE_CREEPS).filter(c => !allies.includes(c.owner.username));
        const hostileStructures = room.find(FIND_HOSTILE_STRUCTURES);
        const hostileTowers = hostileStructures.filter(s => s.structureType === STRUCTURE_TOWER).length;
        const invaderCores = hostileStructures.filter(s => s.structureType === STRUCTURE_INVADER_CORE).length;
        const hostileCombatants = hostileUnits.filter(c => c.body.some(p =>
            p.hits > 0 && (p.type === ATTACK || p.type === RANGED_ATTACK || p.type === HEAL || p.type === CLAIM)
        )).length;
        const threatSeen = hostileUnits.length > 0 || hostileTowers > 0 || invaderCores > 0;
        const dangerUntil = Math.max(previous && previous.dangerUntil || 0, threatSeen ? Game.time + 1500 : 0);
        Memory.inventory.rooms[room.name] = {
            visible: true,
            my: room.controller ? room.controller.my : false,
            owner: room.controller && room.controller.owner ? room.controller.owner.username : null,
            rcl: room.controller ? room.controller.level : 0,
            reservation: room.controller && room.controller.reservation ? room.controller.reservation.username : null,
            reservationTicks: room.controller && room.controller.reservation ? room.controller.reservation.ticksToEnd : 0,
            spawns: room.find(FIND_MY_SPAWNS).length,
            extensions: room.find(FIND_MY_STRUCTURES, {filter: s => s.structureType === STRUCTURE_EXTENSION}).length,
            towers: room.find(FIND_MY_STRUCTURES, {filter: s => s.structureType === STRUCTURE_TOWER}).length,
            containers: room.find(FIND_STRUCTURES, {filter: s => s.structureType === STRUCTURE_CONTAINER}).length,
            overflowingContainers: room.find(FIND_STRUCTURES, {
                filter: s => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity(RESOURCE_ENERGY) > 1800
            }).length,
            storage: room.storage ? 1 : 0,
            terminal: room.terminal ? 1 : 0,
            extractors: room.find(FIND_STRUCTURES, {filter: s => s.structureType === STRUCTURE_EXTRACTOR}).length,
            labs: room.find(FIND_MY_STRUCTURES, {filter: s => s.structureType === STRUCTURE_LAB}).length,
            factory: room.find(FIND_MY_STRUCTURES, {filter: s => s.structureType === STRUCTURE_FACTORY}).length,
            hostileTowers: hostileTowers,
            invaderCores: invaderCores,
            hostileCreeps: hostileUnits.length,
            hostileCombatants: hostileCombatants,
            hostileOwners: [...new Set(hostileUnits.map(c => c.owner.username))],
            threatLastSeen: threatSeen ? Game.time : previous && previous.threatLastSeen || 0,
            sources: room.find(FIND_SOURCES).length,
            mineralAmount: room.find(FIND_MINERALS)[0] ? room.find(FIND_MINERALS)[0].mineralAmount : 0,
            mineralType: room.find(FIND_MINERALS)[0] ? room.find(FIND_MINERALS)[0].mineralType : null,
            constructionSites: room.find(FIND_CONSTRUCTION_SITES).length,
            droppedEnergy: room.find(FIND_DROPPED_RESOURCES, {filter: r => r.resourceType === RESOURCE_ENERGY && r.amount >= 50}).length,
            dangerUntil: dangerUntil > Game.time ? dangerUntil : 0,
            lastUpdated: Game.time
        };
    }
};
