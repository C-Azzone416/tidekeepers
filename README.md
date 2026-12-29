# tidekeepers

A coastal open-world exploration and home-building game. Local development only.

## Run it

Needs Node 22.18 or newer.

```sh
npm ci
npm run dev
```

Then open <http://127.0.0.1:5173/>. Stop the server with Ctrl+C.

Walk with WASD, the arrow keys, or the on-screen direction pad. Use the
primitive coastal test scene to try the third-person Follow camera. The
[prototype guide](docs/technical/movement-spike.md) covers the reference view
and manual checks. The [world contract](docs/technical/world-contract.md)
describes terrain and collision.

## Feedback

See the [local feedback setup guide](src/feedback/README.md) for the mock harness and live delivery prerequisites.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on `127.0.0.1:5173` |
| `npm run build` | Production build into `dist/` (not committed) |
| `npm run preview` | Serves the last build on `127.0.0.1:4173` |
| `npm test` | Tests in `tests/`, plus any `docs/home/**/*.test.mjs` |
| `npm run check` | Type check, tests and build; the same command CI runs |

Both servers accept connections from this machine only. If a port is already in
use, the command stops with an error instead of picking another port.

## Layout

| Path | Contents |
| --- | --- |
| `src/` | Game code |
| `tests/` | Automated tests, run by Node's built-in test runner |
| `docs/technical/` | Engine, camera and world-contract decisions |
| [`docs/world/`](docs/world/README.md) | World design |
| `docs/art/`, `art/` | Art direction and assets |
| [`docs/home/`](docs/home/README.md) | Home-building design |

## Dependencies

- **Three.js**: WebGL 2 terrain and camera.

- **Vite**: development server and production build.
- **TypeScript** and **@types/node**: type checking only. Node runs the tests directly.
