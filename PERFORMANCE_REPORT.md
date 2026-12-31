# Performance

Measured on 30 December 2026 on a MacBook Air M5 with 16 GB, in headless Chrome at 1920x1080, with the autopilot driving in traffic from kilometre 8. Low has not been measured.

## With vertical sync at 60 Hz

| Preset | Engine | Seconds | Average FPS | Late frames (over 25 ms) |
| --- | --- | --- | --- | --- |
| High | WebGPU | 45 | 60.0 | 0 of 2701 |
| High | WebGPU | 7 | 60 | 0 of 421 |
| Ultra | WebGPU | 7 | 60 | 0 of 421 |
| High | WebGL2 | 7 | 60 | 0 of 421 |

## Without vertical sync, 7 seconds

| Preset | Average FPS | Median ms | 95 % ms | 99 % ms | Triangles |
| --- | --- | --- | --- | --- | --- |
| Medium (85 % resolution) | 181 | 5.5 | 6.2 | 7.0 | 2.3 million |
| High | 116 | 7.7 | 9.9 | 42 | 2.9 million |

High averaged 49 FPS before tree shadows were changed from full meshes to crossed pictures.

After visible damage was added, High was measured again: 111 FPS without vertical sync, and 60 FPS with 0 of 421 frames late at 60 Hz. The car was undamaged in that run.

## After weather and headlights were added

These runs came hours into a working session, and the computer was much slower than before. The previous version, measured in turn with the new one, had also dropped from 111 FPS to between 53 and 77. The numbers below therefore cannot be compared with the tables above.

| High, WebGPU, without vertical sync, in turn, last six runs | Average FPS |
| --- | --- |
| Previous version, dry evening | 63, 57, 53 |
| New version, dry evening | 50, 57, 50 |

- Within one page, switching the headlight code on took 20.8 ms per frame on average against 20.4 ms, and leaving out the spray made no difference.
- At 60 Hz, before the last speed change, 52 of 370 frames were late in evening rain and 31 of 391 at night in rain. **The 60 FPS target was not met in that state of the computer.**
- Why the computer was slower, and a remaining gap of about 8 % between the versions, are open and belong to the optimisation phase.

## After the visual effects, 31 December 2026

Measured without vertical sync at 1920x1080 and full resolution scale, except that each preset keeps its own settings. Day, WebGPU, 150 frames from kilometre 9 of the A9, on mains power. The version of the evening before and the new one ran in turn, once each.

| Preset | Before, median ms | After, median ms | Before, 95 % ms | After, 95 % ms |
| --- | --- | --- | --- | --- |
| Ultra | 15.6 | 16.5 | 25.0 | 19.9 |
| High | 10.6 | 11.3 | 12.1 | 14.0 |
| Medium | 9.4 | 9.9 | 11.7 | 13.5 |
| Low | 8.7 | 8.4 | 11.2 | 13.5 |

- Shadows that soften with distance raised Ultra to 45 ms a frame against 17 ms with the regular filter, so they are not used.
- Depth of field draws the depth of the scene once more. It is only on while a car is shown, and its cost was not measured alone.
- On battery in Low Power Mode, High fell far below 60 FPS.

## Limits of these numbers

- They cover a few kilometres of one route in evening light. Other sections, long sessions, heat throttling, a visible browser window and other computers were not measured.
- The occasional 30 to 60 ms frames without vertical sync are not explained yet.

Repeat with `npm run bench -- http://localhost:3000/ high ultra`. Set `VSYNC=1` to count late frames.

## Draw calls, 31 December 2026

Counted on High at km 17 of München to Nürnberg, with traffic, averaged over the frames of 1.5 seconds. These numbers do not depend on how busy the computer is.

| | Scene | Shadow maps |
| --- | --- | --- |
| With buildings, before | 1011 | 354 |
| Without the second pass | 312 | 363 |
| With larger groups of houses and shadow lists for each distance zone | 305 | 185 |

The second pass came from the `KHR_materials_transmission` extension in `concept.glb`, whose wheels all cars share. The engine rendered the whole scene once more so that glass could bend it. `heroCar.ts` now switches it off, and a browser test checks that it stays off.

Frame time on High, 1920 × 1080, uncapped, by day at km 9, old and new version measured in turns on the same evening:

| | First run | Second run |
| --- | --- | --- |
| Before effects, buildings, tunnels and exit roads (`2c595de`), median | 15.3 ms | 16.9 ms |
| With all of them (`061a623`), median | 9.6 ms | 10.8 ms |
| Before, slowest 5 % from | 19.5 ms | 20.5 ms |
| Now, slowest 5 % from | 16.3 ms | 17.0 ms |

One run each of the new version just before: Low 6.3 ms, Medium 8.5 ms, High 12.5 ms, Ultra 15.6 ms. Other programs were running, so compare only numbers taken in turns.

Late frames: 30 seconds of driving on High at 1920 × 1080 and 60 Hz gave 1801 frames, of which 7 took longer than 20 ms; the longest took 23 ms. The game's own work took 4.7 ms in the median and 9.6 ms or more in the slowest 5 %. Building terrain took up to 6.7 ms in one frame, so at most one tile is now built per frame.

Long drive: the production build, twice along the whole of Hamburg to München in jumps of 12 km with changing light. Memory at the same place was 83 MB at first, then 102 and 110 MB. No errors. Materials, textures and shadow casters stayed the same. Hidden terrain tiles are kept for ten seconds and then removed.

See-through windows and wipers, High at 1920 × 1080, uncapped, by day, measured in turns on 31 December: 11.4 and 11.6 ms in the median with them, 10.3 ms without. The slowest 5 % began at 16.3 and 16.5 ms with them, 13.8 ms without.
