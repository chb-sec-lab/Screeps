/**
 * role.remoteMiner.js - SCOS v8.0.0
 * Role: Autonomous remote mining outpost operator.
 * UPDATE: Added pre-entry danger check to prevent entering hostile rooms.
 * Behavior:
 *  - Travels to a target room.
 *  - Harvests a source and maintains its own container.
 *  - Builds and repairs the container as needed.
 *  - Does NOT leave the room to deliver energy. That is a hauler's job.
 */
const rooms = require('config.rooms');
const survival = require('utils.survival');

module.exports = {
    run: function (creep) {
        // --- UNIVERSAL SURVIVAL: First action is to check for threats in the CURRENT room ---
        if (survival.fleeFromHostiles(creep)) return;

        const targetRoom = creep.memory.targetRoom || rooms.TARGET;
        const homeRoom = creep.memory.homeRoom || rooms.HOME;

        // --- BORDER BOUNCE FIX ---
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            const inside = new RoomPosition(Math.max(2, Math.min(47, creep.pos.x)),
                Math.max(2, Math.min(47, creep.pos.y)), creep.room.name);
            if (creep.moveTo(inside, { reusePath: 5, ignoreCreeps: true }) !== ERR_NO_PATH) return;
        }

        // --- 2. STATE MACHINE ---
        if (creep.memory.working && creep.store.getUsedCapacity() === 0) {
            creep.memory.working = false;
            creep.say('Harvest');
        }
        if (!creep.memory.working && creep.store.getFreeCapacity() === 0) {
            creep.memory.working = true;
            creep.say('Work');
        }
        if (!creep.memory.working && creep.room.name === targetRoom &&
            creep.store.getUsedCapacity() > 0) {
            const source = creep.memory.sourceId ? Game.getObjectById(creep.memory.sourceId) : null;
            if (!source || source.energy === 0) creep.memory.working = true;
        }

        // --- 3. EXECUTION LOGIC ---
        if (!creep.memory.working) {
            // --- HARVEST MODE ---
            // Check if targetRoom is dangerous before entering
            if (creep.room.name !== targetRoom && survival.isRoomDangerous(targetRoom)) {
                creep.say('Wait:Target');
                // Move to a safe spot in current room and wait
                if (!creep.pos.inRangeTo(new RoomPosition(25, 25, creep.room.name), 5)) {
                    creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 10 });
                }
                return;
            }
            if (creep.room.name !== targetRoom) {
                if (creep.hits < creep.hitsMax && creep.room.name === homeRoom) {
                    creep.say('Wait:Heal');
                    return;
                }
                creep.moveTo(new RoomPosition(25, 25, targetRoom), { visualizePathStyle: { stroke: '#ffffff' }, reusePath: 50 });
                return;
            }

            const source = chooseSource(creep);

            if (!source) {
                creep.say('Wait:NoSrc');
                return;
            }

            const harvestResult = creep.harvest(source);
            if (harvestResult === ERR_NOT_IN_RANGE) {
                if (creep.moveTo(source, { visualizePathStyle: { stroke: '#ffaa00' } }) === ERR_NO_PATH) {
                    creep.say('NoPath!');
                }
            } else if (harvestResult === ERR_NOT_OWNER) {
                creep.say('Flee:Core');
                creep.memory.lastDangerTick = Game.time;
                const exit = creep.pos.findClosestByRange(creep.room.findExitTo(homeRoom));
                if (exit) creep.moveTo(exit, { visualizePathStyle: { stroke: '#ff0000' } });
            }
        } else {
            // --- WORK MODE (DEPOSIT, BUILD, REPAIR) ---
            // Check if targetRoom is dangerous before entering (even for work mode)
            if (creep.room.name !== targetRoom && survival.isRoomDangerous(targetRoom)) {
                creep.say('Wait:Target');
                // Move to a safe spot in current room and wait
                if (!creep.pos.inRangeTo(new RoomPosition(25, 25, creep.room.name), 5)) {
                    creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 10 });
                }
                return;
            }
            if (creep.room.name !== targetRoom) {
                creep.moveTo(new RoomPosition(25, 25, targetRoom), { visualizePathStyle: { stroke: '#ffffff' }, reusePath: 50 });
                return;
            }

            const source = chooseSource(creep);
            if (!source) {
                creep.say('No Source');
                return;
            }

            // Find or create a container near the source
            let container = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: s => s.structureType === STRUCTURE_CONTAINER && s.pos.inRangeTo(source, 2)
            });

            if (container) {
                // Container exists: repair or deposit
                if (container.hits < container.hitsMax * 0.8) {
                    if (creep.repair(container) === ERR_NOT_IN_RANGE) {
                        if (creep.moveTo(container, { visualizePathStyle: { stroke: '#00ffcc' } }) === ERR_NO_PATH) {
                            creep.say('NoPath!');
                        }
                    }
                } else {
                    if (creep.transfer(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                        if (creep.moveTo(container, { visualizePathStyle: { stroke: '#00ffcc' } }) === ERR_NO_PATH) {
                            creep.say('NoPath!');
                        }
                    }
                }
            } else {
                // No container: build one
                let site = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES, {
                    filter: s => s.structureType === STRUCTURE_CONTAINER && s.pos.inRangeTo(source, 2)
                });

                if (site) {
                    if (creep.build(site) === ERR_NOT_IN_RANGE) {
                        if (creep.moveTo(site, { visualizePathStyle: { stroke: '#ffffff' } }) === ERR_NO_PATH) {
                            creep.say('NoPath!');
                        }
                    }
                } else {
                    // No site, create one. Find a valid spot next to the source.
                    const path = creep.room.findPath(creep.pos, source.pos, { ignoreCreeps: true, range: 1 });
                    const pos = path.length > 0 ? path[path.length - 1] :
                        creep.pos.inRangeTo(source, 1) ? creep.pos : null;
                    if (pos && pos.x > 0 && pos.x < 49 && pos.y > 0 && pos.y < 49) {
                        creep.room.createConstructionSite(pos.x, pos.y, STRUCTURE_CONTAINER);
                    }
                }
            }
        }
    }
};

// Spread miners over visible sources and repair duplicate legacy assignments.
function chooseSource(creep) {
    const sources = creep.room.find(FIND_SOURCES).sort((a, b) => a.id.localeCompare(b.id));
    if (!sources.length) return null;
    const counts = {};
    for (const source of sources) counts[source.id] = 0;
    const miners = Object.values(Game.creeps).filter(c => c.memory.role === 'remoteMiner' &&
        c.memory.targetRoom === creep.room.name && !c.memory.recycle);
    for (const miner of miners) {
        if (counts[miner.memory.sourceId] !== undefined) counts[miner.memory.sourceId]++;
    }
    const current = sources.find(source => source.id === creep.memory.sourceId);
    const minCount = Math.min(...Object.values(counts));
    const lowerNamedPeer = miners.some(c => c.name < creep.name &&
        c.memory.sourceId === creep.memory.sourceId);
    if (current && (counts[current.id] <= minCount + 1 || !lowerNamedPeer)) return current;
    const best = sources.sort((a, b) => counts[a.id] - counts[b.id] ||
        creep.pos.getRangeTo(a) - creep.pos.getRangeTo(b))[0];
    creep.memory.sourceId = best.id;
    return best;
}
