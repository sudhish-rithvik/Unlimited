# Vehicle physics

`src/shared/vehicle.ts` simulates engine, gearbox, four tyres with load transfer, aerodynamic drag and downforce, suspension height and wheel spin. It steps at 300 Hz.

The six cars are fictional. Their data stand in `CARS`. The simulation reaches these figures from kilometre 6.9 of the A9 (the speed after 45 s from kilometre 3), with all driving help on. A test compares them with the garage.

| Car | Kind | Drive | Weight | Power | 0 to 100 km/h | 0 to 200 km/h | 100 to 0 km/h | Speed after 45 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Isar 710 | Mid-engine supercar | Rear | 1,560 kg | 429 kW | 4.4 s | 11.2 s | 35.4 m | 329 km/h |
| Havel GT | Luxury coupé | Rear | 1,810 kg | 442 kW | 5.4 s | 13.3 s | 37.8 m | 325 km/h |
| Spree 430 | Track car | Rear | 1,330 kg | 369 kW | 3.8 s | 10.9 s | 32.0 m | 303 km/h |
| Kaede R4 | All-wheel-drive coupé | All | 1,690 kg | 393 kW | 3.4 s | 11.6 s | 35.5 m | 315 km/h |
| Lahn 540 | Performance sedan | Rear | 1,780 kg | 369 kW | 5.5 s | 14.6 s | 38.8 m | 305 km/h |
| Werra 600 | Sports estate | All | 2,050 kg | 440 kW | 3.7 s | 12.1 s | 38.8 m | 312 km/h |

At kilometre 8 the Isar 710 stops from 100 km/h in 36.0 m when dry and in 50.1 m in rain.

**Weather.** `src/shared/weather.ts` sets how wet the road is and how fast traffic wants to drive. Server and browser use the same values.

**Help.** Automatic gears, steering help, anti-lock brakes, traction control and stability control can be changed in the settings. Online, the choice counts from the lobby until the end of the race.

**Collisions.** Vehicles are oriented boxes. Guardrails push back and scrape. Damage depends on the change of speed in the impact and on the side that was hit. It affects engine, cooling, gearbox, steering, suspension and wheels. A hard enough hit ends the run.

**Traffic.** `src/shared/traffic.ts` uses the Intelligent Driver Model for distance keeping, and drivers return to the right lane after overtaking. The same seed gives the same traffic.
