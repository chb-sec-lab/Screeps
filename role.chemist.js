/** Local technician for lab reagents, energy and factory ingredients/products. */
const survival = require('utils.survival');
const production = require('utils.production');

function sourceFor(room, resource) {
    const sources = resource === RESOURCE_ENERGY ? [room.storage, room.terminal] :
        [room.terminal, room.storage];
    return sources.find(s => s && s.store[resource] > 0);
}

function sinkFor(room, resource) {
    return [room.terminal, room.storage].find(s => s && s.store.getFreeCapacity(resource) > 0);
}

function act(creep, action, target, resource) {
    const result = creep[action](target, resource);
    if (result === ERR_NOT_IN_RANGE) creep.moveTo(target);
    return result;
}

module.exports = {
    run(creep) {
        if (survival.fleeFromHostiles(creep)) return;
        const workRoom = creep.memory.workRoom || creep.room.name;
        if (creep.room.name !== workRoom) {
            creep.moveTo(new RoomPosition(25, 25, workRoom), { reusePath: 30 });
            return;
        }

        const room = creep.room;
        const layout = production.getLabLayout(room);
        const labs = layout ? [layout.first, layout.second, ...layout.outputs] : [];
        const factory = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
        const reaction = production.getReaction(room, layout);
        const job = production.getFactoryJob(room, factory);
        const nukerSupply = production.getNukerSupply(room);
        const powerSupply = production.getPowerSpawnSupply(room);

        // Always finish a delivery before collecting another resource.
        const carried = Object.keys(creep.store).find(r => creep.store[r] > 0);
        if (carried) {
            if (creep.memory.deliveryTarget === 'nuker' && nukerSupply &&
                nukerSupply.resource === carried &&
                nukerSupply.nuker.store.getFreeCapacity(carried) > 0) {
                if (act(creep, 'transfer', nukerSupply.nuker, carried) === OK) {
                    delete creep.memory.deliveryTarget;
                    creep.memory.specialSupplyAfter = Game.time + 5;
                }
                return;
            }
            if (creep.memory.deliveryTarget === 'powerSpawn' && room.memory.processPower === true) {
                const powerSpawn = room.find(FIND_MY_STRUCTURES, {
                    filter: s => s.structureType === STRUCTURE_POWER_SPAWN
                })[0];
                if (powerSpawn && powerSpawn.store.getFreeCapacity(carried) > 0) {
                    if (act(creep, 'transfer', powerSpawn, carried) === OK) {
                        delete creep.memory.deliveryTarget;
                        creep.memory.specialSupplyAfter = Game.time + 5;
                    }
                    return;
                }
            }
            if (reaction && layout) {
                const input = carried === reaction[0] ? layout.first :
                    carried === reaction[1] ? layout.second : null;
                if (input && input.store.getUsedCapacity(carried) < 2000 &&
                    input.store.getFreeCapacity(carried) > 0) {
                    act(creep, 'transfer', input, carried);
                    return;
                }
            }
            if (job && factory && job.components[carried] &&
                (factory.store[carried] || 0) < job.components[carried] &&
                factory.store.getFreeCapacity(carried) > 0) {
                act(creep, 'transfer', factory, carried);
                return;
            }
            const sink = sinkFor(room, carried);
            if (sink) act(creep, 'transfer', sink, carried);
            else creep.say('No Sink');
            return;
        }
        if (creep.memory.deliveryTarget === 'nuker' && !nukerSupply ||
            creep.memory.deliveryTarget === 'powerSpawn' && !powerSupply) {
            delete creep.memory.deliveryTarget;
        }

        // Reserve alternating idle turns for high-RCL supply, even while
        // continuously running labs or factories leave products to collect.
        const specialSupply = (creep.memory.deliveryTarget === 'nuker' && nukerSupply) ||
            (creep.memory.deliveryTarget === 'powerSpawn' && powerSupply) ||
            (nukerSupply && powerSupply ?
                (Math.floor(Game.time / 2) % 2 === 0 ? nukerSupply : powerSupply) :
                nukerSupply || powerSupply);
        if (specialSupply && (creep.memory.deliveryTarget ||
            Game.time % 2 === 0 && Game.time >= (creep.memory.specialSupplyAfter || 0))) {
            const source = sourceFor(room, specialSupply.resource);
            if (source) {
                const result = act(creep, 'withdraw', source, specialSupply.resource);
                if (result === OK || result === ERR_NOT_IN_RANGE) {
                    creep.memory.deliveryTarget = specialSupply.nuker ? 'nuker' : 'powerSpawn';
                }
                return;
            }
        }

        // Remove products and leftovers before refilling inputs.
        if (factory) {
            const output = Object.keys(factory.store).find(r => r !== RESOURCE_ENERGY &&
                factory.store[r] > 0 && (!job || r === job.produce || !job.components[r]));
            if (output) {
                act(creep, 'withdraw', factory, output);
                return;
            }
        }
        for (const lab of labs) {
            const resource = Object.keys(lab.store).find(r => r !== RESOURCE_ENERGY && lab.store[r] > 0);
            const isInput = lab.id === layout.first.id || lab.id === layout.second.id;
            const expected = lab.id === layout.first.id ? reaction && reaction[0] :
                reaction && reaction[1];
            if (resource && (!isInput || resource !== expected)) {
                act(creep, 'withdraw', lab, resource);
                return;
            }
        }

        if (reaction && layout) {
            const inputs = [[layout.first, reaction[0]], [layout.second, reaction[1]]];
            for (const [lab, resource] of inputs) {
                const source = sourceFor(room, resource);
                if (source && lab.store.getUsedCapacity(resource) < 2000 &&
                    lab.store.getFreeCapacity(resource) > 0) {
                    act(creep, 'withdraw', source, resource);
                    return;
                }
            }
        }

        if (job && factory) {
            for (const resource in job.components) {
                const source = sourceFor(room, resource);
                if (source && (factory.store[resource] || 0) < job.components[resource] &&
                    factory.store.getFreeCapacity(resource) > 0) {
                    act(creep, 'withdraw', source, resource);
                    return;
                }
            }
        }

        creep.say('Idle:Chem');
        creep.memory.idleCount = (creep.memory.idleCount || 0) + 1;
        if (!production.hasWork(room) && creep.memory.idleCount > 150) creep.memory.recycle = true;
    }
};
