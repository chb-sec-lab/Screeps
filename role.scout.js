/**
 * role.scout.js - SCOS Mapper
 * Deckt neue Räume auf und trägt sie in Memory.inventory ein.
 */
const inventory = require('utils.inventory');
const rooms = require('config.rooms');

module.exports = {
    run: function(creep) {
        // Auto-Recycle Reset Logic
        if (creep.memory.lastIdleTick !== Game.time - 1) creep.memory.idleCount = 0;

        // Record units, structures, ownership and minerals before an escape or attack.
        if (creep.memory.lastRoom !== creep.room.name) {
            inventory.scanRoom(creep.room);
            creep.memory.lastRoom = creep.room.name;
            creep.say('Scanning');
        }

        // --- ÜBERLEBENS-REFLEX (Flee) ---
        const roomIntel = Memory.inventory && Memory.inventory.rooms[creep.room.name];
        if (creep.hits < creep.hitsMax || roomIntel &&
            (roomIntel.hostileTowers > 0 || roomIntel.invaderCores > 0 || roomIntel.hostileCombatants > 0)) {
            creep.say('Flee:Enemy');
            if (Memory.inventory && Memory.inventory.rooms[creep.room.name]) {
                Memory.inventory.rooms[creep.room.name].dangerUntil = Game.time + 1500; // Raum für ~1 Stunde sperren
            }
            
            // --- RADAR-BASED ESCAPE ROUTE ---
            // Hochgradig CPU-optimierte Flucht vor allen Feinden/Türmen
            const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
            const towers = creep.room.find(FIND_HOSTILE_STRUCTURES, { filter: s => s.structureType === STRUCTURE_TOWER });
            const cores = creep.room.find(FIND_HOSTILE_STRUCTURES, { filter: s => s.structureType === STRUCTURE_INVADER_CORE });
            const threats = [...hostiles, ...towers, ...cores];
            
            if (threats.length > 0) {
                const goals = threats.map(t => ({ pos: t.pos, range: 10 }));
                const pathRes = PathFinder.search(creep.pos, goals, { flee: true, maxRooms: 2 });
                if (pathRes.path.length > 0) {
                    creep.move(creep.pos.getDirectionTo(pathRes.path[0]));
                }
            } else {
                const exit = creep.pos.findClosestByRange(FIND_EXIT);
                if (exit) creep.moveTo(exit, { visualizePathStyle: {stroke: '#ff0000'} });
            }

            creep.memory.targetRoom = null; // Ziel löschen, damit er nach der Flucht neu plant
            return;
        }

        // --- HARASSMENT PROTOCOL ---
        // Der Scout sucht aktiv nach schwachen Zielen wie Claimern oder unbewaffneten Arbeitern.
        const harassmentTargets = creep.room.find(FIND_HOSTILE_CREEPS, {
            filter: c => {
                if (rooms.ALLIES.includes(c.owner.username)) return false;
                const hasClaim = c.body.some(p => p.type === CLAIM);
                const hasWork = c.body.some(p => p.type === WORK);
                const hasAttack = c.body.some(p => p.type === ATTACK || p.type === RANGED_ATTACK);
                // Greife nur an, wenn das Ziel keine Angriffsteile hat.
                return (hasClaim || hasWork) && !hasAttack;
            }
        });

        if (harassmentTargets.length > 0) {
            const target = creep.pos.findClosestByRange(harassmentTargets);
            creep.say('Harass!');
            if (creep.rangedAttack(target) === ERR_NOT_IN_RANGE) {
                creep.moveTo(target, { visualizePathStyle: { stroke: '#ff0000' } });
            }
            return; // Wenn wir angreifen, machen wir nichts anderes.
        }

        // BORDER BOUNCE FIX
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, creep.room.name));
            return;
        }
        if (Game.cpu.bucket < 200 && Game.time % 10 !== 0) return;

        // Survey priority outposts and expansion rooms before resuming the frontier walk.
        const preferred = [...(rooms.PREFERRED_SCOUT_ROOMS || []),
            ...(rooms.PREFERRED_EXPANSION_ROOMS || [])].find(name => {
            const data = Memory.inventory && Memory.inventory.rooms && Memory.inventory.rooms[name];
            return (!data || Game.time - data.lastUpdated > 5000) &&
                !(rooms.BLACKLIST || []).includes(name) &&
                !(data && data.dangerUntil > Game.time);
        });
        if (preferred && creep.room.name !== preferred) {
            creep.memory.targetRoom = preferred;
            creep.moveTo(new RoomPosition(25, 25, preferred), { reusePath: 50 });
            return;
        }

        // --- 1.5. SIGN CONTROLLER ---
        // Wir signieren nur neutrale oder unsere eigenen Controller, um nicht in Feindmauern festzustecken
        if (creep.room.controller && (!creep.room.controller.owner || creep.room.controller.my)) {
            const currentSign = creep.room.controller.sign;
            
            // Wenn noch nicht von uns signiert, wähle einen zufälligen Spruch und signiere!
            if (!currentSign || currentSign.username !== creep.owner.username) {
                if (!creep.memory.signText) {
                    const jokes = [
                        "I'm just a lost Roomba. Beep boop. 🤖",
                        "Do you have a moment to talk about our lord and savior, the Source? ⚡",
                        "This sector looks nice, but the Wi-Fi is terrible. 📶",
                        "I was told there would be free energy here... 🔋",
                        "Just passing through! Nice roads you have here. 🛣️",
                        "404: Hostile intentions not found. 🕊️"
                    ];
                    creep.memory.signText = jokes[Math.floor(Math.random() * jokes.length)];
                }
                if (creep.signController(creep.room.controller, creep.memory.signText) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(creep.room.controller, { visualizePathStyle: {stroke: '#ffff00'}, reusePath: 20 });
                    return; // Blockiere das Weiterreisen, bis das Schild aufgestellt wurde!
                }
            } else {
                // Wenn erfolgreich signiert, Text für den nächsten Raum wieder vergessen
                creep.memory.signText = null;
            }
        }

        // 2. Nächstes Ziel suchen (ältester Scan)
        if (!creep.memory.targetRoom || creep.room.name === creep.memory.targetRoom) {
            const exits = Game.map.describeExits(creep.room.name);
            let bestRoom = null;
            let oldestScan = Infinity;

            for (const dir in exits) {
                const nextRoom = exits[dir];
                if (rooms.BLACKLIST && rooms.BLACKLIST.includes(nextRoom)) continue;

                const roomData = Memory.inventory && Memory.inventory.rooms[nextRoom];
                if (roomData) {
                    // Gefährliche Räume überspringen
                    if (roomData.dangerUntil && Game.time < roomData.dangerUntil) continue;
                    if (roomData.hostileTowers > 0 && !roomData.my && (Game.time - roomData.lastUpdated < 10000)) continue;
                }

                const scanTime = roomData ? roomData.lastUpdated : 0;
                
                if (scanTime < oldestScan) {
                    oldestScan = scanTime;
                    bestRoom = nextRoom;
                }
            }
            if (bestRoom) creep.memory.targetRoom = bestRoom;
        }

        if (creep.memory.targetRoom) {
            creep.moveTo(new RoomPosition(25, 25, creep.memory.targetRoom), { visualizePathStyle: {stroke: '#ff00ff'}, reusePath: 50 });
        }
    }
};
