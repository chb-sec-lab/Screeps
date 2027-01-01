# Modular Colony Architecture (MCA)

Dieses Dokument beschreibt die skalierbare, objektorientierte "Boardroom"-Architektur für Screeps. Sie maximiert Effizienz und CPU-Sicherheit durch strikte Aufgabentrennung und Edge-Logistik.

## 🏢 Struktur-Überblick

- **Boardroom:** Das Singleton, das über `Game.rooms` iteriert. Es vermeidet fest kodierte Namen und instanziiert für jeden eigenen Raum ein `Office`.
- **Office:** Der Manager eines einzelnen Raums. Kapselt `RoomManager`, `RemoteManager` und `DefenceManager`.
- **RoomManager:** Ermittelt den Bedarf an Creeps und füllt eine lokale Anforderungs-Warteschlange. Ist auch für den **Janitor** (Wartung der Infrastruktur) zuständig. Die finale Spawn-Entscheidung trifft der `Boardroom`.
- **RemoteManager:** Automatisiert Außengebiete. Platziert **Edge-Links** an den Raumgrenzen, um die Laufwege der Hauler-Pools dramatisch zu verkürzen.
- **DefenceManager:** Prüft sichtbare Räume und fordert bei Bedarf `defender`-Creeps für Kernräume und Außenposten an.

## 🚀 Warum diese Architektur überlegen ist

1. **Skalierbarkeit:** Eigene sichtbare Räume werden dynamisch erkannt. Die Start-Topologie und Blacklist enthalten weiterhin konfigurierte Raumnamen.
2. **Effizienz (Edge-Links):** Hauler aus Remote-Minen müssen nicht mehr bis zum Storage im Herzen der Basis laufen. Sie betreten den Basis-Raum, werfen die Energie in einen "Edge-Link" direkt am Ausgang, und drehen sofort um. Die Energie wird in 1 Tick ins Zentrum ge-beamt.
3. **Sicherheit:** Der `DefenceManager` prüft sichtbare Kern- und Remote-Räume und fordert bei Bedarf `defender`-Creeps an. Die Wirkung muss im Spiel beobachtet werden.

## ⚙️ How-To-Use: Remote-Räume aktivieren

Um ein neues Gebiet in dein Imperium aufzunehmen, musst du den Code nicht ändern. Füge das Gebiet einfach zur dynamischen Konfiguration in die Konsole oder direkt ins Memory ein:

```javascript
// Konsolen-Befehl im Spiel:
Memory.remoteRooms['W9N6'] = { 
    base: 'W7N8',   // Dein Office, das diesen Raum verwaltet
    miners: 1,      // Anzahl der Miner
    haulers: 2      // Anzahl der Transport-Hauler im Pool
};
```
Der `RemoteManager` des Office "W7N8" erkennt dies im nächsten Tick und fordert Miner und Hauler über den `RoomManager` an. Ab RCL 5 versucht er einen Edge-Link zu planen; Remote-Miner bauen bei Bedarf einen Container an ihrer Quelle.

---
Für die aktuelle Steuerlogik siehe [Architektur](architecture.md), [Manifest](manifest.md) und [RemoteManager](RemoteManager.md).
