# Ayubihs Magic

**By [YOLOW92](https://github.com/YOLOW92)** · [中文说明](README.zh-CN.md)

A Shibuya crossing you can tear down with magic, then hold R and watch it put itself back together. It runs in the browser.

**[Play it here](https://yolow92.github.io/ayubihs-magic/)** (desktop Chrome or Edge, a real graphics card, about 160 MB on the first visit)

![The street at the start, with the YOLOW92 billboard](media/opening.jpg)

It is dusk, the rain has just stopped, and you are a figure in a raincoat. There are no levels, no enemies and no score. Knock down whatever you like.

**About the name.** *Ayubihs* is *shibuya* spelled backwards, which is what the R key does: it runs the street backwards in time.

| | |
|---|---|
| ![Fire Blast against a building](media/blast.jpg) | ![Frostbreak, a frozen street corner shattering](media/frostbreak.jpg) |
| ![Meteor](media/meteor.jpg) | ![The station taking a hit](media/station.jpg) |

All pictures are straight from the game, 1080p, high quality.

## The nine spells

The in-game text is Chinese, so the names on screen are given too.

| Key | Spell | What it does |
|---|---|---|
| 1 | Fire Blast 爆炎 | A ball of compressed fire that explodes where it lands. Glass breaks outward in rings. Hold to charge it to about twice the size. Wrecked cars go up as well |
| 2 | Earthsplitter 地裂 | Slam the ground and a crack runs towards your crosshair. Send it under a building and the columns go row by row |
| 3 | Gravity 引力 | Hold: light bends, loose things float up and gather in a ball. Release to throw it |
| 4 | Lightning 落雷 | The whole street turns white, thunder follows a moment later, the lights nearby go out |
| 5 | Gale 狂风 | Hold for a tornado that follows the crosshair. Release to fling what it carries |
| 6 | Cold Snap 寒潮 | Frost creeps along the ground and walls. Whatever froze breaks at a touch |
| 7 | Fire Tornado 火龙卷 | Fire plus wind. Hold it, and it burns, blackens and lifts cars along its way |
| 8 | Frostbreak 冰封碎城 | Freeze a whole street corner, wait a beat, shatter it with one blow |
| 9 | Meteor 陨石 | The biggest one. Stand back |

A good first round: a few Fire Blasts at the building in front of you, then press 2 and tear through its base. When it is down, hold R.

## Controls

Click once to start.

| Key | Action |
|---|---|
| Left mouse button | Cast. Some spells charge or keep going while held |
| 1 to 9, mouse wheel | Choose a spell |
| W A S D, Shift | Walk, run |
| Space | Jump |
| E (hold) | Hover for about three seconds, recovers on the ground |
| **R (hold)** | **Rewind time.** Glass flies back into its frames, buildings rise out of the rubble. You stay in the present and can walk around while it happens. Let go and time continues from there |
| Backspace | Reset the street |
| Tab | Settings: slow motion, quality, spell strength, fog, wet ground, camera, volume |
| H | Hide the interface for screenshots |
| F11 | Full screen |
| Esc | Pause |

## Run it on your computer

You need [Node.js](https://nodejs.org/) 22.12 or newer and a recent Chrome or Edge.

```
git clone https://github.com/YOLOW92/ayubihs-magic.git
cd ayubihs-magic
npm install
npm run dev
```

Then open the address it prints.

For a build that loads faster (needs bash, so Linux, macOS or WSL):

```
npm run build
SLIM=1 tools/pack.sh . dist
npx vite preview
```

`tools/pack.sh` prepares the geometry ahead of time. If the `ktx` command from [KTX-Software](https://github.com/KhronosGroup/KTX-Software) is installed, it also converts two large effect textures. The game works without this step, it just loads more slowly.

`python3 tools/pages.py dist` serves the build the way GitHub Pages does.

Things you can add to the address: `?q=high`, `medium` or `low` sets the quality, `?scale=1` keeps native resolution, `?phys=old` switches physics from the default custom solver to Rapier.

## Performance

- Measured on an NVIDIA 测试显卡 with 12 CPU cores, 1080p, high quality, no frame cap: about 6 ms per frame on average with all nine spells and two collapsing buildings, 99th percentile 11 to 13 ms. Loading took about 14 seconds from a local server.
- An older build on an NVIDIA 测试显卡 with only two CPU cores: about 17 ms on average and 45 ms at the 99th percentile in a similar scene. CPU cores matter a lot here.
- The target was a 测试显卡 at 1080p and 60 fps. **That card has not been tested.**
- If it stutters, press Tab, set the quality to medium or low, and reload the page. Low also turns off the station, the street mannequins and the newer effects.
- If the game says the browser is not using your graphics card, turn on graphics acceleration in the browser settings (`chrome://settings/system`) and restart it.

## Known issues

- Desktop only. Phones, tablets and touch screens do not work. Firefox and Safari have not been tested.
- The interface is in Chinese only.
- After Esc, Chrome refuses to capture the mouse again for about a second, so clicking "continue" right away can take a moment.
- Dust is thick for a few seconds after a collapse and can hide what you cast into it.
- The frame of a lightning strike is overexposed and the bolt itself is hard to see.
- With the automatic quality setting, the picture can get softer during a collapse and sharpens again afterwards.
- The three large towers only lose their skin and street side. The three smaller buildings around the crossing collapse completely.
- You can rewind about one minute.
- When you aim high up, the camera gets close and the character fades to a dotted silhouette.

## How it works

- **Effects.** Explosions, fire, smoke, dust, frost and glass use my own shaders on three.js. Fire and smoke were simulated with a solver written for this game (`assets-src/fx`), packed as small volumes and image sequences, and lit in the scene.
- **Buildings that break.** Each destructible building is made of separate columns, slabs, walls and windows with known connections. Cut enough of them and the load goes elsewhere until something gives. Broken pieces show their inside: concrete, rebar, rooms.
- **Rewind.** Physics runs in a worker and keeps keyframes plus a log of every change. Effects are functions of time, so they simply play backwards. Sound does too, including the music.
- **Physics.** The default is a custom rigid body solver in C++ compiled to WebAssembly with SIMD and threads (`lab/physics/custom/src`); [Rapier](https://rapier.rs/) sits behind the same interface as a fallback.
- **Parallel loading.** Models and textures are unpacked in worker threads while the rest of the scene is being set up.
- **Threads on GitHub Pages.** Shared memory needs two response headers that Pages does not send. A small service worker (`public/sw.js`) adds them. If that fails, the game runs on one thread.
- **The place.** The skyline is based on open 3D city data of Shibuya. The buildings at the crossing, the signs and the station are made up, and generated by the scripts in `assets-src`.

| Folder | Contents |
|---|---|
| `src` | The game |
| `public` | Everything the game loads |
| `assets-src` | Python scripts that generated the models, textures, effects, sounds and music. They are here to read and reuse. They need tools such as NumPy, Blender and ffmpeg, plus the original recordings and motion data, which are not included. Run them from the repository root, output paths differ per script |
| `lab/physics/custom/src` | C++ source of the custom solver |
| `tools` | Packing and a local test server |

Comments in the code are in Chinese.

## License

- **Code:** [Apache License 2.0](LICENSE), see also [NOTICE](NOTICE).
- **My own models, textures, effects, sounds and music:** [CC BY 4.0](LICENSE-ASSETS.md). Please credit "Ayubihs Magic by YOLOW92".
- **Assets by others:** each under its own license, listed in [CREDITS.md](CREDITS.md). License texts are in [licenses](licenses/README.md).

© 2026 YOLOW92
