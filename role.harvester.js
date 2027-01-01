/**
 * role.harvester.js - SCOS v6.2.0
 * Fix: Strict Delivery Priority (Extensions > Storage > Containers)
 */
const survival = require('utils.survival');
const harvesting = require('utils.harvesting');

module.exports = {
    run: function(creep) {
        // Auto-Recycle Reset Logic
        if (creep.memory.lastIdleTick !== Game.time - 1) {
            creep.memory.idleCount = 0;
        }

        // Clear unreachable target if the timeout has expired
        if (creep.memory.unreachableTimeout && Game.time >= creep.memory.unreachableTimeout) {
            creep.memory.unreachableTargetId = null;
            creep.memory.unreachableTimeout = null;
        }

        // --- UNIVERSAL SURVIVAL ---
        if (survival.fleeFromHostiles(creep)) return;

        const targetRoom = creep.memory.targetRoom;
        if (targetRoom && creep.room.name !== targetRoom) {
            creep.moveTo(new RoomPosition(25, 25, targetRoom), { visualizePathStyle: { stroke: '#ffaa00' }, reusePath: 50 });
            return;
        }
        
        // --- BORDER BOUNCE FIX ---
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, creep.room.name));
            return;
        }

        // --- State Machine ---
        if (creep.memory.working && creep.store.getUsedCapacity() === 0) {
            creep.memory.working = false;
            creep.say('Harvest');
        }
        if (!creep.memory.working && creep.store.getFreeCapacity() === 0) {
            creep.memory.working = true;
            creep.say('Deliver');
        }
        const assignedSource = creep.memory.targetSourceId ?
            Game.getObjectById(creep.memory.targetSourceId) : null;
        if (!creep.memory.working && creep.store.getUsedCapacity() > 0 &&
            (!assignedSource || assignedSource.energy === 0)) {
            creep.memory.working = true;
        }

        if (!creep.memory.working) {
            // --- HARVEST LOGIC ---
            let source = assignedSource && assignedSource.room &&
                assignedSource.room.name === creep.room.name ? assignedSource : null;

            // Keep a valid assignment through regeneration instead of crowding
            // another source as soon as this one is temporarily empty.
            if (!source) {
                delete creep.memory.targetSourceId;
                source = pickBestSource(creep);
                if (source) {
                    creep.memory.targetSourceId = source.id;
                }
            }

            if (source) {
                // If the chosen source is STILL empty (meaning all sources are depleted), wait nearby.
                // This prevents the creep from getting stuck trying to harvest from an empty source.
                if (source.energy === 0) {
                    creep.say('Wait:Nrg');
                    if (!creep.pos.inRangeTo(source, 2)) {
                        creep.moveTo(source, { range: 2, visualizePathStyle: { stroke: '#555555' } });
                    }
                } else {
                    // Otherwise, harvest it.
                    if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
                        if (creep.moveTo(source, { visualizePathStyle: { stroke: '#ffaa00' } }) === ERR_NO_PATH) {
                            creep.say('NoPath:Src');
                            // Blacklist this source for a short time
                            creep.memory.unreachableTargetId = source.id;
                            creep.memory.unreachableTimeout = Game.time + 5;
                            creep.memory.targetSourceId = null; // Force re-evaluation
                        }
                    }
                }
            } else {
                // If no sources are available at all, wait near controller.
                creep.say('Idle:NoSrc');
                if (creep.room.controller) {
                    if (!creep.pos.inRangeTo(creep.room.controller, 5)) {
                        creep.moveTo(creep.room.controller, { range: 5 });
                    }
                }
            }
        } else {
            // --- DELIVERY LOGIC ---
            let target = null;

            // 1. Priority: Adjacent Links or Containers (Stationary mining)
            target = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => s.id !== creep.memory.unreachableTargetId && (s.structureType === STRUCTURE_LINK || s.structureType === STRUCTURE_CONTAINER) &&
                               s.store.getFreeCapacity(RESOURCE_ENERGY) > 0 && 
                               creep.pos.inRangeTo(s, 3)
            });

            // 2. Priority: Spawns & Extensions (Keeps the room alive)
            if (!target) {
                target = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                    ignoreCreeps: true,
                    filter: (s) => s.id !== creep.memory.unreachableTargetId && (s.structureType === STRUCTURE_EXTENSION || s.structureType === STRUCTURE_SPAWN) &&
                                   s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
                });
            }

            // 3. Priority: Storage
            if (!target && creep.room.storage && creep.room.storage.store.getFreeCapacity(RESOURCE_ENERGY) > 0 && creep.room.storage.id !== creep.memory.unreachableTargetId) {
                target = creep.room.storage;
            }

            if (target) {
                if (creep.transfer(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    if (creep.moveTo(target, { visualizePathStyle: { stroke: '#ffffff' } }) === ERR_NO_PATH) {
                        creep.say('NoPath:Del');
                        creep.memory.unreachableTargetId = target.id;
                        creep.memory.unreachableTimeout = Game.time + 10;
                    }
                }
            } else {
                // 4. Fallback: If EVERYTHING is full, help upgrade the controller to prevent idling.
                // ONLY do this in owned rooms to prevent wandering off to other rooms!
                if (creep.room.controller && creep.room.controller.my) {
                    creep.say('Aux:Upg');
                    if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
                        if (creep.moveTo(creep.room.controller, { visualizePathStyle: { stroke: '#ffff00' } }) === ERR_NO_PATH) {
                            creep.say('NoPath:Ctrl');
                            creep.memory.unreachableTargetId = creep.room.controller.id;
                            creep.memory.unreachableTimeout = Game.time + 10;
                        }
                    }
                } else {
                    creep.drop(RESOURCE_ENERGY);
                    creep.say('Drop');
                }
            }
        }
    }
};

/** Assign a source according to its usable slots and local worker demand. */
function pickBestSource(creep) {
    const sources = creep.room.find(FIND_SOURCES);
    if (!sources.length) return null;
    const plans = harvesting.getLocalPlans(creep.room).filter(plan => plan.desired > 0);
    const assigned = {};
    for (const other of Object.values(Game.creeps)) {
        if (other.name !== creep.name && other.memory.role === 'harvester' &&
            other.memory.targetRoom === creep.room.name && !other.memory.recycle &&
            other.memory.targetSourceId) {
            assigned[other.memory.targetSourceId] = (assigned[other.memory.targetSourceId] || 0) + 1;
        }
    }
    plans.sort((a, b) => (assigned[a.sourceId] || 0) / a.desired -
        (assigned[b.sourceId] || 0) / b.desired ||
        creep.pos.getRangeTo(Game.getObjectById(a.sourceId)) -
        creep.pos.getRangeTo(Game.getObjectById(b.sourceId)));
    return plans.length ? Game.getObjectById(plans[0].sourceId) :
        creep.pos.findClosestByRange(sources);
}
