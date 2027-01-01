/** Select a reachable, recently scouted room for the next colony. */
const logger = require('utils.logger');
const rooms = require('config.rooms');

const SCOUT_MAX_AGE = 20000;
const MAX_ROUTE_LENGTH = 4;

function isCandidate(name, data, myUsername) {
    if (!data || !data.lastUpdated || Game.time - data.lastUpdated > SCOUT_MAX_AGE) return false;
    if (data.my || data.owner || data.sources < 1) return false;
    if (data.reservation && data.reservation !== myUsername) return false;
    if (data.hostileTowers > 0 || data.hostileCreeps > 0) return false;
    if (data.dangerUntil && Game.time < data.dangerUntil) return false;
    if (rooms.BLACKLIST && rooms.BLACKLIST.includes(name)) return false;
    if (Memory.remoteRooms && Memory.remoteRooms[name]) return false;
    if (rooms.registry && rooms.registry[name] && rooms.registry[name].type === 'REMOTE') return false;
    return true;
}

function routeLength(from, to) {
    const route = Game.map.findRoute(from, to, {
        routeCallback(roomName) {
            if (rooms.BLACKLIST && rooms.BLACKLIST.includes(roomName)) return Infinity;
            const intel = Memory.inventory.rooms[roomName];
            if (intel && ((intel.owner && !intel.my) ||
                (intel.dangerUntil && Game.time < intel.dangerUntil) ||
                (intel.hostileTowers > 0 && !intel.my))) return Infinity;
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
        const current = Memory.empire.targetRoom;
        const claimedTarget = current && Game.rooms[current];
        if (claimedTarget && claimedTarget.controller && claimedTarget.controller.my) {
            if (claimedTarget.find(FIND_MY_SPAWNS).length === 0) return;
            delete Memory.empire.targetRoom;
        }
        if (owned.length >= Game.gcl.level) {
            return;
        }

        const bases = owned.filter(room => room.find(FIND_MY_SPAWNS).length > 0 &&
            room.energyCapacityAvailable >= 900);
        if (bases.length === 0) return;
        const myUsername = bases[0].controller.owner.username;

        const pending = Memory.empire.targetRoom;
        if (pending && isCandidate(pending, intel[pending], myUsername) &&
            bases.some(base => routeLength(base.name, pending) <= MAX_ROUTE_LENGTH)) return;

        const wishlist = Array.isArray(Memory.empire.wishlist) ? Memory.empire.wishlist : [];
        const minerals = new Set(owned.map(room => intel[room.name] && intel[room.name].mineralType).filter(Boolean));
        let best = null;

        for (const name in intel) {
            const data = intel[name];
            if (!isCandidate(name, data, myUsername)) continue;
            const distance = Math.min(...bases.map(base => routeLength(base.name, name)));
            if (distance > MAX_ROUTE_LENGTH) continue;

            const score = data.sources * 5000 - distance * 700 +
                (data.mineralType && !minerals.has(data.mineralType) ? 2000 : 0) +
                (wishlist.includes(name) ? 10000 : 0);
            if (!best || score > best.score || (score === best.score && name < best.name)) {
                best = { name, score };
            }
        }

        if (best) {
            if (best.name !== pending) {
                Memory.empire.targetRoom = best.name;
                logger.log(`AUTO-EXPAND: Selected ${best.name} (score ${best.score})`, 'success');
            }
        } else if (pending) {
            delete Memory.empire.targetRoom;
            logger.log('AUTO-EXPAND: No safe, reachable target with fresh scouting data.', 'info');
        }
    }
};
