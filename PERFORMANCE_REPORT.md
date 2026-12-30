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

## Limits of these numbers

- They cover a few kilometres of one route in evening light. Other sections, long sessions, heat throttling, a visible browser window and other computers were not measured.
- The occasional 30 to 60 ms frames without vertical sync are not explained yet.

Repeat with `npm run bench -- http://localhost:3000/ high ultra`. Set `VSYNC=1` to count late frames.
