/**
 * src/utils.js
 * Shared Utilities für Spawning und Pathfinding der Modular Colony Architecture (MCA)
 */
const roles = require('config.roles'); // Globale Rollen-Konfiguration laden

let roleModules = {}; // Muss vor roleNames definiert werden, da es von runCreep verwendet wird
const roleNames = ['harvester', 'hauler', 'remoteHauler', 'scavenger', 'repairer', 'defender', 'vanguard', 'medic', 'breacher', 'remoteMiner', 'builder', 'claimer', 'upgrader', 'healer', 'mineralMiner', 'chemist', 'scout', 'janitor', 'pioneer'];

roleNames.forEach(name => {
    try { roleModules[name] = require('role.' + name); } catch (e) { /* Safe Load */ }
});

function bodyCost(body) { 
    return _.sum(body, part => BODYPART_COST[part] || 0); 
}

const fallbackBodies = { 
    defender: [TOUGH, MOVE, ATTACK, MOVE], 
    claimer: [CLAIM, MOVE], 
    healer: [MOVE, HEAL], 
    scout: [MOVE], 
    vanguard: [TOUGH, MOVE, RANGED_ATTACK], 
    medic: [MOVE, HEAL], 
    breacher: [WORK, MOVE] 
};

module.exports = {
    getOptimalBody: function(role, energy, memory) {
        // 1. Prüfen, ob wir uns den perfekten Standard-Körper leisten können
        const full = role === 'harvester' && memory && memory.harvestMode === 'buffered' ?
            [WORK, WORK, WORK, WORK, WORK, CARRY, MOVE, MOVE, MOVE] :
            role === 'harvester' && memory && memory.harvestMode === 'shuttle' ?
                [WORK, WORK, WORK, WORK, WORK, CARRY, CARRY, CARRY, MOVE, MOVE, MOVE, MOVE] :
                roles.BODIES[role];
        if (full && bodyCost(full) <= energy) return full;
        
        let body = [], cost = 0;

        // 2. Dynamischer Aufbau für Worker-Klassen (Skaliert bis max 15 Parts)
        if (['harvester', 'remoteMiner', 'mineralMiner'].includes(role)) {
            if (energy < 200) return null; // Hard-Baseline: Verhinderung beinloser Creeps (SEV-1 Fix)
            body.push(WORK, CARRY, MOVE); cost += 200;
            while (cost + 200 <= energy && body.length < 15) { 
                body.push(WORK); cost += 100; 
                if (cost + 50 <= energy) { body.push(CARRY); cost += 50; } 
                if (cost + 50 <= energy) { body.push(MOVE); cost += 50; } 
            }
            return body;
        }
        // 3. Dynamischer Aufbau für Zivile Klassen (Skaliert bis max 18 Parts)
        if (['builder', 'upgrader', 'repairer', 'janitor'].includes(role)) {
            if (energy < 200) return null; 
            body.push(WORK, CARRY, MOVE); cost += 200;
            while (cost + 200 <= energy && body.length < 18) { 
                body.push(WORK); cost += 100; 
                if (cost + 50 <= energy) { body.push(CARRY); cost += 50; } 
                if (cost + 50 <= energy) { body.push(MOVE); cost += 50; } 
            }
            return body;
        }
        // 4. Dynamischer Aufbau für Logistik Klassen (Skaliert bis max 21 Parts)
        if (['hauler', 'scavenger', 'chemist', 'remoteHauler'].includes(role)) {
            if (energy < 100) return null;
            body.push(CARRY, MOVE); cost += 100;
            while (cost + 100 <= energy && body.length < 21) { 
                body.push(CARRY); cost += 50; 
                if (cost + 50 <= energy) { body.push(MOVE); cost += 50; } 
            }
            return body;
        }

        // 5. Fallbacks für Militär & Spezial (Kein dynamisches Skalieren im Notsystem)
        const fallback = fallbackBodies[role];
        return (fallback && bodyCost(fallback) <= energy) ? fallback : null;
    },

    runCreep: function(creep) {
        if (!creep.memory.role) {
            creep.memory.recycle = true;
        }

        if (creep.memory.recycle) {
            this.handleRecycle(creep);
            return;
        }

        if (Game.cpu.getUsed() > Game.cpu.tickLimit * 0.85) {
            creep.say('CPU');
            return;
        }

        if (roleModules[creep.memory.role]) {
            try { roleModules[creep.memory.role].run(creep); } catch (e) { console.log(`Error in role ${creep.memory.role} for ${creep.name}: ${e.stack}`); }
        }
    },

    handleRecycle: function(creep) {
        creep.say('♻️');
        let spawn = creep.pos.findClosestByRange(FIND_MY_SPAWNS) || Object.values(Game.spawns)[0];
        if (spawn && creep.room.name === spawn.room.name) { if (spawn.recycleCreep(creep) === ERR_NOT_IN_RANGE) creep.moveTo(spawn); }
        else if (spawn) { if (creep.moveTo(new RoomPosition(25, 25, spawn.room.name), { reusePath: 50 }) === ERR_NO_PATH) creep.suicide(); } else creep.suicide();
    }
};
