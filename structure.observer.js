/** Explore nearby rooms and feed the same inventory used by scouts and expansion. */
const inventory = require('utils.inventory');
const config = require('config.rooms');

function addExits(frontier, roomName) {
    const exits = Game.map.describeExits(roomName) || {};
    for (const direction in exits) {
        const name = exits[direction];
        if (!frontier.includes(name) && !(config.BLACKLIST || []).includes(name)) frontier.push(name);
    }
}

module.exports = {
    run(room) {
        const observers = room.find(FIND_MY_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_OBSERVER
        });
        if (!observers.length) return;
        const observer = observers[0];
        if (!room.memory.observerFrontier) room.memory.observerFrontier = [];
        const frontier = room.memory.observerFrontier;
        addExits(frontier, room.name);

        const pending = room.memory.observerPending;
        if (pending && pending.tick === Game.time - 1 && Game.rooms[pending.room]) {
            inventory.scanRoom(Game.rooms[pending.room]);
            addExits(frontier, pending.room);
        }
        delete room.memory.observerPending;

        const intel = Memory.inventory && Memory.inventory.rooms || {};
        const targets = frontier.filter(name =>
            Game.map.getRoomLinearDistance(room.name, name) <= 10 &&
            !(Game.rooms[name] && Game.rooms[name].controller && Game.rooms[name].controller.my)
        );
        targets.sort((a, b) => (intel[a] && intel[a].lastUpdated || 0) -
            (intel[b] && intel[b].lastUpdated || 0) || a.localeCompare(b));

        for (const target of targets) {
            if (observer.observeRoom(target) === OK) {
                room.memory.observerPending = { room: target, tick: Game.time };
                break;
            }
        }
        if (frontier.length > 300) room.memory.observerFrontier = frontier.slice(-300);
    }
};
