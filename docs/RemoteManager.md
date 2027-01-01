# Modul: RemoteManager

Der **RemoteManager** verwaltet die in `Memory.remoteRooms` eingetragenen Außenposten eines `Office`.

## Funktionsübersicht

1. **Zuweisung:** Liest `Memory.remoteRooms` und filtert alle Räume heraus, die dem übergeordneten `Office` zugeteilt sind.
2. **Personal-Pool:** Vergleicht lebende und bereits angeforderte `remoteMiner`/`remoteHauler` mit den eingestellten Quoten. Er fordert bei Bedarf Ersatz an.
3. **Infrastruktur-Planung:**
   - **Container:** `role.remoteMiner` baut oder repariert bei Bedarf einen Container nahe seiner Quelle; der Miner bewegt sich zwischen Quelle und Container.
   - **Edge-Links:** Ab RCL 5 versucht der Manager, im Basisraum einen Link nahe dem Ausgang zum Außenposten zu platzieren. Die Platzierung kann an Gelände, Bauplatzgrenzen oder RCL-Limits scheitern.
4. **Reservierung:** Bei Sicht in den Außenposten wird ein `claimer` für die eigene Reservierung angefordert, wenn sie fehlt oder unter 1000 Restticks fällt. Fremde Besitzer und Reservierungen werden nicht überschrieben.

## Effizienz-Vorteil: Edge-Links
Ein freier Edge-Link verkürzt den Lieferweg im Basisraum. `role.remoteHauler` bevorzugt ihn; wenn er fehlt oder voll ist, liefert der Hauler an andere freie Energieziele. Ob ein Link-Netzwerk die Energie tatsächlich weiterleitet, wird in `structure.link.js` entschieden und muss im Spiel geprüft werden.

## Code Integration
Der RemoteManager wird exklusiv vom `Office` aufgerufen und erfordert keine manuelle Initialisierung im `main.js`.
