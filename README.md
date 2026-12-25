# Above the Rain

![A rubber duck the size of a building, made of yellow light, floating over the road between dark towers](docs/duck.jpg)

An endless flight through a city that generates itself. You sit in a hover car,
it rains, and the car does the driving. It takes cues from Blade Runner, The
Fifth Element and Wipeout. None of them had a rubber duck the size of a building.

Fly it at **[kohlhofer.com/blade](https://kohlhofer.com/blade)**, with
headphones. There is also [an hour of it on YouTube](https://youtu.be/QrTAAADXo8k)
and [a short post about it](https://notsocommonthoughts.com/blog/above-the-rain/).

The sister build is [AURORA SPIRE](https://github.com/kohlhofer/blade_1), an
endless drive written by a local 35B model on a Mac Studio. This one was written
by frontier models at the end of 2026.

## Run

```sh
npm install
npm run dev
npm test
```

Vite prints the address. Sound starts with the first click or key, because
browsers insist.

| Key | What |
| --- | --- |
| `M` | music on or off |
| `S` | effects on or off |
| `F` or double-click | fullscreen |

There is no key listed for taking the wheel. There is a word for it, and it is
in the source.

## The Road

The road (`src/track.js`) is generated two metres at a time and forgotten once it
is well behind you. Tunnels, gantries, open decks and service stations are placed
as it grows, each one checking that it has room.

Once every 40 km it climbs through the cloud, stays up for a few kilometres and
drops back into the rain. There is a second city up there, on discs, with towers
hanging upside down underneath.

![Above the clouds at dusk, with towers hanging down over the road](docs/upside-down-city.jpg)

There are fifteen kinds of landmark, from koi and a whale to searchlights and gas
flares. They are drawn from a shuffled bag, so each comes round once before any
comes round again.

## The Rest of It

- **Reflections** (`src/main.js`, `src/track.js`): the wet road mirrors a 256-pixel
  cube map, redrawn at most one face per frame. Inside a tunnel the shader works
  out the tunnel's own lights instead.
- **Traffic** (`src/traffic.js`): every car looks five seconds ahead and settles on
  a line that will be clear by then. If there is none, it eases off and follows.
- **Sound** (`src/audio.js`, `src/citysounds.js`): there are no audio files. Music,
  rain, engine and thunder are synthesised live. The sounds of the city are worked
  out as short loops when the page loads.
- **Speed** (`src/quality.js`): a governor watches the time between frames and moves
  between seven levels of detail.
- **Pictures**: the posters and logos on the billboards, and the stills on the
  start screen, are the only image files. Some of the adverts are for real things.

The stack is Three.js, plain ES modules and Vite.

## URL Options

Add these to the address, for example `?nointro&seed=21&s=300&tunnel`.

| Option | What |
| --- | --- |
| `seed=21` | the same road and city every time; the music still differs |
| `s=300` | start 300 metres along |
| `nointro` | skip the start screen |
| `q=0` to `q=6` | fix the level of detail, 0 is the best |
| `tunnel` | a tunnel after 500 metres |
| `climb` | the first climb after 700 metres |
| `lm=0` to `lm=14` | only one kind of landmark; 7 is the duck |
| `dry` | no rain |

## Licence

[MIT](LICENSE).
