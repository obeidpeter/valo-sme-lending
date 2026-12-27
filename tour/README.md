# Order tour, 3D scene

This folder builds `Valo-Tour.js`, the optional 3D view used by `ui/tour.mjs`. The tour works without it. The page asks for the file only when a visitor presses the load button.

Keep `Valo-Tour.js` in the same folder as `Valo-Demo.html`. It is one classic script. It needs no server, makes no requests and holds its own picture data.

## Build

```sh
npm ci            # three, esbuild and sharp at the versions in package.json
npm run build     # writes ../Valo-Tour.js and THIRD-PARTY.txt, and prints the sizes
npm run bake      # only after changing shapes or lights: several minutes, all cores
```

`npm run bake` rewrites `src/light.webp` and `src/charts.json`. Run `npm run build` after it. A build with charts that do not match the shapes shows light in the wrong places.

## How it works

- `src/model.mjs` makes every object from code. There are no model files. `src/shapes.mjs` holds the shape tools.
- `bake.mjs` traces light through the same shapes and saves it as one picture, so a phone does not work out shadows.
- `src/scene.mjs` draws the scene. `src/shaders.mjs` holds the materials, the glass and the ring of light. `src/labels.mjs` draws the invoice, the lender's sign and the calendar page.
- The scene draws only when something changes. It stops when it is off screen or the tab is hidden.

## Use

```js
const scene = await ValoTour.mount(element, {stop: 0, state: {wide: true, bank: 'cedar'}, still: false, onPick, onLost})
scene.set(1, {wide: false, bank: 'grove', accepted: true})
scene.zoom(1.5)      // 1 to 2
scene.turn(10)       // degrees, within limits
scene.reset()        // whole scene, zoom 1
scene.resize()
scene.stats()        // frames drawn, milliseconds taken by the last one, current view and state
scene.dispose()      // frees the graphics memory
```

Stops are 0 boxes, 1 lender, 2 shop, 3 calendar and receipt. State keys are `wide`, `bank`, `accepted`, `missing`, `day`, `late` and `cost`. `still: true` changes the view without moving. `mount` rejects when the browser has no WebGL 2.

## Checks

`browser/test_tour.py` covers the still tour, the scene, its failures and the size limit of 1,500,000 bytes compressed.
