# SCOS Roadmap

The current code contract is described in [Manifest](manifest.md) and [Architecture](architecture.md). Historical milestones remain in [Observations](observations.md) and [Alerts](alerts.md).

## Implemented in code

- Dynamic per-room economy quotas and a global spawn queue.
- Scout inventory with owner, reservation, sources, minerals, hostile units and Invader Cores.
- Ranked expansion candidates with explicit exclusion reasons and a first-spawn pioneer mission.
- Manual and bounded automatic lab/factory jobs with Chemist logistics.
- Observer scouting feeds the same room inventory; all idle Spawns share a per-room energy budget; optional Nuker loading is supported.
- Terminal energy reserve and opt-in Power Spawn processing are implemented.
- Source-aware local Harvester quotas and carrying bodies, partial-load delivery, and balanced remote-source assignments are implemented.

## Validation still open

- Observe a complete lab and factory production cycle in the game and record room, tick, resource amounts and errors.
- Check candidate ranking after a scout scan and after the next 1000-tick refresh; verify that unsafe and stale rooms are excluded.
- Observe a new claim through first-spawn completion before describing expansion as fully autonomous.
- Confirm Observer next-tick vision, RCL 7/8 Spawn usage, and Nuker loading only when deliberately enabled.
- Confirm Terminal energy replenishment and actual transfers, then deliberately enable a Power Spawn and record a complete processing cycle.
- Use `bootstrapStatus('W9N7')` to trace the claimed room's first Spawn site from 8040/15000 to completion; verify early Builder replacements and Pioneer states. Use Power Spawn status to distinguish disabled processing, low energy reserve and missing Power.
- Investigate the observed CPU bucket decline with the new CPU-limit readout before increasing scan or construction frequency. Confirm the new 50-to-300 recovery hysteresis produces sustained recovery rather than repeated pauses; measure the responsible CPU stages.
- Compare `harvestStatus(roomName)` across one- and two-source rooms, verify each miner's assigned source, and measure harvested versus delivered energy before changing source or Hauler quotas further.
- Compare CPU, spawn utilization and energy balance before and after the change. Use game logs or the UI, not code inspection alone.
- Verify that newly calculated Scout/Pioneer routes avoid blacklisted and known dangerous rooms; watch construction planning in rooms with border-near anchors.
- Confirm the W8N7 reservation timer rises from the reported 101 ticks while the Reserver is present. Verify a source Container is placed, built and filled and that the Hauler delivers energy. Z extraction requires a future owned RCL-6 room with Extractor; do not infer it from a reservation.
- Confirm that W8N8 receives and completes its new source-adjacent Container site, then compare `harvestStatus('W8N8')` and delivered room energy. If `NoPath!` persists after the buffer is built, inspect the exact Creep and blocked target.
- `spawnExitStatus('Spawn4')` confirmed zero permanent exits in W7N8. The `(24,33)` Extension has two free outward neighbors; the `(22,35)` Extension has none. After the protected-tile code is loaded, remove only the `(24,33)` Extension deliberately, confirm `permanentOpen > 0` and `builder(0t)` completion, then verify the route and planner safeguard.
- Verify whether W11N7 has fresh, safe two-source/O intel and a finite route after W9N7 and CPU recovery. Check live Terminal Node connections and the energy available inside each Terminal before judging internal transfers or market activity.

## Next engineering decisions

- Adjust production thresholds only after measured resource demand and stock movement are available.
- Revisit remote-hauler and Edge-Link throughput using actual route times and link utilization.
- Add a repeatable game simulation if live observations reveal a specific regression that mocks do not cover.
