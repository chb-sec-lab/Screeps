# System Manifest

[Hub](hub.html) | [Overview](overview.html) | [Manifest](manifest.html) | [Principles](principles.html) | [Architecture](architecture.html) | [Runbook](runbook.html) | [Observations](observations.md) | [Alerts](alerts.md)

## Purpose

Systemweite Richtlinien für Architekturgrenzen, Missionsprioritäten und operative Standards.

## Topology

Die folgenden Einträge stehen in der `registry` von `config.rooms.js`; sie belegen keinen aktuellen Besitz im Spiel:
- CORE: `W7N8` (Primärbasis, geräumig)
- CORE: `W7N7` (als Sekundärbasis konfiguriert)
- CORE: `W8N8` (Westliche Basis, 1 Quelle, enges Layout)
- REMOTE: `W6N8` (Östliche Mine, 1 Quelle, an W7N8 angebunden)
- REMOTE: `W8N7` (Westliche Mine, 1 Quelle, an W7N8 angebunden)
- REMOTE: `W9N6` (Neue südliche Mine, 2 Quellen, an W7N8 angebunden)
- BLACKLIST: `W6N6`, `W6N7` (nicht für Routing/Expansion vorgesehen)

## Operational Priorities

1.  Kontinuität der Wirtschaft hat Vorrang (`harvester`, `hauler`).
2.  Einhaltung der Missionsquoten durch Raumzuweisung.
3.  Bedrohungsgesteuerte Verteidigung vor nicht-kritischen Wachstumsarbeiten.
4.  Deterministisches, beobachtbares Verhalten vor Ad-hoc-Optimierung.

## Assignment Contract

- `builder`, `repairer`, `janitor`: `memory.workRoom` oder `memory.office`
- `upgrader`, `claimer`: `memory.targetRoom`
- `remoteMiner`, `remoteHauler`: `memory.targetRoom`, `memory.homeRoom`
- `mineralMiner`, `chemist`: `memory.workRoom`; Miner brauchen einen aktiven Extraktor und Mineralvorrat, Chemists einen Auftrag oder aufzuräumende Bestände.
- `pioneer`: `memory.targetRoom` (Claims room, builds first spawn, then recycles)
- Rollenmodule bleiben generisch und raumunabhängig.

## Erzwingung von Quoten (Evolution Protocol)

Das System verwendet das **Evolution Protocol** im `RoomManager`, das Arbeiterquoten aus RCL und Infrastruktur ableitet. Optionale Overrides in `config.rooms.js` und `config.roles.js` können die automatische Berechnung überschreiben.

- **Phase 1 (RCL 1-2 "Bootstrap"):** Fokus auf schnelles Wachstum mit vielen Buildern und Upgradern.
- **Phase 2 (RCL 3 "Basic Infra"):** Zwei Hauler und ein Repairer werden als Grundbedarf vorgesehen; Scavenger hängen von fallengelassener Energie ab.
- **Phase 3 (RCL 4+ "Empire"):** Reduzierung der Builder zugunsten einer stabilen Wirtschaft, die Remote-Mining und andere fortgeschrittene Operationen unterstützt.

- **Self-Healing Logistics:** Hauler- und Scavenger-Quoten skalieren automatisch nach oben, wenn lokale Container überlaufen (>1800 Energie) oder übermäßig viel fallengelassene Energie erkannt wird, wodurch manuelle Anpassungen pro Raum entfallen.
- **Fact-Based Scaling:** Ein Harvester mit fünf aktiven `WORK`-Teilen kann die normale Regeneration einer eigenen Quelle theoretisch vollständig ernten. Die effektive Leistung hängt zusätzlich davon ab, wie schnell er die Energie an einen Puffer oder Verbraucher abgibt.
- **Quellenspezifische Ernte:** `utils.harvesting` prüft pro eigener Quelle begehbare Nachbarfelder und einen direkt angrenzenden Link oder Container. Bei solchem Puffer und mindestens 700 Raum-Energiekapazität wird ein Harvester pro Quelle angefordert; sonst bis zu zwei, begrenzt durch begehbare Felder. Explizite `harvesters`-Overrides behalten Vorrang. Neue Harvester erhalten eine feste Quellzuweisung und bei längeren Lieferwegen mehr `CARRY`-Teile. Erschöpfte Quellen bleiben zugewiesen; bereits getragene Energie wird trotzdem ausgeliefert.
- **Remote-Quellen:** Remote-Miner verteilen sich über sichtbare Quellen. Eine doppelte alte Zuweisung wird vorsichtig auf eine weniger belegte Quelle umgelegt; ihre Gesamtzahl bleibt durch `Memory.remoteRooms` bestimmt.

Remote-Mining wird über `Memory.remoteRooms` gesteuert. Der `RemoteManager` fordert die benötigten `remoteMiner` und `remoteHauler` automatisch an. Verteidiger (`defender`) werden vom `DefenceManager` bei Bedarf mit hoher Priorität in die Spawn-Warteschlange geschoben.

## Expansionsrichtlinie

- Alle 1000 Ticks wählt `utils.expansion.js` bei freiem GCL einen Raum aus höchstens vier sicheren Raumübergängen Entfernung zu einer Basis mit Spawn und mindestens 900 Energie Kapazität.
- Kandidaten brauchen höchstens 20000 Ticks alte Scout-Daten und mindestens eine Quelle. Fremder Besitz oder fremde Reservierung, bekannte Feinde und Türme, aktive Gefahrenmarkierung, Blacklist und konfigurierte Remote-Räume schließen ein Ziel aus.
- Die Bewertung bevorzugt zwei Quellen, bisher fehlende Mineraltypen, kurze sichere Wege und Einträge in `Memory.empire.wishlist` oder `config.rooms.PREFERRED_EXPANSION_ROOMS`. `W9N8` ist derzeit als bevorzugtes Ziel konfiguriert; der Scout untersucht es bei veralteten Daten zuerst. Ein gültiges laufendes Ziel bleibt erhalten, sodass `W9N7` zunächst seinen ersten Spawn fertigstellt.
- Unter 2000 CPU-Bucket pausieren Kandidatenberechnung, neue Claims und gezielte Scout-Erkundung. Die bestehende Bootstrap-Mission läuft weiter; das HUD meldet ohne laufendes Ziel `cpuRecovery`. Der normale Expansionslauf beginnt wieder beim nächsten 1000-Tick-Termin nach der Erholung.
- `Boardroom` hält einen Scout nach der globalen Quote vor und fordert für das Ziel einen `pioneer` an. Nach dem Claim bleibt das Ziel aktiv, bis der erste Spawn gebaut ist. Wenn der letzte Pionier höchstens 400 Ticks Lebenszeit hat, wird ein Ersatz vor seinem Tod angefordert; erst nach Fertigstellung des Spawns kann ein neues Ziel gewählt werden. Eine alte Gefahrenmarkierung sperrt den Weg zu einem bereits eigenen Zielraum nicht mehr; aktuell sichtbare Feinde mit Kampf-, Heil-, Claim- oder Work-Teilen halten den Pionier vor dem Eintritt zurück.
- `Memory.inventory.rooms` speichert Besitzer, Reservierung, Restdauer und Gefahrenmarkierung. Remote-Reservierungen werden bei eigener Reservierung unter 1000 Restticks erneuert.
- Die Aufklärung speichert zusätzlich aktuelle feindliche Creeps, aktive Kampf-Creeps, ihre Besitzer und Invader Cores. `threatLastSeen` und `dangerUntil` bleiben nach Abzug der Gegner erhalten; aktuelle Beobachtung und Nachwirkzeit sind getrennte Signale.
- Alle 1000 Ticks enthält `Memory.empire.candidates` bis zu 50 bewertete Räume mit Quellen, Mineraltyp, Distanz, Score und Ausschlussgründen. Diese Liste wird auch bei vollem GCL erstellt; nur das Claimen wartet dann.

## Industriepolitik

- Ein `chemist` wird nur bei einem gültigen Auftrag oder bei aufzuräumenden Lab-/Fabrikbeständen angefordert. Er kann die Fabrik auch bedienen, wenn kein Lab-Anker gespeichert ist.
- Bei einer aktiven Reaktion füllt der Chemist Eingangs- und Ausgangslabore aus lokalen Energievorräten zunächst bis 200 Energie je Labor, sofern Storage und Terminal zusammen mehr als 10000 Energie haben. Danach lädt er Reagenzien. `industryStatus(roomName)` zeigt gebaute Labore, Lab-Baustellen, Limit, Energie und Mineralbestand, die Ladung jedes Chemists und dessen letzten Lieferfehler. Bei weniger als 2000 CPU-Bucket arbeitet ein vorhandener Chemist nur jeden fünften Tick; neue Chemists warten auf die Erholung.
- Manuelle `room.memory.reaction = ['H', 'O']` und `room.memory.factoryJob = { produce: 'utrium_bar' }` haben Vorrang. Fehlende Fabrikzutaten werden aus `COMMODITIES` ergänzt.
- Ohne manuellen Auftrag verarbeitet die Automatik nur verfügbare Grundmineral-Paare und einfache Fabrikrezepte bei Energie- und Rohstoffüberschuss. Sie begrenzt den Lagerbestand des Produkts auf 2000 Einheiten. `room.memory.autoIndustry = false` schaltet nur automatische Aufträge ab; manuelle Aufträge und Aufräumen bleiben aktiv.

## RCL-8-Strukturen und mehrere Spawns

- `utils.planner` legt Baustellen für zusätzliche Spawns, Observer und Nuker gemäß `CONTROLLER_STRUCTURES` an. Das Spiel erlaubt pro Raum bis RCL 6 einen Spawn, bei RCL 7 zwei und bei RCL 8 drei. Ein vierter Spawn kann nur in einem anderen eigenen Raum stehen.
- Der `Boardroom` nutzt alle freien Spawns des Imperiums. Er reserviert das verfügbare Raum-Energiebudget für bereits angeforderte Creeps, damit mehrere Spawns im selben Tick nicht dieselbe Energie einplanen.
- Ein Observer erkundet Räume innerhalb von zehn Raumübergängen. Sein Ziel wird im Folgetick gescannt und der Kandidatenliste zugeführt; bei fehlendem Observer bleibt die Scout-Aufklärung aktiv.
- Ein Nuker wird ohne `room.memory.armNuker = true` weder befüllt noch abgefeuert. Mit diesem Flag liefert ein Chemist verfügbares Ghodium und Energie oberhalb einer lokalen Reserve von 50000. Ein Abschuss und die Wahl des Zielraums erfolgen nicht automatisch.
- Terminal: `utils.market` sendet bei Überschuss Energie und Mineralien zwischen eigenen Räumen, kauft Energie bei Knappheit und verkauft Mineralüberschüsse. Hauler halten bei mehr als 10000 Energie im Storage bis zu 10000 Energie im Terminal für Transaktionskosten bereit. Marktgeschäfte hängen außerdem von Credits, Angeboten, Cooldown und Terminal-Verbindung ab.
- Power Spawn: Bauplanung ist aktiv. `room.memory.processPower = true` erlaubt einem Chemist, Energie oberhalb einer lokalen Reserve von 50000 anzuliefern; auch ohne Power werden bis zu 1000 Energie als Startreserve geladen. Vorhandenes Power und weitere Energie werden danach angeliefert. `structure.powerSpawn` verarbeitet bei vorhandenen Ressourcen höchstens eine Einheit pro Tick. Ohne Flag bleibt die Struktur ungenutzt. Power-Beschaffung und Power-Creep-Steuerung sind keine automatischen Funktionen.
- `infrastructureStatus(roomName)` zeigt für Power Spawns Flag, Füllstand, lokale Vorräte, Chemist-Zahl und den aktuellen Wartezustand (`disabled`, `energyReserve`, `loadingEnergy`, `noPower`, `loadingPower`, `ready`).

## Verteidigungs- und Wartungsrichtlinie

- Verteidiger werden bei Bedarf gespawnt, wenn Feinde in `CORE`- oder `REMOTE`-Räumen entdeckt werden.
- In eigenen Räumen lösen auch unbewaffnete Eindringlinge bei fehlendem oder leerem Tower einen Defender aus. Ein bewaffneter Tower bekämpft alle nicht verbündeten Feinde; gegen überzählige Kampf-, Heil- oder Claim-Einheiten wird ebenfalls ein Defender angefordert. Der erste Tower wird ab RCL 3 vor weiteren Extensions gebaut, nachdem der erste Spawn steht.
- Bei weniger als 2000 CPU-Bucket werden Scouts, Mineral Miner, Repairer, Janitors, Scavengers sowie Builder in etablierten Räumen und Upgrader in RCL-8-Räumen vorübergehend nicht ausgeführt. Ein vorhandener Chemist arbeitet jeden fünften Tick. Neue Spawn-Aufträge beschränken sich dann auf Kernlogistik, Pioniere, Defender und Builder für junge Räume. Markt, Observer, Bauplanung und optionale Link-Planung warten. Das ist eine Notfallregel; tatsächliche CPU-Erholung muss im Spiel geprüft werden.
- **Diplomatie:** `ALLIES` in `config.rooms.js` filtert bekannte Spieler in den jeweiligen Verteidigungs- und Scout-Regeln. Die Liste steuert keine Rampart-Durchgangsrechte.
- **Notfall-Wiederherstellung:** Builder priorisieren Baustellen für `STRUCTURE_SPAWN` bedingungslos über alle Reparaturen, um eine Wiederherstellung nach einem Wipe zu garantieren.
- **Smart-Bunker:** Ramparts werden nur direkt über kritischen Strukturen (Spawns, Towers, Storage, Terminals) gebaut. Türme priorisieren die schwächste Rampe bis zu `50k` Trefferpunkten.
- **Edge-Links:** Remote-Hauler bevorzugen einen passenden freien Link an der Raumgrenze; andernfalls nutzen sie Spawn, Extensions, Tower oder Storage.
- **Universal Survival:** Kritische Überlebenslogik (z.B. Kiting vor Feinden) ist in `utils.survival` zentralisiert, um konsistentes Verhalten über alle Rollen hinweg zu gewährleisten.
- Der Bedrohungs-Cache scannt einen Raum pro Tick und wird beim nächsten Tick erneuert. Das HUD zählt Creeps nach ihrem Arbeits- oder Zielraum, auch wenn sie in einem anderen Office gespawnt wurden.
- **Wegführung:** Der globale `moveTo`-Adapter sperrt Blacklist-Räume und für Scouts/Pioniere bekannte Feindräume über die unterstützte `costCallback`-Schnittstelle. Für sichtbare eigene Räume zählt die aktuelle Bedrohung statt einer alten Gefahrenmarkierung; dieselbe Regel gilt für die Pionier-Route und die Eintrittsprüfung. Bereits gespeicherte Wege können bis zur Neuberechnung weiterverwendet werden; unbekannte Räume bleiben ein Restrisiko.
- Veraltete oder feststeckende Creeps können durch Setzen von `memory.recycle = true` außer Dienst gestellt werden, wodurch sie zur Energierückgewinnung zum nächsten Spawn geleitet werden.
