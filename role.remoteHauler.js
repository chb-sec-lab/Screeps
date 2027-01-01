/**
 * role.remoteHauler.js - SCOS v9.1.0
 * This is a dedicated hauler for remote mining operations.
 * UPDATE: Added pre-entry danger check to prevent entering hostile rooms.
 * Its ONLY job is to move energy from a remote room to a core base.
 */
const rooms = require('config.rooms');
const survival = require('utils.survival');

module.exports = {
    run: function(creep) {
        // --- UNIVERSAL SURVIVAL: First action is to check for threats in the CURRENT room ---
        if (survival.fleeFromHostiles(creep)) return;

        // Clear unreachable target if the timeout has expired
        if (creep.memory.unreachableTimeout && Game.time >= creep.memory.unreachableTimeout) {
            creep.memory.unreachableTargetId = null;
            creep.memory.unreachableTimeout = null;
        }

        // --- BORDER BOUNCE FIX ---
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 5 });
            return;
        }

        // --- State Machine ---
        if (creep.memory.working && creep.store.getUsedCapacity() === 0) {
            creep.memory.working = false;
            creep.say('Get Nrg');
        }
        if (!creep.memory.working && creep.store.getFreeCapacity() === 0) {
            creep.memory.working = true;
            creep.say('Deliver');
        }

        const homeRoom = creep.memory.homeRoom;
        const targetRoom = creep.memory.targetRoom;
        if (!targetRoom || !homeRoom) {
            creep.say('ERR:CFG');
            return;
        }

        // --- BORDER BOUNCE FIX ---
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 5 });
            return;
        }

        // Pre-flight healing check in home room
        if (creep.hits < creep.hitsMax && creep.room.name === homeRoom) {
            creep.say('Wait:Heal');
            return;
        }

        // --- Core Logic ---
        if (creep.memory.working) {
            // --- DELIVER MODE ---
            // Check if homeRoom is dangerous before entering
            if (creep.room.name !== homeRoom && survival.isRoomDangerous(homeRoom)) {
                creep.say('Wait:Home');
                // Move to a safe spot in current room and wait
                if (!creep.pos.inRangeTo(new RoomPosition(25, 25, creep.room.name), 5)) {
                    creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 10 });
                }
                return;
            }
            if (creep.room.name !== homeRoom) {
                creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 10, visualizePathStyle: { stroke: '#ffffff' } });
                return;
            }


            // --- DELIVERY LOGIC (mit Edge-Link Priorität) ---
            let target = null;

            // P0: Edge-Link (Höchste Priorität, um Laufwege zu verkürzen)
            const exitDir = creep.room.findExitTo(targetRoom);
            if (exitDir) {
                const exits = creep.room.find(exitDir);
                if (exits.length > 0) {
                    const closestExit = creep.pos.findClosestByRange(exits);
                    if (closestExit) {
                        target = closestExit.findClosestByRange(FIND_STRUCTURES, {
                            filter: s => s.structureType === STRUCTURE_LINK &&
                                         s.pos.inRangeTo(closestExit, 5) &&
                                         s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
                        });
                    }
                }
            }

            // P1: Spawns & Extensions (Fallback, falls kein Edge-Link da ist)
            if (!target) {
                target = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                    filter: s => s.id !== creep.memory.unreachableTargetId &&
                                 (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) &&
                                 s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
                });
            }
            // P2: Towers
            if (!target) {
                target = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                    filter: s => s.id !== creep.memory.unreachableTargetId && s.structureType === STRUCTURE_TOWER && s.store.getFreeCapacity(RESOURCE_ENERGY) > 200
                });
            }
            // P3: Storage
            if (!target && creep.room.storage) {
                target = creep.room.storage;
                if (target.id === creep.memory.unreachableTargetId || target.store.getFreeCapacity(RESOURCE_ENERGY) === 0) target = null;
            }

            if (target) {
                if (creep.transfer(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    const moveResult = creep.moveTo(target, { reusePath: 5, visualizePathStyle: { stroke: '#ffffff' } });
                    if (moveResult === ERR_NO_PATH) {
                        creep.say('NoPath!');
                        creep.memory.unreachableTargetId = target.id;
                        creep.memory.unreachableTimeout = Game.time + 10;
                    }
                }
            } else {
                creep.say('Idle:Full');
            }
        } else {
            // --- WITHDRAW MODE ---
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
                creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath: 10, visualizePathStyle: { stroke: '#ffaa00' } });
                return;
            }
            // Pickup priorities: Drops > Containers
            let target = creep.pos.findClosestByRange(FIND_DROPPED_RESOURCES, { filter: r => r.id !== creep.memory.unreachableTargetId && r.resourceType === RESOURCE_ENERGY && r.amount > 100 });
            if (!target) {
                target = creep.pos.findClosestByRange(FIND_STRUCTURES, { filter: s => s.id !== creep.memory.unreachableTargetId && s.structureType === STRUCTURE_CONTAINER && s.store[RESOURCE_ENERGY] > 200 });
            }
            if (target) {
                const res = (target.amount !== undefined) ? creep.pickup(target) : creep.withdraw(target, RESOURCE_ENERGY);
                if (res === ERR_NOT_IN_RANGE) {
                    const moveResult = creep.moveTo(target, { reusePath: 5, visualizePathStyle: { stroke: '#ffaa00' } });
                    if (moveResult === ERR_NO_PATH) {
                        creep.say('NoPath!');
                        creep.memory.unreachableTargetId = target.id;
                        creep.memory.unreachableTimeout = Game.time + 10;
                    }
                }
            } else {
                creep.say('Wait:Nrg');
            }
        }
    }
};