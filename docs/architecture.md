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

Die Creep-Anforderungen werden von den dezentralen `RoomManager`-Instanzen ermittelt, die priorisierte Anforderungslisten (`spawnQueue`) erstellen. Der `Boardroom` sammelt diese Listen, erstellt eine globale Warteschlange und wählt für jede Anforderung den optimalen Spawn im gesamten Imperium aus (nächstgelegen, untätig, genug Energie). Dieses globale Spawner-Modell maximiert die Effizienz und verhindert lokale Deadlocks, da eine schwache Basis nicht mehr gezwungen ist, teure Einheiten selbst zu bauen.

## Expansion und erster Spawn

`utils.inventory` aktualisiert sichtbare Räume und erkennt frisch geclaimte Räume sofort. Danach prüft `utils.expansion` GCL, Scout-Daten und sichere Routen; `Memory.empire.targetRoom` verbindet die strategische Wahl mit dem `Boardroom`. Der `Boardroom` fordert einen Scout und bei Bedarf einen Pionier an. Für den Pionier wird ein Spawn mit ausreichend Energie und sicherer Route gewählt. `role.pioneer` claimt das Ziel und baut den ersten Spawn; `RoomManager` recycelt ihn während dieser Mission nicht. Sobald der Spawn steht, recycelt der Pionier sich selbst und der Expander kann das nächste Ziel auswählen. Die sichere Routenprüfung basiert auf bekannten Daten; unbekannte Räume bleiben ein Restrisiko.

## Logging and Learning Loop

- **Heartbeat Logs:** Liefern alle 20 Ticks einen Zustands-Snapshot der gesamten Kolonie.
- **`docs/observations.md`:** Erfasst nicht-dringende Erkenntnisse und validierte Verbesserungen.
- **`docs/alerts.md`:** Erfasst dringende Vorfälle, deren Behebung und präventive Maßnahmen.
- Dokumentationsänderungen werden als Teil der Auslieferung behandelt, nicht als nachträglicher Gedanke.

## Documentation Contract

- Jede strukturelle Änderung muss aktualisiert werden:
- Missions-Richtlinie in `manifest.md`
- Begründung in `principles.md` (falls sich das Design geändert hat)
- Mindestens ein Eintrag in `observations.md` oder `alerts.md`
