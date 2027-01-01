# SCOS Architecture

[Hub](hub.html) | [Overview](overview.html) | [Manifest](manifest.md) | [Principles](principles.md) | [Runbook](runbook.html) | [Observations](observations.md) | [Alerts](alerts.md)

## Scope

SCOS ist ein multi-room Screeps Betriebssystem, das auf zuverlässige Expansion, explizite Rollenzuweisung und erstklassige Beobachtbarkeit (Observability) ausgelegt ist.

## Strukturelle Schichten (Modular Colony Architecture)

SCOS operiert mit einer objektorientierten, modularen Architektur (MCA), um maximale Entkopplung und Skalierbarkeit zu gewährleisten.

- **Boardroom:** Das globale Singleton, das über `Game.rooms` iteriert und für jeden eigenen Raum eine `Office`-Instanz verwaltet.
- **Office:** Repräsentiert einen `CORE`-Raum und kapselt dessen Sub-Manager. Es dient als Fassade, die die Komplexität der einzelnen Manager verbirgt.
- **Sub-Manager (`RoomManager`, `RemoteManager`, `DefenceManager`):** Spezialisierte Klassen, die jeweils einen Aspekt der Kolonie verwalten (Wirtschaft, Expansion, Verteidigung). Sie sind vollständig voneinander entkoppelt und kommunizieren nur über die `Office`-Klasse.
- **Role Execution Layer (`role.*.js`):** Enthält die State-Machines für die einzelnen Creep-Typen. Diese sind generisch und raumunabhängig.
- **Utilities (`utils.*.js`):** Geteilte Hilfsfunktionen für Pfadfindung, Inventarisierung, Logging, Überleben etc.

## Operational Topology

Das System nutzt zwei zentrale Memory-Objekte zur Steuerung:
- **`config.rooms.js`:** Definiert die strategische Topologie. `CORE`-Räume sind autonome Basen, `REMOTE`-Räume sind zugewiesene Außenposten.
- **`Memory.remoteRooms`:** Eine dynamische Konfiguration, die es dem Operator erlaubt, per Konsolenbefehl neue Remote-Mining-Operationen zu starten, ohne den Code zu ändern.

## Control Model

Die Creep-Anforderungen werden von den `RoomManager`-Instanzen als priorisierte Listen (`spawnQueue`) erzeugt. Der `Boardroom` sammelt sie und sucht einen freien Spawn mit genug Energie. Für normale Anfragen nutzt er die lineare Raumdistanz, für Pioniere eine Route, die bekannte gefährliche Räume meidet. Eine stärkere Basis kann so einen schwachen Raum versorgen; wenn kein Spawn genug Energie hat, bleibt die Anfrage in diesem Tick unerfüllt.

`utils.harvesting` berechnet aus dem tatsächlichen Quellumfeld pro Raum den lokalen Harvester-Bedarf. `RoomManager` legt Anforderungen mit `targetSourceId` und Liefermodus in die Queue; der `Boardroom` wählt dafür einen passenden Körper. `role.harvester` hält die Quelle über Regenerationspausen fest und liefert Teilmengen ab. Remote-Miner gleichen ihre Quellzuweisung anhand der vorhandenen Miner ab. `harvestStatus(roomName)` gibt die sichtbare Planung und Zuordnung zur Diagnose aus.

## Expansion und erster Spawn

`utils.inventory` aktualisiert sichtbare Räume und erkennt frisch geclaimte Räume sofort. Danach prüft `utils.expansion` GCL, Scout-Daten und sichere Routen; `Memory.empire.targetRoom` verbindet die strategische Wahl mit dem `Boardroom`. Der `Boardroom` fordert einen Scout und bei Bedarf einen Pionier an. Für den Pionier wird ein Spawn mit ausreichend Energie und sicherer Route gewählt. `role.pioneer` claimt das Ziel und baut den ersten Spawn; `RoomManager` recycelt ihn während dieser Mission nicht. Sobald der Spawn steht, recycelt der Pionier sich selbst und der Expander kann das nächste Ziel auswählen. Die sichere Routenprüfung basiert auf bekannten Daten; unbekannte Räume bleiben ein Restrisiko.

Der globale `moveTo`-Adapter verwendet `costCallback`, um bekannte gesperrte Räume im Wegfindungsraster unpassierbar zu machen. Die Link- und Fabrikplanung prüft Raumkoordinaten, bevor sie `RoomPosition` erstellt. Beide Schutzmechanismen wurden lokal mit Mocks geprüft; ihr Verhalten im Spiel muss noch beobachtet werden.

## Aufklärung und Produktion

`utils.inventory` hält aktuelle Feindzahlen, Besitzer, Kampf-Creeps und Invader Cores getrennt von `threatLastSeen` und `dangerUntil`. `utils.expansion` erstellt daraus eine sortierte Kandidatenliste mit nachvollziehbaren Ausschlussgründen. Die Liste ist in `Memory.empire.candidates` und über `expansionCandidates()` sichtbar.

`utils.production` wählt ein Lab-Layout auch für manuell gebaute Labore, berechnet konservative automatische Aufträge und respektiert manuelle Vorgaben. `RoomManager` fragt dort tatsächlichen Chemist-Bedarf ab; `role.chemist` transportiert Reagenzien, Fabrikzutaten und Produkte. `structure.lab` und `structure.factory` führen denselben gewählten Auftrag aus. Der Status ist über `industryStatus(roomName)` sichtbar.

## Observer, Nuker und Spawn-Kapazität

`structure.observer` beobachtet den ältesten bekannten oder noch unbekannten Raum seiner begrenzten Nachbarschaft. Die Sicht erscheint erst im nächsten Tick; das Modul scannt sie vor der normalen Inventar-Routine und erweitert damit die Aufklärungsfront. `utils.expansion` bewertet die neuen Daten weiterhin nach denselben Sicherheitsregeln.

Der globale Spawner behandelt alle Einträge in `Game.spawns` gleich. Mehrere Spawns desselben Raums teilen ein pro Tick geführtes Energiebudget. `RoomManager` kann bei größeren Defiziten mehrere Anforderungen derselben Rolle einstellen. Der Nuker ist eine opt-in Lageraufgabe des Chemists; es gibt keine automatische Zielwahl und keinen automatischen Abschuss.

Der Bauplaner prüft feste neue Strukturen und den vollständigen Lab-Stempel gegen die acht Nachbarfelder aller Spawns. Für einen neuen Spawn muss mindestens ein Ausgang frei sein; ein bestehender Ausgang darf nicht durch die letzte feste Baustelle verloren gehen. Die Prüfung umfasst sichtbare feste Gebäude, Baustellen und in diesem Tick bereits geplante feste Baustellen, aber keine momentanen Creep-Positionen. Bereits verbaute Spawns erfordern eine separate, bewusste Layout-Reparatur.

`utils.market` führt Terminal-Transfers und Marktgeschäfte aus. Der lokale Hauler versorgt das Terminal aus Storage, sobald ein ausreichender Energiepuffer besteht. Ein Power Spawn nutzt denselben Chemist für Power und Energie; `structure.powerSpawn` verarbeitet Power ausschließlich nach `room.memory.processPower = true` und oberhalb der lokalen Energiereserve.

Der Chemist reserviert nach einer Lieferung mehrere Ticks für Lab- und Fabrikarbeiten, damit eine laufende Power-Spawn-Versorgung Produktabholung nicht verdrängt. `utils.expansion.getStatus()` berechnet aus Ziel, GCL, Pionieren und Spawn-Baustellen einen lesenden Missionsstatus. Dieser erscheint im Heartbeat; die Power-Spawn-Zustände erscheinen dort nur für tatsächlich gebaute Strukturen.

## Logging and Learning Loop

- **Heartbeat Logs:** Liefern alle 20 Ticks einen Zustands-Snapshot der gesamten Kolonie.
- **`docs/observations.md`:** Erfasst nicht-dringende Erkenntnisse und validierte Verbesserungen.
- **`docs/alerts.md`:** Erfasst dringende Vorfälle, deren Behebung und präventive Maßnahmen.
- Dokumentationsänderungen werden zusammen mit dem Code gebaut und geprüft. Ein lokaler Build oder Mock ist kein Nachweis für erfolgreiches Spielverhalten.

## Documentation Contract

Bei einer strukturellen Änderung werden `manifest.md`, bei einem geänderten Design auch `principles.md`, und mindestens ein Eintrag in `observations.md` oder `alerts.md` aktualisiert. Der Eintrag trennt Codeprüfung und Live-Beobachtung.
