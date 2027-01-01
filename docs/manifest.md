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
- **Enger Quellenzugang:** Wenn ein eigener Raum weniger als 25 % seiner Energie-Kapazität hält, eine Quelle höchstens zwei freie Nachbarfelder und keinen angrenzenden Puffer hat, plant `utils.harvesting` eine vom Spawn oder Storage erreichbare Container-Baustelle am Quellenrand. Ein Builder priorisiert sie nach Spawn und erstem Tower. Nach Fertigstellung sinkt der Bedarf dort bei mindestens 700 Energiekapazität auf einen Harvester. Die kurze Prüfung läuft bei mindestens 300 CPU-Bucket höchstens alle 199 Ticks.
- **Spawnloser Bootstrap:** In einem eigenen RCL-1/2-Raum ohne Spawn zählen Builder mit höchstens 150 Ticks Restlebenszeit nicht mehr für die Zwei-Builder-Quote. Ihre Ersatzanforderung erhält Priorität 15, damit die erste Spawn-Baustelle nicht auf den Tod der letzten Builder warten muss.

Remote-Mining wird über `Memory.remoteRooms` gesteuert. Der `RemoteManager` fordert die benötigten `remoteMiner` und `remoteHauler` automatisch an. Verteidiger (`defender`) werden vom `DefenceManager` bei Bedarf mit hoher Priorität in die Spawn-Warteschlange geschoben.

- `W8N7` ist als bevorzugt zu erkundender Außenposten an `W7N8` gebunden. Bei höchstens 20000 Ticks alten, sicheren Daten werden mindestens ein Energie-Miner, ein Hauler und ein Reservierer bei Bedarf angefordert; die Restdauer der Reservierung wird um das Alter der Aufklärung korrigiert. Der Reservierer erhält nach Möglichkeit zwei `CLAIM`-Teile und wird vor dem Ablauf seiner Lebenszeit ersetzt. `outpostStatus('W8N7')` zeigt Zuweisung, Reservierung, Quellen und den tatsächlichen Mineraltyp.
- Ein Spielbild vom 1. Januar zeigt `Z` in `W8N7`; der Code verifiziert den Mineraltyp weiterhin aus sichtbaren Raumdaten oder Scout-Intel. Eine Reservierung erlaubt Energieabbau, aber für Z-Förderung braucht der Raum Eigentum, RCL 6 und einen Extractor. Erst dann fordert die normale eigene Raumwirtschaft einen `mineralMiner` an; siehe [Screeps-Raumkontrolle](https://docs.screeps.com/control.html) und [Mineralien](https://docs.screeps.com/resources.html). Fremder Besitz, fremde Reservierung, alte Aufklärung und bekannte Bedrohung stoppen neue Außenposten-Arbeiter. Ein voller Remote-Miner plant einen Quellen-Container auch dann auf seinem eigenen Standfeld, wenn er schon neben der Quelle steht.
- Wird ein ehemaliger Außenposten zu einer eigenen Kolonie, werden alte Remote-Miner, Remote-Hauler und Reservierer recycelt; lokale Rollen übernehmen die Arbeit.

## Expansionsrichtlinie

- Alle 1000 Ticks wählt `utils.expansion.js` bei freiem GCL einen Raum aus höchstens vier sicheren Raumübergängen Entfernung zu einer Basis mit Spawn und mindestens 900 Energie Kapazität.
- Kandidaten brauchen höchstens 20000 Ticks alte Scout-Daten und mindestens eine Quelle. Fremder Besitz oder fremde Reservierung, bekannte Feinde und Türme, aktive Gefahrenmarkierung, Blacklist und konfigurierte Remote-Räume schließen ein Ziel aus.
- Die Bewertung bevorzugt zwei Quellen, bisher fehlende Mineraltypen, kurze sichere Wege und Einträge in `Memory.empire.wishlist` oder `config.rooms.PREFERRED_EXPANSION_ROOMS`. `W9N8` ist derzeit als bevorzugtes Ziel konfiguriert; der Scout untersucht es bei veralteten Daten zuerst. Ein gültiges laufendes Ziel bleibt erhalten, sodass `W9N7` zunächst seinen ersten Spawn fertigstellt.
- `W11N7` ist wegen der vom Nutzer gemeldeten zwei Energiequellen und eines O-Minerals ein möglicher Kandidat. Der Code priorisiert dort vorerst weder Scout noch Claim: aktuelle sichere Intel-Daten, eine kurze sichere Route, freier GCL-Platz und CPU-Erholung sind vor einer Entscheidung erforderlich.
- Unter 2000 CPU-Bucket pausieren Kandidatenberechnung und neue Claims. Der Scout erkundet priorisierte Außenposten jeden fünften Tick weiter; die bestehende Bootstrap-Mission läuft. Das HUD meldet ohne laufendes Ziel `cpuRecovery`. Der normale Expansionslauf beginnt wieder beim nächsten 1000-Tick-Termin nach der Erholung.
- `Boardroom` hält einen Scout nach der globalen Quote vor und fordert für das Ziel einen `pioneer` an. Nach dem Claim bleibt das Ziel aktiv, bis der erste Spawn gebaut ist. Wenn kein Pionier mehr als 300 Ticks Lebenszeit hat, wird bei weniger als zwei lebenden Pionieren ein Ersatz angefordert; erst nach Fertigstellung des Spawns kann ein neues Ziel gewählt werden. `bootstrapStatus('W9N7')` zeigt Fortschritt und Pionierzustand. Eine alte Gefahrenmarkierung sperrt den Weg zu einem bereits eigenen Zielraum nicht mehr; aktuell sichtbare Feinde mit Kampf-, Heil-, Claim- oder Work-Teilen halten den Pionier vor dem Eintritt zurück.
- `Memory.inventory.rooms` speichert Besitzer, Reservierung, Restdauer und Gefahrenmarkierung. Remote-Reservierungen werden bei eigener Reservierung unter 1000 Restticks erneuert.
- Die Aufklärung speichert zusätzlich aktuelle feindliche Creeps, aktive Kampf-Creeps, ihre Besitzer und Invader Cores. `threatLastSeen` und `dangerUntil` bleiben nach Abzug der Gegner erhalten; aktuelle Beobachtung und Nachwirkzeit sind getrennte Signale.
- Alle 1000 Ticks enthält `Memory.empire.candidates` bis zu 50 bewertete Räume mit Quellen, Mineraltyp, Distanz, Score und Ausschlussgründen. Diese Liste wird auch bei vollem GCL erstellt; nur das Claimen wartet dann.

## Industriepolitik

- Ein `chemist` wird nur bei einem gültigen Auftrag oder bei aufzuräumenden Lab-/Fabrikbeständen angefordert. Er kann die Fabrik auch bedienen, wenn kein Lab-Anker gespeichert ist.
- Bei einer aktiven Reaktion füllt der Chemist Eingangs- und Ausgangslabore aus lokalen Energievorräten zunächst bis 200 Energie je Labor, sofern Storage und Terminal zusammen mehr als 10000 Energie haben. Danach lädt er Reagenzien. `industryStatus(roomName)` zeigt gebaute Labore, Lab-Baustellen, Limit, Energie und Mineralbestand, die Ladung jedes Chemists und dessen letzten Lieferfehler. Bei weniger als 2000 CPU-Bucket bleibt ein vorhandener Chemist in der rotierenden Arbeitsgruppe seines Raums aktiv; neue Chemists warten auf die Erholung.
- Manuelle `room.memory.reaction = ['H', 'O']` und `room.memory.factoryJob = { produce: 'utrium_bar' }` haben Vorrang. Fehlende Fabrikzutaten werden aus `COMMODITIES` ergänzt.
- Ohne manuellen Auftrag verarbeitet die Automatik nur verfügbare Grundmineral-Paare und einfache Fabrikrezepte bei Energie- und Rohstoffüberschuss. Sie begrenzt den Lagerbestand des Produkts auf 2000 Einheiten. `room.memory.autoIndustry = false` schaltet nur automatische Aufträge ab; manuelle Aufträge und Aufräumen bleiben aktiv.

## RCL-8-Strukturen und mehrere Spawns

- `utils.planner` legt Baustellen für zusätzliche Spawns, Observer und Nuker gemäß `CONTROLLER_STRUCTURES` an. Das Spiel erlaubt pro Raum bis RCL 6 einen Spawn, bei RCL 7 zwei und bei RCL 8 drei. Ein vierter Spawn kann nur in einem anderen eigenen Raum stehen.
- Bauplanung für neue Spawns, Labs, Fabriken und andere feste Kerngebäude prüft auch bereits gebaute und im selben Tick geplante Hindernisse und hält mindestens ein begehbares Nachbarfeld je nutzbarem Spawn frei. Ein bereits vollständig eingeschlossener Spawn wird dadurch nicht automatisch freigelegt; die Planung darf aber weiter entfernte Bauvorhaben fortsetzen. `spawnExitStatus('Spawn4')` unterscheidet dauerhaft blockierte Ausgänge von vorübergehend durch Creeps belegten Feldern.
- Die bestätigte Spawn4-Ausgangskachel `(24,33)` in `W7N8` ist in `config.rooms.js` geschützt. Kernplaner, Lab-Planer sowie lokale und externe Link-Planer dürfen dort kein festes Gebäude mehr anlegen. Straßen und Container sind begehbar. Die bestehende Extension muss einmalig und bewusst entfernt werden; der Schutz-Code zerstört keine Struktur.
- Der `Boardroom` nutzt alle freien Spawns des Imperiums. Er reserviert das verfügbare Raum-Energiebudget für bereits angeforderte Creeps, damit mehrere Spawns im selben Tick nicht dieselbe Energie einplanen.
- Ein Observer erkundet Räume innerhalb von zehn Raumübergängen. Sein Ziel wird im Folgetick gescannt und der Kandidatenliste zugeführt; bei fehlendem Observer bleibt die Scout-Aufklärung aktiv.
- Ein Nuker wird ohne `room.memory.armNuker = true` weder befüllt noch abgefeuert. Mit diesem Flag liefert ein Chemist verfügbares Ghodium und Energie oberhalb einer lokalen Reserve von 50000. Ein Abschuss und die Wahl des Zielraums erfolgen nicht automatisch.
- Terminal: `utils.market` sendet bei Überschuss Energie und Mineralien zwischen eigenen Räumen, kauft Energie bei Knappheit und verkauft Mineralüberschüsse. Hauler halten bei mehr als 10000 Energie im Storage bis zu 10000 Energie im Terminal für Transaktionskosten bereit. Marktgeschäfte hängen außerdem von Credits, Angeboten, Cooldown und Terminal-Verbindung ab.
- Terminal Nodes sind automatisch vom Spiel erzeugte Relais in Wandfeldern. Für weiter entfernte Terminal-Transfers und Marktdeals ist eine aktive Relais-Kette nötig; `utils.market` prüft `Game.map.hasTerminalConnection` vor jeder Zielwahl. Benachbarte Räume können direkt verbunden sein. Die Kette beeinflusst die Erreichbarkeit, die Energiegebühr richtet sich nach der linearen Raumdistanz. Nodes werden nicht von unserer Bauplanung gebaut oder repariert; siehe [Screeps API](https://docs.screeps.com/api/#Game.map.hasTerminalConnection) und [Terminal Node](https://docs.screeps.com/api/#StructureTerminalNode).
- Power Spawn: Bauplanung ist aktiv. `room.memory.processPower = true` erlaubt einem Chemist, Energie oberhalb einer lokalen Reserve von 50000 anzuliefern; auch ohne Power werden bis zu 1000 Energie als Startreserve geladen. Vorhandenes Power und weitere Energie werden danach angeliefert. `structure.powerSpawn` verarbeitet bei vorhandenen Ressourcen höchstens eine Einheit pro Tick. Ohne Flag bleibt die Struktur ungenutzt. Power-Beschaffung und Power-Creep-Steuerung sind keine automatischen Funktionen.
- `infrastructureStatus(roomName)` zeigt für Power Spawns Flag, Füllstand, lokale Vorräte, Chemist-Zahl und den aktuellen Wartezustand (`disabled`, `energyReserve`, `loadingEnergy`, `noPower`, `loadingPower`, `ready`).

## Verteidigungs- und Wartungsrichtlinie

- Verteidiger werden bei Bedarf gespawnt, wenn Feinde in `CORE`- oder `REMOTE`-Räumen entdeckt werden.
- In eigenen Räumen lösen auch unbewaffnete Eindringlinge bei fehlendem oder leerem Tower einen Defender aus. Ein bewaffneter Tower bekämpft alle nicht verbündeten Feinde; gegen überzählige Kampf-, Heil- oder Claim-Einheiten wird ebenfalls ein Defender angefordert. Der erste Tower wird ab RCL 3 vor weiteren Extensions gebaut, nachdem der erste Spawn steht.
- Bei weniger als 2000 CPU-Bucket läuft je etabliertem Raum und Rolle ein Builder, Repairer, RCL-8-Upgrader und Chemist pro Tick, rotierend zwischen vorhandenen Creeps. Junge Builder, Kernlogistik, Pioniere und Defender bleiben aktiv; Scouts arbeiten jeden fünften Tick. Mineral Miner, Janitors und Scavengers pausieren vorübergehend. Reservierer für `W8N7` bleiben spawnberechtigt; Energie-Miner und Hauler dort erst ab 500 Bucket. Markt, Observer, allgemeine Bauplanung und optionale Link-Planung warten; nur die kurze Prüfung auf fehlende Quellen-Container läuft weiter. Das ist eine Notfallregel; tatsächliche CPU-Erholung muss im Spiel geprüft werden.
- Unter 50 CPU-Bucket setzt eine Hysterese den Kernel auf Pause, bis 300 Bucket erreicht sind. Das verhindert den sofortigen Rückfall bei 50; die eigentliche CPU-Last muss weiter gemessen und gesenkt werden. Während der kurzen Pause laufen auch Verteidigung und Wirtschaft nicht.
- **Diplomatie:** `ALLIES` in `config.rooms.js` filtert bekannte Spieler in den jeweiligen Verteidigungs- und Scout-Regeln. Die Liste steuert keine Rampart-Durchgangsrechte.
- **Notfall-Wiederherstellung:** Builder priorisieren Baustellen für `STRUCTURE_SPAWN` bedingungslos über alle Reparaturen, um eine Wiederherstellung nach einem Wipe zu garantieren.
- **Smart-Bunker:** Ramparts werden nur direkt über kritischen Strukturen (Spawns, Towers, Storage, Terminals) gebaut. Türme priorisieren die schwächste Rampe bis zu `50k` Trefferpunkten.
- **Edge-Links:** Remote-Hauler bevorzugen einen passenden freien Link an der Raumgrenze; andernfalls nutzen sie Spawn, Extensions, Tower oder Storage.
- **Universal Survival:** Kritische Überlebenslogik (z.B. Kiting vor Feinden) ist in `utils.survival` zentralisiert, um konsistentes Verhalten über alle Rollen hinweg zu gewährleisten.
- Der Bedrohungs-Cache scannt einen Raum pro Tick und wird beim nächsten Tick erneuert. Das HUD zählt Creeps nach ihrem Arbeits- oder Zielraum, auch wenn sie in einem anderen Office gespawnt wurden.
- **Wegführung:** Der globale `moveTo`-Adapter sperrt Blacklist-Räume und für Scouts/Pioniere bekannte Feindräume über die unterstützte `costCallback`-Schnittstelle. Für sichtbare eigene Räume zählt die aktuelle Bedrohung statt einer alten Gefahrenmarkierung; dieselbe Regel gilt für die Pionier-Route und die Eintrittsprüfung. Bereits gespeicherte Wege können bis zur Neuberechnung weiterverwendet werden; unbekannte Räume bleiben ein Restrisiko.
- Veraltete oder feststeckende Creeps können durch Setzen von `memory.recycle = true` außer Dienst gestellt werden, wodurch sie zur Energierückgewinnung zum nächsten Spawn geleitet werden.
