/** Process power only when the room operator explicitly enables it. */
const production = require('utils.production');

module.exports = {
    run(powerSpawn) {
        if (powerSpawn.room.memory.processPower !== true) return;
        if (production.stock(powerSpawn.room, RESOURCE_ENERGY) <= 50000) return;
        if (powerSpawn.store[RESOURCE_POWER] < 1 || powerSpawn.store[RESOURCE_ENERGY] < 50) return;
        powerSpawn.processPower();
    }
};
