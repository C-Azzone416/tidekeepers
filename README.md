# tidekeepers

A coastal open-world exploration and home-building game. Local development only.

## Run it

Needs Node 22.18 or newer.

```sh
npm ci
npm run dev
```

Then open <http://127.0.0.1:5173/>. Stop the server with Ctrl+C.

The game is not here yet: the page currently shows a one-line scaffold message.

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

The `docs/` and `art/` folders arrive with their own pull requests.

## Development dependencies

- **Vite**: development server and production build.
- **TypeScript** and **@types/node**: type checking only. Node runs the tests directly.
