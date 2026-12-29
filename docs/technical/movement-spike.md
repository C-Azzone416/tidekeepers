# Follow camera prototype

**Decision.** This harness exercises the Follow camera with solid-colour primitives. It keeps the avatar
and nearby ground readable in a low third-person view while showing the coast,
horizon, and sky. Controls remain world-relative. WASD, arrow keys, or the
direction pad move the avatar in the same world directions throughout a turn.

## Run and match the reference view

Use Node 22.18 or newer. From this checkout, run `npm ci` and `npm run dev`,
then open <http://127.0.0.1:5173/> in a WebGL 2 browser. For the built version,
run `npm run build` and `npm run preview`, then open
<http://127.0.0.1:4173/>. Stop the server with Ctrl+C. Run `npm run check` for
type checking, tests, and the production build.

Reload and release all inputs. The 16:9 scene canvas is the reference frame. The camera has a 48° vertical field of view and starts at
(+0.65, +2.65, +5.8) m relative to the avatar's ground-contact point at
(X=0, Z=4). It looks toward (+0.35, +1.65, −3.2) m relative to the same point.
The avatar is 1.7 m tall, and the sea lies north of the cliff crest at Z=−10.
Use the untouched view to compare framing. Record the aspect ratio if the
native-resolution canvas differs from 16:9.

The boom stays on the usual shoulder. The eye turns toward sideways travel
by up to 18° and eases back to centre on release, with a steering limit of
about 83° per second. The near-plane clearance sphere keeps the camera
outside solid rocks and terrain. The eye rises progressively when it
approaches a tall rock and lowers as clearance returns. Rocks that block the
sightline to the avatar fade while retaining collision. The same opacity
controls the shadow depth pass. At zero opacity the blocker casts no shadow,
and on recovery both colour and shadow return.

## Native-resolution Mac verification

1. Use the production preview, browser zoom at 100%, and the Mac's native
   display mode. Record model/GPU, macOS, browser/version, display mode and
   refresh rate, browser zoom, CSS canvas and drawing-buffer dimensions, and
   DPR. Begin with the untouched spawn. Use the
   browser's console to record the canvas details:

   ```js
   (() => {
     const canvas = document.querySelector('.viewport canvas');
     const gl = canvas.getContext('webgl2');
     return {
       css: [canvas.clientWidth, canvas.clientHeight],
       canvasBuffer: [canvas.width, canvas.height],
       glBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
       dpr: devicePixelRatio,
       antialias: gl.getContextAttributes().antialias,
       renderer: gl.getParameter(gl.RENDERER),
     };
   })()
   ```

   The expected buffer is CSS size × actual DPR, rounded down to whole
   pixels. Compare that calculation with both buffer readings and report any
   hardware/browser limit. Check both native and 16:9 canvases if they differ.
   Check for console errors and confirm Network shows only loopback requests.
2. Walk left toward the tall box (X −6 to −3, Z −2 to 1).
   Slide along its front and sides, round a corner, and walk behind its
   north face. The box should fade when it covers the avatar and regain
   colour as the sightline clears. Collision remains active while it is
   faded. Watch the shadow soften during the fade and disappear when the box
   does. Check that neither the box nor its shadow flickers on approach or
   retreat, and that the avatar and horizon stay in view.

   Replay each route from reload. Release the prior key at each arrow.

   - W 1.2 s → A 1.2 s → W 0.7 s → A 0.45 s → S 0.5 s. Check the view before S
     and at contact. Then hold W for 0.7 s and release for 0.5 s. Continue
     walking north past Z≈−5.5, until about Z=−9, to verify the box fully
     returns. At Z≈−5.5 the sightline can still cross the box with the
     fixed-length boom, so a partially or fully faded box is expected.
   - W 2.5 s → A 1.4 s → S 1.5 s. Watch the continuous turn near the west
     end of the box.
   - W 2.5 s → A 2 s → S+D 1.5 s. Repeat with a brief release between
     directions. Watch the rightward reversal and keep the avatar and
     horizon in view. Repeat with a narrow and a wide canvas.

3. Walk up and over the grassy shoulder near (−5, −4) and back down at a
   diagonal. The camera should clear the uphill surface, avoid a ground flash
   at the crest, and remain stable through the descent. Walk each cliff edge
   and two corners while holding outward or diagonal input. The avatar
   should stop at the crest and slide along the visible edge. For the north
   crest, reload and hold W at X=0 to approach through the clear central
   ground. The box route tests obstacle contact separately.
4. Hold D, reverse to A, then release. Repeat W → S and drag the comparison
   across left and right terrain features. Check for snap turns, oscillation,
   backward camera flips, or continued movement after key release or tab blur.
   Check the direction pad on touch hardware when available.
5. In the diagonal route, check the brief recovery as the sightline moves
   around the box near Z≈−5.4. Both colour and shadow should return together.
   Continue through the second occlusion and confirm the shadow fades again.
6. On the native canvas, record 10 seconds still at spawn and 20 seconds
   moving through the box corner and hill. Record median and 95th-percentile
   frame times and note frames over 16.7 ms on a 60 Hz display.

See the [world contract](world-contract.md) for coordinates, collision, and
terrain sampling.
