/** Select a reachable, recently scouted room for the next colony. */
const logger = require('utils.logger');
const rooms = require('config.rooms');

const SCOUT_MAX_AGE = 20000;
const MAX_ROUTE_LENGTH = 4;

function candidateReasons(name, data, myUsername) {
    const reasons = [];
    if (!data.lastUpdated || Game.time - data.lastUpdated > SCOUT_MAX_AGE) reasons.push('staleIntel');
    if (data.sources < 1) reasons.push('noSource');
    if (data.owner) reasons.push('owned');
    if (data.reservation && data.reservation !== myUsername) reasons.push('foreignReservation');
    if (data.hostileTowers > 0 || data.hostileCreeps > 0 || data.invaderCores > 0) reasons.push('currentThreat');
    if (data.dangerUntil && Game.time < data.dangerUntil) reasons.push('dangerCooldown');
    if (rooms.BLACKLIST && rooms.BLACKLIST.includes(name)) reasons.push('blacklisted');
    if ((Memory.remoteRooms && Memory.remoteRooms[name]) ||
        (rooms.registry && rooms.registry[name] && rooms.registry[name].type === 'REMOTE')) reasons.push('remoteOutpost');
    return reasons;
}

function routeLength(from, to) {
    const route = Game.map.findRoute(from, to, {
        routeCallback(roomName) {
            if (rooms.BLACKLIST && rooms.BLACKLIST.includes(roomName)) return Infinity;
            const intel = Memory.inventory.rooms[roomName];
            if (intel && ((intel.owner && !intel.my) ||
                (intel.dangerUntil && Game.time < intel.dangerUntil) ||
                (intel.hostileTowers > 0 && !intel.my) || intel.invaderCores > 0)) return Infinity;
            return 1;
        }
    });
    return Array.isArray(route) ? route.length : Infinity;
}

module.exports = {
    run() {
        if (Game.time % 1000 !== 0) return;
        if (!Memory.empire) Memory.empire = {};
        const intel = Memory.inventory && Memory.inventory.rooms;
        if (!intel) return;

        const owned = Object.values(Game.rooms).filter(room => room.controller && room.controller.my);
        const bases = owned.filter(room => room.find(FIND_MY_SPAWNS).length > 0 &&
            room.energyCapacityAvailable >= 900);
        const myUsername = owned[0] && owned[0].controller.owner.username;
        const wishlist = Array.isArray(Memory.empire.wishlist) ? Memory.empire.wishlist : [];
        const minerals = new Set(owned.map(room => intel[room.name] && intel[room.name].mineralType).filter(Boolean));
        const routeCache = {};
        const candidates = [];

        for (const name in intel) {
            const data = intel[name];
            if (data.my) continue;
            const reasons = candidateReasons(name, data, myUsername);
            let distance = null;
            if (bases.length === 0) reasons.push('noReadyBase');
            if (reasons.length === 0) {
                const lengths = bases.map(base => {
                    const key = `${base.name}:${name}`;
                    if (routeCache[key] === undefined) routeCache[key] = routeLength(base.name, name);
                    return routeCache[key];
                });
                distance = Math.min(...lengths);
                if (distance > MAX_ROUTE_LENGTH) reasons.push('noSafeRoute');
            }
            const score = distance !== null && Number.isFinite(distance) ?
                data.sources * 5000 - distance * 700 +
                (data.mineralType && !minerals.has(data.mineralType) ? 2000 : 0) +
                (wishlist.includes(name) ? 10000 : 0) : null;
            candidates.push({ room: name, eligible: reasons.length === 0, reasons,
                score, distance: Number.isFinite(distance) ? distance : null,
                sources: data.sources || 0, mineralType: data.mineralType || null,
                owner: data.owner || null, reservation: data.reservation || null,
                hostileOwners: data.hostileOwners || [], invaderCores: data.invaderCores || 0,
                lastUpdated: data.lastUpdated || 0 });
        }

        candidates.sort((a, b) => Number(b.eligible) - Number(a.eligible) ||
            (b.score || 0) - (a.score || 0) || a.room.localeCompare(b.room));
        Memory.empire.candidates = candidates.slice(0, 50);
        Memory.empire.candidatesUpdated = Game.time;

        const pending = Memory.empire.targetRoom;
        const claimedTarget = pending && Game.rooms[pending];
        if (claimedTarget && claimedTarget.controller && claimedTarget.controller.my) {
            if (claimedTarget.find(FIND_MY_SPAWNS).length === 0) return;
            delete Memory.empire.targetRoom;
        }
        if (owned.length >= Game.gcl.level || bases.length === 0) return;

        const current = Memory.empire.targetRoom;
        if (current && candidates.some(c => c.room === current && c.eligible)) return;
        const best = candidates.find(c => c.eligible);
        if (best && best.room !== current) {
            Memory.empire.targetRoom = best.room;
            logger.log(`AUTO-EXPAND: Selected ${best.room} (score ${best.score})`, 'success');
        } else if (!best && current) {
            delete Memory.empire.targetRoom;
            logger.log('AUTO-EXPAND: No safe, reachable target with fresh scouting data.', 'info');
        }
    }
};
