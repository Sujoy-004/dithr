import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAYER1_PNG = path.join(__dirname, 'fixtures', 'layer1-red.png');
const LAYER2_PNG = path.join(__dirname, 'fixtures', 'layer2-blue.png');

async function sampleCanvasPixel(page: Page, nx: number, ny: number): Promise<number[]> {
  return page.evaluate(
    ({ xRatio, yRatio }) => {
      const pipeline = (window as any).getActivePipeline?.();
      if (pipeline) {
        pipeline.render(0);
      }
      const canvas = document.querySelector(
        'canvas[aria-label="Media viewport canvas"]'
      ) as HTMLCanvasElement | null;
      if (!canvas) throw new Error('Canvas not found');
      const w = canvas.width || 256;
      const h = canvas.height || 256;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) throw new Error('2D context unavailable');
      ctx.drawImage(canvas, 0, 0, w, h);
      const px = Math.min(w - 1, Math.max(0, Math.floor(w * xRatio)));
      const py = Math.min(h - 1, Math.max(0, Math.floor(h * yRatio)));
      return Array.from(ctx.getImageData(px, py, 1, 1).data);
    },
    { xRatio: nx, yRatio: ny }
  );
}

async function setRangeSlider(page: Page, ariaLabel: string, value: number): Promise<void> {
  await page.evaluate(
    ({ label, val }) => {
      const el = document.querySelector(`input[type="range"][aria-label="${label}"]`) as HTMLInputElement | null;
      if (!el) throw new Error(`Slider "${label}" not found`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, String(val));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { label: ariaLabel, val: value }
  );
}

test.describe('Multi-Layer Media Pipeline, Transform, Lifecycle & Persistence E2E', () => {
  test('multi-layer upload, simultaneous rendering, transforms, lifecycle, and session recovery', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto('/studio/?test=1');
    await page.waitForSelector('canvas[aria-label="Media viewport canvas"]');

    // 1. Upload Layer 1 via dropzone file chooser
    const [fc1] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: /Load media/i }).click(),
    ]);
    await fc1.setFiles(LAYER1_PNG);
    await expect(page.getByText('256x256').first()).toBeVisible();
    await page.waitForTimeout(250);

    const pLayer1 = await sampleCanvasPixel(page, 0.05, 0.05);
    expect(pLayer1[0]).toBeGreaterThan(200);
    expect(pLayer1[1]).toBeLessThan(80);

    // 2. Add Layer 2 and upload distinct media via Effects tab
    await page.getByRole('button', { name: 'Add Layer' }).click();
    await page.getByRole('tab', { name: 'Effects tab' }).click();
    const [fc2] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'image', exact: true }).click(),
    ]);
    await fc2.setFiles(LAYER2_PNG);
    await page.getByRole('tab', { name: 'Layers tab' }).click();
    await page.waitForTimeout(300);

    // Layer 2 (Normal 100%) covers Layer 1
    const pLayer2 = await sampleCanvasPixel(page, 0.05, 0.05);
    expect(pLayer2[2]).toBeGreaterThan(200);
    expect(pLayer2[0]).toBeLessThan(80);

    // 3. Transform & Opacity on Layer 2 -> both layers visible simultaneously
    await setRangeSlider(page, 'position x', 0.5);
    await setRangeSlider(page, 'scale (uniform)', 0.75);
    await setRangeSlider(page, 'rotation angle', 15);
    await setRangeSlider(page, 'layer opacity', 0.8);
    await page.waitForTimeout(250);

    const leftPixel = await sampleCanvasPixel(page, 0.05, 0.05);
    const rightPixel = await sampleCanvasPixel(page, 0.8, 0.5);
    expect(leftPixel[0]).toBeGreaterThan(200);
    expect(leftPixel[2]).toBeLessThan(80);
    expect(rightPixel[2]).toBeGreaterThan(180);

    // 4. Layer lifecycle: reorder, duplicate, delete duplicate, undo, redo
    const deleteButtons = page.getByRole('button', { name: 'Delete layer' });
    await expect(deleteButtons).toHaveCount(2);

    // Duplicate Layer 2 -> 3 layers, then delete copy -> 2 layers and Layer 2 still renders
    await page.getByRole('button', { name: 'Duplicate layer' }).nth(1).click();
    await expect(deleteButtons).toHaveCount(3);
    await deleteButtons.nth(2).click();
    await expect(deleteButtons).toHaveCount(2);
    await page.waitForTimeout(200);

    const rightAfterDelete = await sampleCanvasPixel(page, 0.8, 0.5);
    expect(rightAfterDelete[2]).toBeGreaterThan(180);

    // Undo / Redo
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(deleteButtons).toHaveCount(3);
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(deleteButtons).toHaveCount(2);

    // 5. Wait for autosave, reload, and restore session
    await page.waitForTimeout(1500);
    await page.reload();
    const restoreBtn = page.getByRole('button', { name: 'Restore Session' });
    await expect(restoreBtn).toBeVisible();
    await restoreBtn.click();
    await page.waitForTimeout(500);

    await expect(page.getByRole('button', { name: 'Delete layer' })).toHaveCount(2);
    const restoredLeft = await sampleCanvasPixel(page, 0.05, 0.05);
    const restoredRight = await sampleCanvasPixel(page, 0.8, 0.5);
    expect(restoredLeft[0]).toBeGreaterThan(200);
    expect(restoredRight[2]).toBeGreaterThan(180);

    // Filter out expected transient blob 404s if any, ensure no uncaught runtime/WebGPU errors
    const fatalErrors = consoleErrors.filter((e) => !e.includes('ERR_FILE_NOT_FOUND'));
    expect(fatalErrors).toEqual([]);
  });

  test('WebGL2 fallback initializes and renders when WebGPU is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', {
        get: () => undefined,
        configurable: true,
      });
    });

    await page.goto('/studio/?test=1');
    await page.waitForSelector('canvas[aria-label="Media viewport canvas"]');

    const engine = await page.evaluate(() => (window as any).useStudioStore.getState().gpuEngine);
    expect(engine).toBe('webgl2');

    const [fc] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: /Load media/i }).click(),
    ]);
    await fc.setFiles(LAYER1_PNG);
    await page.waitForTimeout(300);

    const pixel = await sampleCanvasPixel(page, 0.05, 0.05);
    expect(pixel[0]).toBeGreaterThan(200);
    expect(pixel[1]).toBeLessThan(80);
  });
});
