# Vehicle physics

`src/shared/vehicle.ts` simulates engine, gearbox, four tyres with load transfer, aerodynamic drag and downforce, suspension height and wheel spin. It steps at 300 Hz.

| Player car, simulated | Result |
| --- | --- |
| 0 to 100 km/h | 4.5 s |
| 0 to 200 km/h | 11.2 s |
| Speed after 45 s | 331 km/h |
| 100 to 0 km/h, from full throttle, with anti-lock brakes | 35.8 m |
| 100 to 0 km/h at kilometre 8, dry | 36.0 m |
| 100 to 0 km/h at kilometre 8, in rain | 50.1 m |

**Weather.** `src/shared/weather.ts` sets how wet the road is and how fast traffic wants to drive. Server and browser use the same values.

**Help.** Automatic gears, steering help, anti-lock brakes, traction control and stability control can be changed in the settings. Online, the choice counts from the lobby until the end of the race.

**Collisions.** Vehicles are oriented boxes. Guardrails push back and scrape. Damage depends on the change of speed in the impact and on the side that was hit. It affects engine, cooling, gearbox, steering, suspension and wheels. A hard enough hit ends the run.

**Traffic.** `src/shared/traffic.ts` uses the Intelligent Driver Model for distance keeping, and drivers return to the right lane after overtaking. The same seed gives the same traffic.
