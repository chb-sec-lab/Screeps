/**
 * structure.factory.js - SCOS Factory Production
 * Steuert die Produktion basierend auf Memory-Flags.
 */
module.exports = {
    run: function(factory) {
        if (factory.cooldown > 0) return;

        const job = factory.room.memory.factoryJob;
        if (!job || !job.produce) return;

        // Prüfen, ob alle benötigten Komponenten vorhanden sind
        let canProduce = true;
        for (const component in job.components) {
            if ((factory.store[component] || 0) < job.components[component]) {
                canProduce = false;
                break;
            }
        }

        if (canProduce) factory.produce(job.produce);
    }
};