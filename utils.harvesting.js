/** Room-specific source plans for local harvesters. */
function getLocalPlans(room) {
    const terrain = Game.map.getRoomTerrain(room.name);
    const structures = room.find(FIND_STRUCTURES);
    const buffers = structures.filter(s => s.structureType === STRUCTURE_CONTAINER ||
        s.structureType === STRUCTURE_LINK);
    const blocked = new Set(structures.filter(s => s.structureType !== STRUCTURE_ROAD &&
        s.structureType !== STRUCTURE_CONTAINER &&
        !(s.structureType === STRUCTURE_RAMPART && (s.my || s.isPublic)))
        .map(s => `${s.pos.x}:${s.pos.y}`));
    return room.find(FIND_SOURCES).map(source => {
        let slots = 0;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const x = source.pos.x + dx;
                const y = source.pos.y + dy;
                if (x < 1 || x > 48 || y < 1 || y > 48) continue;
                if (terrain.get(x, y) !== TERRAIN_MASK_WALL && !blocked.has(`${x}:${y}`)) slots++;
            }
        }
        const buffered = buffers.some(s => s.pos.inRangeTo(source, 1));
        const canUseFullHarvester = room.energyCapacityAvailable >= 700;
        return { sourceId: source.id, slots, buffered,
            desired: Math.min(slots, buffered && canUseFullHarvester ? 1 : 2),
            harvestMode: buffered ? 'buffered' : 'shuttle' };
    });
}

/** Plan one accessible source container in a cramped, energy-starved colony. */
function planSourceBuffer(room) {
    if (!room.controller || !room.controller.my || room.controller.level < 2 ||
        room.energyAvailable >= room.energyCapacityAvailable * 0.25 ||
        Object.keys(Game.constructionSites).length >= 80) return false;
    const anchor = room.storage || room.find(FIND_MY_SPAWNS)[0];
    if (!anchor) return false;
    for (const plan of getLocalPlans(room)) {
        if (plan.buffered || plan.slots > 2) continue;
        const source = Game.getObjectById(plan.sourceId);
        if (!source || source.pos.findInRange(FIND_CONSTRUCTION_SITES, 1, {
            filter: s => s.structureType === STRUCTURE_CONTAINER
        }).length) continue;
        const path = room.findPath(anchor.pos, source.pos, {
            ignoreCreeps: true, range: 1, maxOps: 2000
        });
        if (!path.length) continue;
        const step = path[path.length - 1];
        if (room.createConstructionSite(step.x, step.y, STRUCTURE_CONTAINER) === OK) return true;
    }
    return false;
}

module.exports = { getLocalPlans, planSourceBuffer };
