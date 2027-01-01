/**
 * role.chemist.js - SCOS Lab & Factory Technician
 * Verwaltet die Befüllung und Entleerung des Labor-Diamanten.
 */
const survival = require('utils.survival');

module.exports = {
    run: function(creep) {
        // Auto-Recycle Reset Logic
        if (creep.memory.lastIdleTick !== Game.time - 1) {
            creep.memory.idleCount = 0;
        }

        const workRoom = creep.memory.workRoom || creep.room.name;
        
        // --- UNIVERSAL SURVIVAL ---
        if (survival.fleeFromHostiles(creep)) return;

        if (creep.room.name !== workRoom) {
            const exit = creep.pos.findClosestByRange(creep.room.findExitTo(workRoom));
            if (exit) creep.moveTo(exit, { visualizePathStyle: { stroke: '#00ffff' } });
            return;
        }

        const ax = creep.room.memory.labAnchor ? creep.room.memory.labAnchor.x : null;
        const ay = creep.room.memory.labAnchor ? creep.room.memory.labAnchor.y : null;
        if (!ax) { creep.say('No Anchor'); return; }

        const labs = creep.room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_LAB });
        const factory = creep.room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
        let in1 = null, in2 = null;
        let outputs = [];

        labs.forEach(l => {
            if (l.pos.x === ax && l.pos.y === ay + 1) in1 = l;
            else if (l.pos.x === ax + 1 && l.pos.y === ay + 2) in2 = l;
            else outputs.push(l);
        });

        if (!in1 || !in2) return;
        const reaction = creep.room.memory.reaction; // z.B. ['O', 'H']
        const factoryJob = creep.room.memory.factoryJob; // z.B. { produce: 'utrium_bar', components: { 'U': 500 } }

        // --- 1. RUCKSACK LEEREN ---
        if (creep.store.getUsedCapacity() > 0) {
            const sink = creep.room.terminal || creep.room.storage;
            const carried = Object.keys(creep.store)[0];
            
            if (reaction && carried === reaction[0] && in1.store.getFreeCapacity(carried) > 0) {
                if (creep.transfer(in1, carried) === ERR_NOT_IN_RANGE) creep.moveTo(in1);
                return;
            }
            if (reaction && carried === reaction[1] && in2.store.getFreeCapacity(carried) > 0) {
                if (creep.transfer(in2, carried) === ERR_NOT_IN_RANGE) creep.moveTo(in2);
                return;
            }

            // Fabrik beliefern
            if (factory && factoryJob && factoryJob.components[carried] && factory.store.getFreeCapacity(carried) > 0) {
                if (creep.transfer(factory, carried) === ERR_NOT_IN_RANGE) creep.moveTo(factory);
                return;
            }

            if (sink && creep.transfer(sink, carried) === ERR_NOT_IN_RANGE) creep.moveTo(sink);
            return;
        }

        // --- 2. PRODUKTE ABSAUGEN ---
        // Fabrik zuerst, da sie wertvollere Güter produziert
        if (factory && factory.store.getUsedCapacity() > _.sum(Object.values(factory.store))) { // Hat mehr als nur Energie
            const product = Object.keys(factory.store).find(k => k !== RESOURCE_ENERGY);
            if (product && creep.withdraw(factory, product) === ERR_NOT_IN_RANGE) creep.moveTo(factory);
            return;
        }
        for (let out of outputs) {
            const outMin = Object.keys(out.store).find(k => k !== RESOURCE_ENERGY);
            if (outMin) {
                if (creep.withdraw(out, outMin) === ERR_NOT_IN_RANGE) creep.moveTo(out);
                return;
            }
        }

        // --- 3. FALSCHE INPUTS REINIGEN ---
        const in1Min = Object.keys(in1.store).find(k => k !== RESOURCE_ENERGY);
        if (in1Min && (!reaction || in1Min !== reaction[0])) {
            if (creep.withdraw(in1, in1Min) === ERR_NOT_IN_RANGE) creep.moveTo(in1);
            return;
        }
        
        const in2Min = Object.keys(in2.store).find(k => k !== RESOURCE_ENERGY);
        if (in2Min && (!reaction || in2Min !== reaction[1])) {
            if (creep.withdraw(in2, in2Min) === ERR_NOT_IN_RANGE) creep.moveTo(in2);
            return;
        }

        // --- 4. ROHSTOFFE HOLEN ---
        if (reaction) {
            const source = creep.room.terminal || creep.room.storage;
            if (source) {
                if (in1.store.getUsedCapacity(reaction[0]) < 2000 && source.store[reaction[0]] > 0) {
                    if (creep.withdraw(source, reaction[0]) === ERR_NOT_IN_RANGE) creep.moveTo(source);
                    return;
                }
                if (in2.store.getUsedCapacity(reaction[1]) < 2000 && source.store[reaction[1]] > 0) {
                    if (creep.withdraw(source, reaction[1]) === ERR_NOT_IN_RANGE) creep.moveTo(source);
                    return;
                }
            }
        }
        if (factory && factoryJob) {
            const source = creep.room.terminal || creep.room.storage;
            if (source) {
                for (const component in factoryJob.components) {
                    if ((factory.store[component] || 0) < factoryJob.components[component] && source.store[component] > 0) {
                        if (creep.withdraw(source, component) === ERR_NOT_IN_RANGE) creep.moveTo(source);
                        return;
                    }
                }
            }
        }

        creep.say('Idle:Chem');
        creep.memory.lastIdleTick = Game.time;
        creep.memory.idleCount = (creep.memory.idleCount || 0) + 1;
        // Recycle if idle for too long, as there's no lab/factory job assigned.
        if (creep.memory.idleCount > 150) creep.memory.recycle = true;
    }
};