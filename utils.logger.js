/**
 * utils.logger.js - SCOS v6.0.0
 * Updated: 2026-02-11 20:34 CET (Amsterdam)
 * Role: High-Visibility Diagnostics
 */
module.exports = {
    log: function(msg, type = 'info') {
        console.log(msg);
    },
    
    report: function(stats) {
        if (Game.time % 20 !== 0) return;
        
        console.log(`--- SCOS HEARTBEAT ${Game.time} ---`);
        
        // GLOBAL LINE
        const cpu = stats.cpu ? stats.cpu.toFixed(1) : '0.0';
        const bucketStr = stats.bucket === 10000 ? `10k` : stats.bucket;
        const recycleStr = stats.recycling > 0 ? ` | ♻️ ${stats.recycling} recycling` : '';
        const creditsStr = stats.credits !== undefined ? ` | 💰 ${Math.floor(stats.credits).toLocaleString()}c (+${Math.floor(stats.earned || 0)})` : '';

        console.log(`🌍 GLOBAL | Pop: ${stats.pop}/${stats.cap} | CPU: ${cpu}/${stats.cpuLimit || '?'} (Bucket: ${bucketStr})${creditsStr}${recycleStr}`);

        // QUEUE LINE
        const queueInfo = (stats.queue && stats.queue.length) ? stats.queue.slice(0, 5).join(' ➔ ') : 'clear';
        console.log(`📋 QUEUE  | ${queueInfo}`);

        const expansion = stats.expansion;
        if (expansion) {
            const pioneerInfo = expansion.pioneers.slice(0, 2)
                .map(p => `${p.state}@${p.room}`).join(', ');
            const mission = expansion.target ? `${expansion.target} ${expansion.stage}` :
                expansion.stage + (expansion.candidateReason ? ` (${expansion.candidateReason})` : '');
            const scanAge = expansion.candidatesUpdated === null ? 'never' :
                `${Game.time - expansion.candidatesUpdated}t`;
            console.log(`🚀 EXPAND | GCL ${expansion.owned}/${expansion.gcl} | ${mission} | candidates ${expansion.eligible}/${expansion.candidates} | scan ${scanAge}` +
                (pioneerInfo ? ` | pioneers ${pioneerInfo}` : '') +
                (expansion.stage === 'buildSpawn' ? ` | spawn sites ${expansion.spawnSites}` : ''));
        }

        for (const entry of stats.powerSpawns || []) {
            const status = entry.status;
            console.log(`⚡ POWER  | ${entry.room} ${status.state} | E ${status.energy} (stock ${status.energyStock}) | P ${status.power} (stock ${status.powerStock}) | chemists ${status.chemists}`);
        }

        // DEADLOCK LINE (Nur sichtbar im Notfall)
        if (stats.deadlocks && stats.deadlocks.length > 0) {
            console.log(`💀 DEADLOCK| Starvation detected in: ${[...new Set(stats.deadlocks)].join(', ')}! Priority Spawns blocked.`);
        }

        // WISHLIST LINE
        if (Memory.empire && Memory.empire.wishlist && Memory.empire.wishlist.length > 0) {
            console.log(`🎯 WISH   | ${Memory.empire.wishlist.join(', ')}`);
        }

        // DEFENSE LINE
        const def = stats.defense;
        if (def && def.active && def.alerts.length > 0) {
            const alertSummary = def.alerts.map(a => `${a.room}(${a.threat})`).join(', ');
            console.log(`🚨 DEFENSE| Hostiles detected in: ${alertSummary}`);
        }

        // ROOMS
        if (stats.rooms && stats.rooms.length) {
            stats.rooms.forEach(r => {
                let rclStr = 'Unclaimed';
                if (r.my) rclStr = `RCL ${r.rcl}`;
                else if (r.reservation) rclStr = `Res: ${r.reservation}`;

                const spawnStr = r.spawns.length > 0 ? r.spawns.join(', ') : 'No Spawns';
                
                console.log(`[${r.label}] ${r.name} (${rclStr} | ${r.phase}) | NRG: ${r.nrg}/${r.cap} | Spawns: ${spawnStr} | TTL: ${r.ttl}`);
                console.log(`  └─ ${r.roles}`);
            });
        }
    },

    auditTactical: function(snapshot) {
        console.log(
            `AUDIT-T ${snapshot.tick} | ENERGY ${snapshot.totalBufferedEnergy} | HOSTILES ${snapshot.totalHostiles} | SPAWN ${snapshot.spawnBusy}/${snapshot.spawnTotal}`
        );
    },

    auditStrategic: function(snapshot) {
        console.log(`--- STRATEGIC AUDIT ${snapshot.tick} ---`);
        console.log(
            `COLONY energyBuffered=${snapshot.totalBufferedEnergy} hostiles=${snapshot.totalHostiles} population=${snapshot.population}`
        );
        snapshot.rooms.forEach(room => {
            console.log(
                `ROOM ${room.name} vis:${room.visible ? 'Y' : 'N'} nrg:${room.energyAvailable}/${room.energyCapacity} buffer:${room.bufferedEnergy} hostiles:${room.hostiles} rampartsLow:${room.lowRamparts}`
            );
        });
    }
};
