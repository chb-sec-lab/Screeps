/** Run only the selected reaction on compatible output labs. */
const production = require('utils.production');

module.exports = {
    run(room) {
        const layout = production.getLabLayout(room);
        const reaction = production.getReaction(room, layout);
        if (!reaction) return;
        const product = REACTIONS[reaction[0]][reaction[1]];
        if (layout.first.store.getUsedCapacity(reaction[0]) < 5 ||
            layout.second.store.getUsedCapacity(reaction[1]) < 5) return;
        for (const lab of layout.outputs) {
            if (lab.cooldown > 0 || lab.mineralType && lab.mineralType !== product) continue;
            if (lab.store.getFreeCapacity(product) >= 5) {
                lab.runReaction(layout.first, layout.second);
            }
        }
    }
};
