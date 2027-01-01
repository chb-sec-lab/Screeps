/** Conservative local lab and factory scheduling. Manual room jobs take precedence. */
const BASE_MINERALS = ['H', 'O', 'U', 'L', 'K', 'Z', 'X', 'G'];
let layoutCacheTick = -1;
let layoutCache = {};

function stock(room, resource) {
    return (room.storage && room.storage.store[resource] || 0) +
        (room.terminal && room.terminal.store[resource] || 0);
}

function inTransit(room, resource) {
    let amount = 0;
    for (const name in Game.creeps) {
        const creep = Game.creeps[name];
        if (creep.memory.role === 'chemist' && creep.memory.workRoom === room.name) {
            amount += creep.store[resource] || 0;
        }
    }
    return amount;
}

function computeLabLayout(room) {
    const labs = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_LAB });
    if (labs.length < 3) return null;

    const anchor = room.memory.labAnchor;
    if (anchor) {
        const first = labs.find(l => l.pos.x === anchor.x && l.pos.y === anchor.y + 1);
        const second = labs.find(l => l.pos.x === anchor.x + 1 && l.pos.y === anchor.y + 2);
        if (first && second) {
            const outputs = labs.filter(l => l.id !== first.id && l.id !== second.id &&
                l.pos.getRangeTo(first) <= 2 && l.pos.getRangeTo(second) <= 2);
            if (outputs.length) return { first, second, outputs };
        }
    }

    let best = null;
    for (let i = 0; i < labs.length; i++) {
        for (let j = i + 1; j < labs.length; j++) {
            const first = labs[i], second = labs[j];
            const outputs = labs.filter(l => l.id !== first.id && l.id !== second.id &&
                l.pos.getRangeTo(first) <= 2 && l.pos.getRangeTo(second) <= 2);
            if (outputs.length && (!best || outputs.length > best.outputs.length)) {
                best = { first, second, outputs };
            }
        }
    }
    return best;
}

function getLabLayout(room) {
    if (layoutCacheTick !== Game.time) {
        layoutCacheTick = Game.time;
        layoutCache = {};
    }
    if (!Object.prototype.hasOwnProperty.call(layoutCache, room.name)) {
        layoutCache[room.name] = computeLabLayout(room);
    }
    return layoutCache[room.name];
}

function getReaction(room, layout) {
    if (!layout || !room.storage && !room.terminal) return null;
    const manual = room.memory.reaction;
    if (Array.isArray(manual) && manual.length === 2) {
        return typeof REACTIONS !== 'undefined' && REACTIONS[manual[0]] &&
            REACTIONS[manual[0]][manual[1]] ? manual : null;
    }
    if (room.memory.autoIndustry === false || typeof REACTIONS === 'undefined' ||
        stock(room, RESOURCE_ENERGY) < 10000) return null;

    const active = room.memory.autoReaction;
    if (Array.isArray(active) && active.length === 2 &&
        REACTIONS[active[0]] && REACTIONS[active[0]][active[1]]) {
        const product = REACTIONS[active[0]][active[1]];
        const firstTotal = stock(room, active[0]) + layout.first.store.getUsedCapacity(active[0]) +
            inTransit(room, active[0]);
        const secondTotal = stock(room, active[1]) + layout.second.store.getUsedCapacity(active[1]) +
            inTransit(room, active[1]);
        if (firstTotal >= 505 && secondTotal >= 505 && stock(room, product) < 2000) return active;
    }
    delete room.memory.autoReaction;

    const choices = [];
    for (const first of BASE_MINERALS) {
        for (const second of BASE_MINERALS) {
            const product = REACTIONS[first] && REACTIONS[first][second];
            if (!product || stock(room, first) < 600 || stock(room, second) < 600) continue;
            if (stock(room, product) >= 2000) continue;
            choices.push({ first, second, product, amount: stock(room, first) + stock(room, second) });
        }
    }
    choices.sort((a, b) => stock(room, a.product) - stock(room, b.product) ||
        b.amount - a.amount || a.product.localeCompare(b.product));
    if (!choices.length) return null;
    room.memory.autoReaction = [choices[0].first, choices[0].second];
    return room.memory.autoReaction;
}

function getFactoryJob(room, factory) {
    if (!factory || !room.storage && !room.terminal || typeof COMMODITIES === 'undefined') return null;
    const manual = room.memory.factoryJob;
    if (manual && manual.produce) {
        const recipe = COMMODITIES[manual.produce];
        if (!recipe || !recipe.components) return null;
        const components = Object.assign({}, recipe.components);
        for (const resource in manual.components || {}) {
            components[resource] = Math.max(components[resource] || 0, manual.components[resource]);
        }
        return { produce: manual.produce, components };
    }
    if (room.memory.autoIndustry === false) return null;

    const active = room.memory.autoFactoryJob;
    const activeRecipe = active && COMMODITIES[active];
    const activeIngredients = activeRecipe && activeRecipe.components &&
        Object.keys(activeRecipe.components).filter(r => r !== RESOURCE_ENERGY);
    if (activeRecipe && activeRecipe.components && stock(room, active) < 2000 &&
        Object.keys(activeRecipe.components).every(r => {
            const reserve = r === RESOURCE_ENERGY ? (activeIngredients.length ? 50000 : 150000) : 2500;
            return stock(room, r) + (factory.store[r] || 0) + inTransit(room, r) >=
                activeRecipe.components[r] + reserve;
        })) {
        return { produce: active, components: activeRecipe.components };
    }
    delete room.memory.autoFactoryJob;

    const choices = [];
    for (const product in COMMODITIES) {
        const recipe = COMMODITIES[product];
        if (!recipe.components || recipe.level && recipe.level !== factory.level) continue;
        const ingredients = Object.keys(recipe.components).filter(r => r !== RESOURCE_ENERGY);
        if (ingredients.length > 1 || ingredients.some(r => !BASE_MINERALS.includes(r))) continue;
        if (stock(room, product) >= 2000) continue;
        const energy = stock(room, RESOURCE_ENERGY);
        if (energy < (ingredients.length ? 50000 : 150000)) continue;
        if (ingredients.some(r => stock(room, r) < Math.max(3000, recipe.components[r] * 3))) continue;
        choices.push({ produce: product, components: recipe.components,
            surplus: ingredients.length ? stock(room, ingredients[0]) : energy - 150000 });
    }
    choices.sort((a, b) => b.surplus - a.surplus || a.produce.localeCompare(b.produce));
    if (!choices.length) return null;
    room.memory.autoFactoryJob = choices[0].produce;
    return { produce: choices[0].produce, components: choices[0].components };
}

function getNukerSupply(room) {
    if (room.memory.armNuker !== true) return null;
    const nuker = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_NUKER })[0];
    if (!nuker) return null;
    if (nuker.store.getFreeCapacity(RESOURCE_GHODIUM) > 0 &&
        stock(room, RESOURCE_GHODIUM) + inTransit(room, RESOURCE_GHODIUM) > 0) {
        return { nuker, resource: RESOURCE_GHODIUM };
    }
    if (nuker.store.getFreeCapacity(RESOURCE_ENERGY) > 0 &&
        stock(room, RESOURCE_ENERGY) + inTransit(room, RESOURCE_ENERGY) > 50000) {
        return { nuker, resource: RESOURCE_ENERGY };
    }
    return null;
}

function getPowerSpawnSupply(room) {
    if (room.memory.processPower !== true) return null;
    const powerSpawn = room.find(FIND_MY_STRUCTURES, {
        filter: s => s.structureType === STRUCTURE_POWER_SPAWN
    })[0];
    if (!powerSpawn) return null;
    const powerAvailable = (powerSpawn.store[RESOURCE_POWER] || 0) +
        stock(room, RESOURCE_POWER) + inTransit(room, RESOURCE_POWER);
    const energyAvailable = stock(room, RESOURCE_ENERGY) + inTransit(room, RESOURCE_ENERGY) > 50000;
    if (powerSpawn.store[RESOURCE_ENERGY] < 1000 && energyAvailable &&
        powerSpawn.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
        return { powerSpawn, resource: RESOURCE_ENERGY };
    }
    if (powerAvailable <= 0) return null;
    if (powerSpawn.store.getFreeCapacity(RESOURCE_POWER) > 0 &&
        stock(room, RESOURCE_POWER) + inTransit(room, RESOURCE_POWER) > 0) {
        return { powerSpawn, resource: RESOURCE_POWER };
    }
    if (powerSpawn.store.getFreeCapacity(RESOURCE_ENERGY) > 0 && energyAvailable) {
        return { powerSpawn, resource: RESOURCE_ENERGY };
    }
    return null;
}

function getPowerSpawnStatus(room) {
    const powerSpawn = room.find(FIND_MY_STRUCTURES, {
        filter: s => s.structureType === STRUCTURE_POWER_SPAWN
    })[0];
    if (!powerSpawn) return null;
    const energyStock = stock(room, RESOURCE_ENERGY);
    const powerStock = stock(room, RESOURCE_POWER);
    const energy = powerSpawn.store[RESOURCE_ENERGY] || 0;
    const power = powerSpawn.store[RESOURCE_POWER] || 0;
    const enabled = room.memory.processPower === true;
    let state = 'disabled';
    if (enabled && energyStock <= 50000) state = 'energyReserve';
    else if (enabled && energy < 1000) state = 'loadingEnergy';
    else if (enabled && power + powerStock === 0) state = 'noPower';
    else if (enabled && power === 0) state = 'loadingPower';
    else if (enabled) state = 'ready';
    return { energy, power, energyStock, powerStock, enabled, state,
        chemists: Object.values(Game.creeps).filter(c => c.memory.role === 'chemist' &&
            c.memory.workRoom === room.name && !c.memory.recycle).length };
}

function hasWork(room) {
    if (!room.storage && !room.terminal) return false;
    const layout = getLabLayout(room);
    const factory = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
    if (getReaction(room, layout) || getFactoryJob(room, factory) || getNukerSupply(room) ||
        getPowerSpawnSupply(room)) return true;
    if (layout && [layout.first, layout.second, ...layout.outputs].some(l =>
        Object.keys(l.store).some(r => r !== RESOURCE_ENERGY && l.store[r] > 0))) return true;
    return !!(factory && Object.keys(factory.store).some(r => r !== RESOURCE_ENERGY && factory.store[r] > 0));
}

module.exports = { stock, getLabLayout, getReaction, getFactoryJob, getNukerSupply,
    getPowerSpawnSupply, getPowerSpawnStatus, hasWork };
