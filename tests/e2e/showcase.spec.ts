import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/sarthakdeora/.gemini/antigravity-cli/brain/9ac0e238-105c-46e4-a20f-a7035d71b6e5';

test.describe('FREEHAND — Cartoon Cast, Dummy Navbar, Canvas/Alive Toggle & Drag/Throw', () => {
  test('verifies enlarged 12-entity cartoon cast, dummy navbar, Pac-Man draw fix, Alive drag-and-throw physics, and instant viewport exit', async ({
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

    await expect(page.locator('[data-testid="dummy-navbar"]')).toBeVisible();
    await expect(page.locator('[data-testid="version-toggle"]')).toBeVisible();
    await expect(page.locator('[data-app-version="canvas"]')).toHaveAttribute('data-active', 'true');

    // Wait for fonts + slower live intro choreography of all 12 cartoon entities (~3.0s)
    await page.waitForTimeout(3350);

    const afterIntro = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterIntro).toBeDefined();
    expect(afterIntro!.appVersion).toBe('canvas');
    expect(afterIntro!.canDraw).toBe(true);
    expect(afterIntro!.mode).toBe('zero');
    expect(afterIntro!.introCount).toBe(12);
    expect(afterIntro!.bodies.every((b) => b.finalized)).toBe(true);

    // 1. Draw a plain C-curve in Jet Ink -> MUST stay a regular stroke (NOT become a grey Pac-Man!)
    await page.click('[data-ink-id="jet"]');
    const cCx = 310;
    const cCy = 490;
    const cR = 32;
    await page.mouse.move(cCx + Math.cos(0.6) * cR, cCy + Math.sin(0.6) * cR);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      const a = 0.6 + (i / 20) * (Math.PI * 2 - 1.2);
      await page.mouse.move(cCx + Math.cos(a) * cR, cCy + Math.sin(a) * cR);
    }
    await page.mouse.up();

    // 2. Draw an explicit Pac-Man wedge with inward V-mouth in Jet Ink -> becomes vibrant GOLD Pac-Man!
    const pmCx = 1045;
    const pmCy = 640;
    const pmR = 34;
    const startA = 0.55;
    const endA = Math.PI * 2 - 0.55;
    await page.mouse.move(pmCx + Math.cos(startA) * pmR, pmCy + Math.sin(startA) * pmR);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      const a = startA + (i / 24) * (endA - startA);
      await page.mouse.move(pmCx + Math.cos(a) * pmR, pmCy + Math.sin(a) * pmR);
    }
    // Draw explicit V-mouth inward to center and back out
    await page.mouse.move(pmCx + Math.cos(endA) * pmR * 0.45, pmCy + Math.sin(endA) * pmR * 0.45);
    await page.mouse.move(pmCx, pmCy);
    await page.mouse.move(pmCx + Math.cos(startA) * pmR * 0.45, pmCy + Math.sin(startA) * pmR * 0.45);
    await page.mouse.move(pmCx + Math.cos(startA) * pmR, pmCy + Math.sin(startA) * pmR);
    await page.mouse.up();

    const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(selectedText).toBe('');

    const afterDraw = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterDraw!.userStrokeCount).toBe(2);
    const userBodies = afterDraw!.bodies.filter((b) => b.source === 'user');
    // User strokes MUST NEVER convert into Pac-Man — always pure freehand strokes!
    expect(userBodies.every((b) => b.animKind === undefined)).toBe(true);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/v4_01_canvas_pacman_fix.png`,
    });

    // 3. Switch to ALIVE mode -> test smooth GRAB, DRAG & THROW of a live character!
    await page.click('[data-app-version="alive"]');
    await expect(page.locator('[data-app-version="alive"]')).toHaveAttribute('data-active', 'true');
    await expect(page.locator('[data-testid="ink-palette"]')).toHaveCount(0);

    await page.waitForTimeout(220);

    const aliveBeforeGrab = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    const target = aliveBeforeGrab!.bodies.find((b) => b.id === 'intro-mickey')!;
    expect(target).toBeDefined();

    // Grab Mickey, drag swiftly across the sheet, and fling!
    await page.mouse.move(target.x, target.y);
    await page.mouse.down();
    await page.waitForTimeout(50);

    const whileGrabbed = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(whileGrabbed!.grabbedId).toBe('intro-mickey');

    // Smooth brisk drag rightward and upward
    await page.mouse.move(target.x + 280, target.y - 160, { steps: 10 });
    const afterDragPos = await page.evaluate(() => {
      const s = window.__SKETCH_DEBUG__?.getSnapshot();
      return s?.bodies.find((b) => b.id === 'intro-mickey');
    });
    expect(afterDragPos!.x).toBeGreaterThan(target.x + 180);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/v4_02_alive_dragging.png`,
    });

    // Release -> fling smoothly!
    await page.mouse.up();
    await page.waitForTimeout(350);

    const afterThrow = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(afterThrow!.grabbedId).toBeNull();
    // Drawing is disabled in Alive mode: dragging & throwing must add 0 user strokes!
    expect(afterThrow!.userStrokeCount).toBe(aliveBeforeGrab!.userStrokeCount);

    const mickeyAfterThrow = afterThrow!.bodies.find((b) => b.id === 'intro-mickey')!;
    expect(Number.isFinite(mickeyAfterThrow.x)).toBe(true);
    expect(Number.isFinite(mickeyAfterThrow.y)).toBe(true);
    expect(mickeyAfterThrow.x).toBeGreaterThan(30);
    expect(mickeyAfterThrow.x).toBeLessThan(1410);

    // 4. Gravity mode + navbar hover immunity + exact-frame viewport exit
    await page.click('[data-physics-mode="gravity"]');
    await page.waitForTimeout(500);
    const navBox = await page.locator('[data-testid="dummy-navbar"]').boundingBox();
    await page.mouse.move(navBox!.x + navBox!.width * 0.5, navBox!.y + navBox!.height * 0.5);
    await page.waitForTimeout(100);
    const duringNavHover = await page.evaluate(() => window.__SKETCH_DEBUG__?.getSnapshot());
    expect(duringNavHover!.mode).toBe('gravity');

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

    expect(consoleErrors).toEqual([]);
  });
});
