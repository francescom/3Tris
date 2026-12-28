3Tris is a 3D Tetris like game in HTML5 (HTML+Javascript)

One responsive page for phones, tablets and computers. No dependencies, no build: open `index.html`.

- Keyboard: arrow keys move the piece, A S D rotate it, space drops it
- Touch: one finger moves the piece, two fingers rotate it (drag or twist), a tap with three fingers drops it

Two graphics, to choose from the menu (Esc on the keyboard), which also pauses the game:

- Classic: the original 3D engine, on a 2D canvas (`jsinc/js_3d_engine.js`)
- Ray: real time ray tracing in WebGL 2, without libraries (`jsinc/raytrace.js`). It adapts its quality to the speed of the device; add `?fps` to the address to see it

Old browsers, without WebGL 2, get the Classic one.

You can play it online at https://www.pangoo.it/3tris/

---

The original '80s Macintosh 68K game:

https://www.macintoshrepository.org/5629-3tris

http://esurfers.com/francesco/gadgets.htm

https://www.youtube.com/watch?v=TIkTTF71uvE
