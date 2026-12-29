# Local feedback setup

Use Node 22.18 or newer. Run `npm ci` and `npm run dev` from the repository root. Open the [standalone feedback harness](http://127.0.0.1:5173/src/feedback/harness.html). It runs on the existing loopback Vite server. The harness uses synthetic screenshots and mock delivery.

1. Use the arrow keys and C outside the game menu to change position and camera. Open **Game menu**, then **Feedback**.
2. Try both **Game view** and **Menu/UI**. Add notes, or choose **Take screenshot** to preview a synthetic image. **Remove screenshot** clears the attachment. Switching contexts also clears the attachment.
3. Use Tab and Shift+Tab to move between controls. Space or Enter activates a focused button. Enter in Notes inserts a line break. Cancel or use Escape to return to the Feedback launcher. **Resume game** returns to play.
4. Try an empty note, open and cancel a draft, and reopen it. Then pick **Send feedback**. Drafts live in memory for the current page. Closing the form preserves the current draft. Reloading clears it.
5. Change **Mock delivery** outside the menu. Queue and failure let you retry the same reviewed payload or start a new draft. Starting a new draft clears the form. A queued report can still be delivered, and an unconfirmed report may already have arrived. Offline and unconfigured retain editable notes when delivery has yet to start. Close feedback and resume play while a delivery is pending.

Run `npm test` for session, keyboard-event, exact vendor hash and intercepted transport coverage. Scout still needs to check native dialog focus, keyboard behavior and preview in a real Mac browser.

## Framebriar and owner setup

Public source includes byte-pinned MIT browser files and their original notice. [VENDORED.json](vendor/framebriar/VENDORED.json) records the exact revision and file hashes. The harness calls the reviewed local preparation helper on explicit Send. Node tests exercise the stock one-shot sender with intercepted transport. Its retry parser is imported from the upstream telemetry module. The telemetry factory, durable worker and stock widgets do not run. The selected graph has no import-time outbound calls, listeners, timers or capture. Live delivery is unconfigured.

The live configuration uses game ID `tidekeepers` with v2 and telemetry disabled. Live playtesting requires the exact numeric origin <http://127.0.0.1:5173/>. The registry and service CORS both allow this origin for the build. `localhost` and other ports are outside that approval.

Live delivery remains unverified. When the approved live client is available, complete authorized onboarding through the private process at the confirmed origin. Then submit one neutral notes-only test and have the owner independently verify receipt. Keep the game local and limit feedback to development or explicitly private playtest builds.

The one-shot sender requires authorized runtime access and accepts a matching report ID with a `ready` or `processed` response. For a future adapter, prepare a reviewed payload once per form submission ID and reuse those exact bytes and the official report ID on retries. Translate the validated receipt back to the form submission ID. Retry guarantees depend on the service's deduplication window. The standalone form allows explicit retry during the current page lifetime. It does not run a background outbox.

## Future game hookup

The proposed #5 contract uses `mountFeedback({ menu, isMenuOpen, hold, adapter, capture })`. Mount inside the game menu in a development or private playtest build. The game menu owns its normal pause and input gate. The form can acquire a nested hold before opening. The returned release callback restores the prior hold exactly once, leaving a still-open game menu paused. Call the form's `close()` before hiding the game menu and `dispose()` when the menu is removed.

Capture and gameplay callbacks are host-owned. Freeze the exact avatar position and state, camera, simulation clock and animation under the hold. The host gate must cover frame polling and capture-phase input. Clear held movement and camera inputs around the modal and require fresh presses on resume. Feedback preserves text editing defaults and stops gameplay key events from bubbling out of the dialog.

Supply a capture provider only when the approved adapter can accept a reviewed PNG. **Game view** renders the frozen scene at actual screen resolution with the menu, dialog and dimming excluded. Confirm the rendered WebGL output is nonblank. **Menu/UI** captures the actual menu with the feedback form excluded. Each provider returns a PNG and an explicit nonblank result, and restores any temporary overlay state. The session rejects blank, empty and non-PNG previews and ignores stale capture results after close, removal or a context switch. Engine hookup and renderer proof are pending #5 coordination.
