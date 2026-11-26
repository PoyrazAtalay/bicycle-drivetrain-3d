# Bicycle Shifting System: 3D Explainer

An interactive 3D model that shows how the chain, cassette and derailleurs work together when a bicycle changes gear.

![General view of the drivetrain with labels](docs/images/overview.png)

![Cassette and rear derailleur close-up](docs/images/cassette-closeup.png)

| Rear derailleur | Exploded view |
| --- | --- |
| ![Rear derailleur close-up](docs/images/rear-derailleur.png) | ![Exploded drivetrain](docs/images/exploded.png) |

## Features

- 3D chain simulation over the chainrings, cassette and pulleys
- Front gear (50/34 teeth) and rear gear (11 to 28 teeth) selection
- Cadence control and time-scale options for slow motion
- Exploded view and part labels
- Six camera presets: General, Side view, Top view, Crankset, Cassette, Derailleur

## How to run

1. Download `index.html`.
2. Open it in a modern browser.

No server or build step is needed. The page loads Three.js from `cdn.jsdelivr.net`, so an internet connection is required.

## Controls

| Key | Action |
| --- | --- |
| Arrow Up / Down | Rear gear: harder / easier |
| Arrow Left / Right | Front gear: 34 / 50 teeth |
| `+` / `-` | Cadence up / down by 5 rpm |
| Space | Pause / resume |
| `E` | Toggle exploded view |
| `L` | Toggle labels |
| `1` to `6` | Camera presets |

## How the numbers are computed

- Gear ratio = front teeth / rear teeth (for example, 34 / 15 = 2.267).
- Wheel speed = pedal rpm × gear ratio.
- Speed = wheel speed × wheel circumference (2.105 m).
- Chain speed = links per second (pedal rpm × front teeth / 60) × 12.7 mm pitch.

## Limitations

- The physics is simplified; the model covers only what `src/core.js` implements.
- Each gear shift takes a fixed crank angle of half a turn. When another shift is queued, the shift is shorter (0.6 of a turn).
- Three.js is loaded from a CDN, so offline use is not possible.

## Development

Source files are in `src/`. Combine them into `index.html` with:

```
node build.mjs
```

Run the core tests with:

```
node test/core.test.mjs
```
