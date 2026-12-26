# AGENTS.md — Kinetic Sketchbook Hero

## North Star
Build a single-viewport (`100dvh`), high-craft interactive hero page that feels like a flagship design-engineering showcase. The background should stay quiet, refined, and uncluttered—putting all attention on tactile drawing, buttery-smooth physics, and effortless intuition. It should look gallery-worthy in a 10–15 second screen recording with zero explanation needed.

---

## Core Concept (Keep Centered Around These Pillars)
1. **Boxy Grid Drawing Canvas**
   - The full-viewport background is an aesthetic, boxy grid canvas (think tactile drafting paper, architectural sketchbook, or crisp editorial grid—not a sterile default whiteboard).
2. **Live Pre-Drawn Doodles**
   - When the page loads, a curated set of pre-authored doodles draw themselves live right in front of the user, subtly framing the hero layout and signaling that the canvas is alive and drawable.
3. **Interactive Freehand Drawing**
   - Users can immediately draw their own doodles directly onto the canvas alongside the pre-drawn ones.
   - Strokes must look aesthetic and expressive even when drawn quickly with a mouse or trackpad (avoid raw, jagged, uniform-width lines).
4. **3-Mode Physics Toggle**
   - Provide a minimal, ultra-tactile toggle switch with three modes:
     - **No Gravity** (weightless / pinned)
     - **Gravity** (downward physical pull)
     - **Cursor Gravity** (doodles are pulled smoothly toward the user's cursor)
   - Both the pre-drawn doodles and user-drawn doodles participate seamlessly in the physics system.
5. **Instant Exit-to-No-Gravity Rule (Non-Negotiable)**
   - The exact instant the user's cursor leaves the canvas/viewport, physics must immediately switch to **No Gravity**—cutting gravitational/attractor forces on that exact frame and syncing the toggle UI back to **No Gravity**.
   - Hovering over internal floating UI elements (such as the toggle dock, nav, or hero CTA) must **not** falsely trigger this exit behavior.

---

## Creative & Technical Freedom (Brainstorm Before Building)
The details below are intentionally open—propose and execute the strongest creative direction:
- **Theme, Palette & Typography:** Choose the overall aesthetic direction, surface texture, grid styling, curated ink color(s), font pairing, and concise hero copy/concept.
- **Intro Doodle Choreography:** Decide what the pre-drawn doodles depict, how they relate visually to the hero typography/layout, and how their live drawing animation is paced.
- **Tactile Physics Feel:** Decide how strokes look and behave when transitioning between flat ink and physical objects (e.g., depth/shadow cues, colliding with hero typography or buttons, orbital/repulsion behavior so **Cursor Gravity** looks hypnotic rather than clumping into an ugly blob, and how the instant **No Gravity** switch decelerates smoothly instead of freezing jarringly).
- **Minimal UI & Micro-Interactions:** Design the toggle switch and any restrained supporting controls (like ink selection, undo, or replay), plus optional micro-polish (custom cursor cues, keyboard shortcuts, or subtle synthesized audio) without cluttering the viewport.
- **Stack & Libraries:** Choose the cleanest modern frontend stack, freehand stroke approach, 2D physics engine, and UI motion library for locked high-FPS fluidity.

---

## Quality Bar & Engineering Guardrails
- **"Smooth as Butter" Performance:** Target silky 60–120fps motion. Keep animation and physics loops completely out of React/framework re-render cycles, handle high-DPI (`devicePixelRatio`) canvas scaling cleanly, and use frame-rate-independent stepping.
- **Physics Stability:** Never let thin drawn strokes glitch, jitter, explode, or overlap awkwardly. Handle large numbers of user strokes gracefully so the canvas never turns messy or sluggish.
- **Zero Friction:** Drawing anywhere across open canvas space should never trigger accidental text selection or browser drag behavior. Resize events must keep the grid, canvas scale, and any layout boundaries cleanly aligned.
- **Visual Restraint:** Every visual element should earn its place. Keep the hero breathable, calm, and unmistakably high-taste.