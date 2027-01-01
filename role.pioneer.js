/**
 * role.pioneer.js - SCOS Autonomous Room Bootstrapper
 * Role: Claims a new room, builds the first spawn, and then recycles.
 * Behavior:
 *  - Travels to targetRoom.
 *  - Claims/reserves controller.
 *  - Places and builds the first STRUCTURE_SPAWN.
 *  - Harvests energy as needed for building.
 *  - Recycles once spawn is built.
 */
const survival = require('utils.survival');

module.exports = {
    run: function(creep) {
        // --- UNIVERSAL SURVIVAL ---
        if (survival.fleeFromHostiles(creep)) return;

        const targetRoom = creep.memory.targetRoom;
        if (!targetRoom) {
            creep.say('ERR:NoTgt');
            creep.memory.recycle = true;
            return;
        }

        // State machine
        if (!creep.memory.state) creep.memory.state = 'travel';

        // --- BORDER BOUNCE FIX ---
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            const inside = new RoomPosition(Math.max(2, Math.min(47, creep.pos.x)),
                Math.max(2, Math.min(47, creep.pos.y)), creep.room.name);
            if (creep.moveTo(inside, { ignoreCreeps: true, reusePath: 5 }) !== ERR_NO_PATH) return;
        }

        switch (creep.memory.state) {
            case 'travel':
                if (creep.room.name === targetRoom) {
                    creep.memory.state = 'claim';
                    creep.say('Claiming');
                } else {
                    // --- PRE-ENTRY DANGER CHECK ---
                    if (survival.isRoomDangerous(targetRoom)) {
                        creep.say('Wait:Target');
                        if (!creep.pos.inRangeTo(new RoomPosition(25, 25, creep.room.name), 5)) {
                            creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 10 });
                        }
                        return;
                    }
                    creep.moveTo(new RoomPosition(25, 25, targetRoom), { visualizePathStyle: { stroke: '#ffff00' }, reusePath: 50, ignoreCreeps: true });
                    creep.say('Pioneer');
                }
                break;

            case 'claim':
                const controller = creep.room.controller;
                if (!controller) {
                    creep.say('No Ctrl');
                    creep.memory.recycle = true; // Should not happen in a valid room
                    return;
                }

                if (controller.my) {
                    creep.memory.state = 'buildSpawn';
                    creep.say('Building');
                    return;
                }

                const claimResult = creep.claimController(controller);
                if (claimResult === ERR_NOT_IN_RANGE) {
                    creep.moveTo(controller, { visualizePathStyle: { stroke: '#ffff00' } });
                } else if (claimResult === ERR_GCL_NOT_ENOUGH) {
                    creep.say('Reserve');
                    if (creep.reserveController(controller) === ERR_NOT_IN_RANGE) {
                        creep.moveTo(controller, { visualizePathStyle: { stroke: '#ffff00' } });
                    }
                } else if (claimResult === OK) {
                    creep.say('Claimed!');
                    creep.memory.state = 'buildSpawn';
                } else {
                    creep.say(`Claim:${claimResult}`);
                }
                break;

            case 'buildSpawn':
                let spawnSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES, { filter: s => s.structureType === STRUCTURE_SPAWN });
                let spawn = creep.pos.findClosestByRange(FIND_MY_SPAWNS);

                if (spawn) {
                    creep.say('Spawned!');
                    creep.memory.recycle = true; // Mission accomplished
                    return;
                }

                if (!spawnSite) {
                    // Pioneer places the first spawn site if planner hasn't yet
                    const sources = creep.room.find(FIND_SOURCES);
                    if (sources.length > 0 && creep.room.controller) {
                        const path = creep.room.findPath(creep.room.controller.pos, sources[0].pos, { ignoreCreeps: true, swampCost: 2 });
                        const midpoint = Math.floor(path.length / 2);
                        // Try nearby path tiles when the midpoint is occupied.
                        for (let offset = 0; offset < path.length; offset++) {
                            const indexes = offset === 0 ? [midpoint] : [midpoint - offset, midpoint + offset];
                            for (const index of indexes) {
                                if (index < 0 || index >= path.length) continue;
                                const step = path[index];
                                if (step.x < 2 || step.x > 47 || step.y < 2 || step.y > 47) continue;
                                if (creep.room.createConstructionSite(step.x, step.y, STRUCTURE_SPAWN) === OK) {
                                    creep.say('Plan Spawn');
                                    break;
                                }
                            }
                            spawnSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES, { filter: s => s.structureType === STRUCTURE_SPAWN });
                            if (spawnSite) break;
                        }
                    }
                }

                if (creep.store[RESOURCE_ENERGY] === 0) {
                    creep.memory.state = 'harvest';
                    creep.say('Need Nrg');
                    return;
                }

                if (spawnSite && creep.build(spawnSite) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(spawnSite, { visualizePathStyle: { stroke: '#ffffff' }, ignoreCreeps: true, reusePath: 5 });
                }
                break;

            case 'harvest':
                if (creep.store.getFreeCapacity() === 0) {
                    creep.memory.state = 'buildSpawn';
                    creep.say('Building');
                    return;
                }
                const source = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);
                if (source && creep.harvest(source) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(source, { visualizePathStyle: { stroke: '#ffaa00' }, ignoreCreeps: true, reusePath: 5 });
                } else if (!source) {
                    if (creep.store[RESOURCE_ENERGY] > 0) creep.memory.state = 'buildSpawn';
                    else creep.say('No Src');
                }
                break;

            default:
                creep.say('ERR:State');
                creep.memory.recycle = true;
                break;
        }
    }
};
