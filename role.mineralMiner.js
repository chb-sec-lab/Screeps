/**
 * role.mineralMiner.js - SCOS v6.3.0
 * Role: Dedicated Mineral Extractor
 * Behavior: Harvests minerals from Extractors and deposits them directly into the room's Terminal or Storage.
 */
const survival = require('utils.survival');

module.exports = {
    run: function(creep) {
        const workRoom = creep.memory.workRoom || creep.room.name;
        
        // --- UNIVERSAL SURVIVAL ---
        if (survival.fleeFromHostiles(creep)) return;

        // Travel to designated room
        if (creep.room.name !== workRoom) {
            const exit = creep.pos.findClosestByRange(creep.room.findExitTo(workRoom));
            if (exit) creep.moveTo(exit, {visualizePathStyle: {stroke: '#00ffff'}});
            return;
        }

        // State machine
        if (creep.memory.mining && creep.store.getFreeCapacity() === 0) creep.memory.mining = false;
        if (!creep.memory.mining && creep.store.getUsedCapacity() === 0) creep.memory.mining = true;

        if (creep.memory.mining) {
            const mineral = creep.room.find(FIND_MINERALS)[0];
            if (mineral) {
                if (mineral.mineralAmount === 0) {
                    creep.say('Depleted');
                    // Ein Creep lebt 1500 Ticks, Regeneration dauert 50.000 Ticks. Schlafen ist mathematisch sinnlos!
                    // Zwinge ihn sofort in den Schredder. Das Universal Recycle Command (main.js) entleert seinen Rucksack automatisch auf dem Weg.
                    creep.memory.recycle = true;
                    return;
                }
                
                const res = creep.harvest(mineral);
                if (res === ERR_NOT_IN_RANGE) {
                    if (creep.moveTo(mineral, {visualizePathStyle: {stroke: '#00ffff'}}) === ERR_NO_PATH) {
                        creep.say('NoPath!');
                    }
                }
            }
        } else {
            // Deposit in Terminal first, then Storage
            let target = creep.room.terminal;
            if (!target || target.store.getFreeCapacity() < 1000) target = creep.room.storage;

            if (target) {
                const resType = Object.keys(creep.store)[0]; // Dynamically get what mineral we are carrying
                if (resType && creep.transfer(target, resType) === ERR_NOT_IN_RANGE) {
                    if (creep.moveTo(target, {visualizePathStyle: {stroke: '#ffffff'}}) === ERR_NO_PATH) {
                        creep.say('NoPath!');
                    }
                }
            } else {
                creep.say('Idle:Full');
            }
        }
    }
};