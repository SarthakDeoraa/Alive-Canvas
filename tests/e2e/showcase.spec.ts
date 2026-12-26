import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/sarthakdeora/.gemini/antigravity-cli/brain/9ac0e238-105c-46e4-a20f-a7035d71b6e5';

test.describe('FREEHAND — Kinetic Sketchbook Showcase', () => {
  test('verifies fine-liner pop-culture doodles, clean grid, hand-inked wordmark, 3 physics modes, UI hover immunity, and instant viewport exit', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(String(err));
    });

    await page.goto('/');
    await page.waitForSelector('[data-testid="sketch-canvas"]');

    // Verify top-right gravity telemetry badge is completely gone
    await expect(page.locator('[data-testid="physics-telemetry"]')).toHaveCount(0);

    // Wait for fonts + live intro doodle choreography (~2.1s) to finish cleanly
    await page.waitForTimeout(2300);

    const afterIntro = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterIntro).toBeDefined();
    expect(afterIntro!.mode).toBe('zero');
    expect(afterIntro!.introCount).toBe(7);
    expect(afterIntro!.bodies.every((b) => b.finalized)).toBe(true);

    // Screenshot 1: Overhauled intro state (pure square grid, FREEHAND wordmark, 7 niche fine-liner doodles)
    await page.screenshot({
      path: `${ARTIFACT_DIR}/v2_01_intro.png`,
    });

    // 2. Interactive fine-liner freehand drawing in new vibrant colors (zero text selection!)
    await page.click('[data-ink-id="pink"]');
    await page.mouse.move(310, 325);
    await page.mouse.down();
    for (let i = 1; i <= 18; i++) {
      const t = i / 18;
      await page.mouse.move(
        310 + t * 145 + Math.sin(t * Math.PI * 2) * 18,
        325 + Math.cos(t * Math.PI * 2) * 24
      );
    }
    await page.mouse.up();

    await page.click('[data-ink-id="violet"]');
    await page.mouse.move(1025, 315);
    await page.mouse.down();
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      await page.mouse.move(
        1025 + Math.cos(t * Math.PI * 2) * 38,
        350 + Math.sin(t * Math.PI * 2) * 32
      );
    }
    await page.mouse.up();

    const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(selectedText).toBe('');

    const afterDraw = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterDraw!.userStrokeCount).toBe(2);
    expect(afterDraw!.strokeCount).toBe(9);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/v2_02_drawn.png`,
    });

    // 3. Switch to Gravity mode -> verify downward fall & stability
    const yBeforeGravity =
      afterDraw!.bodies.reduce((sum, b) => sum + b.y, 0) / afterDraw!.bodies.length;
    await page.click('[data-physics-mode="gravity"]');
    await expect(page.locator('[data-physics-mode="gravity"]')).toHaveAttribute(
      'data-active',
      'true'
    );

    await page.waitForTimeout(950);

    const inGravity = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(inGravity!.mode).toBe('gravity');
    expect(inGravity!.gravity.y).toBeGreaterThan(1);
    const yInGravity =
      inGravity!.bodies.reduce((sum, b) => sum + b.y, 0) / inGravity!.bodies.length;
    expect(yInGravity).toBeGreaterThan(yBeforeGravity + 120);

    for (const b of inGravity!.bodies) {
      expect(Number.isFinite(b.x)).toBe(true);
      expect(Number.isFinite(b.y)).toBe(true);
      expect(b.y).toBeLessThan(960);
      expect(b.x).toBeGreaterThan(-40);
      expect(b.x).toBeLessThan(1480);
    }

    await page.screenshot({
      path: `${ARTIFACT_DIR}/v2_03_gravity.png`,
    });

    // 4. Internal UI hover immunity (dock + top-right sound toggle must NOT trigger exit!)
    const dockBox = await page.locator('[data-testid="physics-dock"]').boundingBox();
    const soundBox = await page.locator('[data-testid="sound-toggle"]').boundingBox();
    expect(dockBox && soundBox).toBeTruthy();

    await page.mouse.move(dockBox!.x + dockBox!.width * 0.5, dockBox!.y + dockBox!.height * 0.5);
    await page.waitForTimeout(120);
    await page.mouse.move(
      soundBox!.x + soundBox!.width * 0.5,
      soundBox!.y + soundBox!.height * 0.5
    );
    await page.waitForTimeout(120);

    const afterUIHoverGravity = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterUIHoverGravity!.mode).toBe('gravity');

    // 5. Cursor Gravity -> smooth non-clumping orbit WITHOUT any big cursor circle
    await page.click('[data-physics-mode="cursor"]');
    await expect(page.locator('[data-physics-mode="cursor"]')).toHaveAttribute(
      'data-active',
      'true'
    );

    await page.mouse.move(740, 420, { steps: 12 });
    await page.waitForTimeout(1150);

    const inCursor = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(inCursor!.mode).toBe('cursor');
    expect(inCursor!.attractorActive).toBe(true);

    const distances = inCursor!.bodies.map((b) => Math.hypot(b.x - 740, b.y - 420));
    const avgDist = distances.reduce((a, b) => a + b, 0) / distances.length;
    const minDist = Math.min(...distances);
    expect(avgDist).toBeLessThan(340);
    expect(avgDist).toBeGreaterThan(75);
    expect(minDist).toBeGreaterThan(35);

    // Hover dock in Cursor Gravity -> stays in Cursor Gravity
    await page.mouse.move(dockBox!.x + dockBox!.width * 0.5, dockBox!.y + dockBox!.height * 0.5);
    await page.waitForTimeout(120);
    const afterUIHoverCursor = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterUIHoverCursor!.mode).toBe('cursor');

    await page.mouse.move(740, 420, { steps: 8 });
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${ARTIFACT_DIR}/v2_04_cursor_orbit.png`,
    });

    // 6. Instant Exit-to-No-Gravity Rule (exact frame synchronous cut)
    const exactFrameAfterExit = await page.evaluate(() => {
      document.documentElement.dispatchEvent(
        new MouseEvent('mouseleave', { bubbles: false, cancelable: false, clientX: -1, clientY: 300 })
      );
      return window.__SKETCH_DEBUG__?.getSnapshot();
    });

    expect(exactFrameAfterExit!.mode).toBe('zero');
    expect(exactFrameAfterExit!.gravity).toEqual({ x: 0, y: 0 });
    expect(exactFrameAfterExit!.attractorActive).toBe(false);
    await expect(page.locator('[data-physics-mode="zero"]')).toHaveAttribute('data-active', 'true');

    await page.waitForTimeout(750);
    const afterCoast = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    const maxSpeedAfterCoast = Math.max(...afterCoast!.bodies.map((b) => b.speed));
    expect(maxSpeedAfterCoast).toBeLessThan(0.25);

    // 7. Resize stability
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(250);
    const canvasDims = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="sketch-canvas"]') as HTMLCanvasElement;
      return { styleW: c.style.width, styleH: c.style.height, w: c.width, h: c.height };
    });
    expect(canvasDims.styleW).toBe('1024px');
    expect(canvasDims.styleH).toBe('768px');
    expect(canvasDims.w).toBe(2048);

    expect(consoleErrors).toEqual([]);
  });
});
