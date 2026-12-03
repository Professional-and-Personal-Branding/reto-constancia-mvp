import { expect, Locator, Page, test } from '@playwright/test';

import { closeChallenge, E2E_YEAR, enroll, setupChallenge, STATE, tokens } from '../fixtures/api';
import { pngFile, selectChallenge } from '../fixtures/ui';

/**
 * Comprobantes privados (cambio private-payment-proofs): se abren con un enlace temporal en una
 * pestaña nueva sin `opener`. Reutiliza las sesiones del setup (límite de 5 logins por minuto).
 * Casos cubiertos: TC-FIN-11.
 */
const MONTH = 4;
let challengeId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // Reto limpio: en la cola "Por revisar" solo debe estar la participante de esta prueba
  const { deleteTestChallenges } = await import('../../scripts/lib/test-db.mjs');
  await deleteTestChallenges([{ month: MONTH, year: E2E_YEAR }]);
  const challenge = await setupChallenge({
    month: MONTH,
    name: 'E2E Playwright · comprobantes',
    feePerParticipant: 50,
  });
  challengeId = challenge.id;
  await enroll(challengeId, tokens().participantId);
});

test.afterAll(async () => {
  await closeChallenge(MONTH);
});

/** Pulsa el control y comprueba la pestaña nueva: enlace temporal, archivo y sin `opener`. */
async function expectProofOpens(page: Page, control: Locator) {
  const popupPromise = page.waitForEvent('popup');
  const filePromise = page
    .context()
    .waitForEvent('response', (r) => new URL(r.url()).pathname.endsWith('/upload/local/file'));
  await control.click();
  const popup = await popupPromise;
  const file = await filePromise;

  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('image/png');
  expect(file.headers()['cache-control']).toBe('no-store');
  await popup.waitForURL(/\/api\/upload\/local\/file\?id=.*payment-proof.*&exp=\d+&sig=[0-9a-f]{64}$/);
  expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  await popup.close();
}

test.describe('participante', () => {
  test.use({ storageState: STATE.participant });

  test('sube su comprobante y lo abre en una pestaña nueva sin opener', async ({ page }) => {
    await selectChallenge(page, challengeId, '/dashboard');
    const section = page.locator('section').filter({ hasText: 'Comprobante de pago' });
    await section.locator('input[type="file"]').setInputFiles(pngFile('comprobante.png'));
    await expect(section.getByRole('button', { name: 'Reemplazar comprobante' })).toBeVisible();

    await expectProofOpens(page, section.getByRole('button', { name: 'Ver comprobante cargado' }));
    // La pantalla no lleva ningún enlace al archivo
    await expect(section.locator('a[href*="payment-proof"]')).toHaveCount(0);
  });

  test('si no se puede emitir el enlace cierra la pestaña y avisa', async ({ page }) => {
    await selectChallenge(page, challengeId, '/dashboard');
    await page.route('**/participants/me/payment-proof', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: '{"message":"fallo"}',
          })
        : route.fallback(),
    );
    const section = page.locator('section').filter({ hasText: 'Comprobante de pago' });
    const popupPromise = page.waitForEvent('popup');
    await section.getByRole('button', { name: 'Ver comprobante cargado' }).click();
    const popup = await popupPromise;

    await expect(section.getByRole('alert')).toHaveText('No se pudo abrir el comprobante. Intenta de nuevo.');
    await expect.poll(() => popup.isClosed()).toBe(true);
  });
});

test.describe('admin', () => {
  test.use({ storageState: STATE.admin });

  test('abre el comprobante desde Por revisar', async ({ page }) => {
    await selectChallenge(page, challengeId, '/dashboard/admin/participants');
    const filters = page.getByRole('group', { name: 'Filtrar inscritos' });
    await filters.getByRole('button', { name: 'Por revisar (1)' }).click();
    const row = page.locator('.card').filter({ hasText: 'ana@reto.local' });
    await expectProofOpens(page, row.getByRole('button', { name: 'Ver comprobante de pago' }));
  });
});
