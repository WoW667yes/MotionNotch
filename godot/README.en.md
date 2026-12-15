# MotionNotch · Test a sprite clip in Godot

[简体中文](README.md) · [Editor quick start](../QUICKSTART.en.txt)

Use this scene to answer two questions: **Does the cue follow the right pose?**
**Does the hit wait for actual contact?** The web editor works without Godot.
To run the optional demo, use a local Godot 4 installation. The project targets
Godot 4.3+; the headless checks used 4.7.2. The engine is not bundled.

## Start with the sample

1. In Godot, import [project.godot](project.godot). Run the main scene with F5.
   In the top-right menu choose **English**. This affects the current run,
   independently of your browser. Project and clip names stay as the author
   entered them.
2. Press **Space** or click **Attack**. The nearby dummy starts 195 px away.
   On the first bundled clip, contact at 290 ms takes HP from 100 to 86, adds
   24 px of knockback and starts a 45 ms hitstop. One attack hits this target
   at most once. **R** resets the dummy. Move its distance to 500 px and repeat:
   no damage, knockback or contact pause should occur.
3. **F** tests cancellation. Try it early and again during the cancel window.
   Another attack input just before the window can be buffered. Drag the bottom
   slider for a silent pose check: it is not an attack. Use **Hitboxes** to see
   the collision area. The **Sound** toggle only affects a real audio backend.
4. Switch back to **简体中文** or **English** while an action is running. The
   switch changes labels, not the player clock, target, input buffer or damage.

## Send your work to this scene

First **Save project** in the web editor. For rig work, **Bake to clip** first.
Then **Export → Godot motion data**. Choose **Open project…** in the running
scene and select the exported JSON. Do not use the atlas ZIP, its atlas.json,
a frame PNG or the revision brief. The file chooser and low-level engine
messages may use another language. The v1 player retains its original Chinese
diagnostic text so integrations that read it remain compatible.

To reproduce the timeline example, open [the source](example.forgeframe.json)
in the editor, drag pose 4 onto 6 in its first clip, then export. Alternatively,
load [the expected result](../examples/reordered.forgeframe.json) in the scene.
The timeline cues move to 430 ms. The active range is 290 ms inclusive through
465 ms exclusive; a late first contact at 400 ms should still land. Contact
events are conditional, not additional scheduled hits.

## If an import fails

- Use the full motion JSON with embedded PNG, JPEG or WebP images. External
  image URLs are not fetched. Check the image dimensions against the project.
- Check for duplicate frame IDs, missing image references, out-of-bounds crops,
  nonpositive durations and event bindings pointing at deleted frames.
- Large files are limited to 256 MiB, with separate limits on image pixels,
  encoded data, asset and clip counts. Split an oversized project first.
- A syntactically valid event attached to the wrong pose cannot be repaired by
  guessing. Check the intended pose and the event's start frame in the editor.

The reusable script is [forgeframe_player.gd](addons/forgeframe/forgeframe_player.gd).
The scene uses axis-aligned hitboxes and one test target. It is not a complete
game controller, physics simulation or multi-hit combat system.

## Repeat the checks

From the repository root, with Python 3, Node and a local Godot executable on
PATH (or set GODOT_BIN to that executable):

    python3 build.py
    node --test tests/*.test.cjs
    python3 tests/godot_contract.test.py
    python3 tests/event_roundtrip.py
    python3 tests/bilingual_roundtrip.py

The last test switches the actual demo controls under headless Godot and replays
both editor exports against the same reference. The web-side test uses an event
adapter, not a real browser. It does not establish visual fit, native downloads,
audio output or performance on your device.

## Reading short holds in SpriteFrames

Run `python3 tests/hold_roundtrip.py` in the editor root. The v1 JSON and the
player use milliseconds. At playback speed 1, divide a SpriteFrames relative
duration by the animation FPS, then multiply by 1000 to obtain milliseconds.
The helper keeps 1 FPS for clips with no holds under 10 ms. For shorter holds it
increases both FPS and weights together, avoiding Godot’s 0.01 minimum relative
duration without changing the clip. Always read the actual animation speed.
If the hold range cannot fit in the resource, check the null return and
`last_error`. SpriteFrames is for image timing; use the player for combat cues.
