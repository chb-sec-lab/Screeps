/**
 * utils.survival.js - SCOS Universal Survival Toolkit
 * Provides centralized evasion and self-preservation logic for all creep roles.
 */
module.exports = {
    /**
     * Universal kiting logic. If a threat is nearby, the creep will flee.
     * @param {Creep} creep The creep to check.
     * @returns {boolean} True if the creep is fleeing, false otherwise.
     */
    fleeFromHostiles: function(creep) {
        // --- CPU OPTIMIZATION: Cache threats per room per tick ---
        if (!global.threatCache) global.threatCache = {};
        if (!global.threatCache[creep.room.name] ||
            global.threatCache[creep.room.name].tick !== Game.time) {
            const hostileCreeps = creep.room.find(FIND_HOSTILE_CREEPS, {
                filter: c => c.body.some(p => p.type === ATTACK || p.type === RANGED_ATTACK || p.type === HEAL)
            });
            const hostileCores = creep.room.find(FIND_HOSTILE_STRUCTURES, {
                filter: s => s.structureType === STRUCTURE_INVADER_CORE
            });
            
            global.threatCache[creep.room.name] = {
                threats: [...hostileCreeps, ...hostileCores],
                tick: Game.time
            };
        }

        const threats = global.threatCache[creep.room.name].threats;
        // --- END CPU OPTIMIZATION ---

        if (threats.length > 0) {
            const closeThreats = threats.filter(h => creep.pos.getRangeTo(h) <= 5);
            if (closeThreats.length > 0) {
                creep.say('Kite!');
                const goals = closeThreats.map(h => ({ pos: h.pos, range: 7 }));
                const pathRes = PathFinder.search(creep.pos, goals, { flee: true, maxRooms: 2 });
                if (pathRes.path.length > 0) creep.move(creep.pos.getDirectionTo(pathRes.path[0]));
                return true; // Is fleeing
            }
        }
        return false; // Not fleeing
    },

    /**
     * Checks scout intelligence to see if a room is flagged as dangerous.
     * @param {string} roomName The name of the room to check.
     * @returns {boolean} True if the room is considered dangerous.
     */
    isRoomDangerous: function(roomName) {
        const rData = Memory.inventory && Memory.inventory.rooms ? Memory.inventory.rooms[roomName] : null;
        if (!rData) return false; // No intel, assume safe for now
        if (rData.my && Game.rooms[roomName]) {
            // A cooldown remembers an old attack; a visible owned room should
            // block its bootstrap workers only while hostile units remain.
            return Game.rooms[roomName].find(FIND_HOSTILE_CREEPS).some(c =>
                c.body.some(p => p.hits > 0 &&
                    (p.type === ATTACK || p.type === RANGED_ATTACK ||
                        p.type === HEAL || p.type === CLAIM || p.type === WORK)));
        }
        return !!((rData.dangerUntil && Game.time < rData.dangerUntil) ||
            (rData.owner && !rData.my) || rData.hostileTowers > 0 || rData.invaderCores > 0);
    }
};
