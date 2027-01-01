/**
 * structure.factory.js - SCOS Factory Production
 * Produces a manual or conservative automatic commodity job.
 */
const production = require('utils.production');

module.exports = {
    run: function(factory) {
        if (factory.cooldown > 0) return;

        const job = production.getFactoryJob(factory.room, factory);
        if (!job) return;
        const recipe = COMMODITIES[job.produce];

        for (const component in recipe.components) {
            if ((factory.store[component] || 0) < recipe.components[component]) return;
        }
        factory.produce(job.produce);
    }
};
