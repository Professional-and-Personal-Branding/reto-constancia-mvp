import { expect, test } from '@playwright/test';

import { api, closeChallenge, e2eDate, enroll, setupChallenge, STATE, tokens } from '../fixtures/api';
import { pngFile, selectChallenge } from '../fixtures/ui';

/**
 * Privacidad de cada foto de actividad, elegida al subirla (cambio private-activity-photos).
 * Casos cubiertos: TC-ACT-34. Reutiliza las sesiones guardadas (límite de 5 logins por minuto).
 */
const MONTH = 11;
const DATE = e2eDate(MONTH, 12);
const HEALTH = 'Esta captura puede mostrar datos de salud';
const PERMANENT = 'sin iniciar sesión y sin vencimiento';

let challengeId = '';
let activityId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const challenge = await setupChallenge({ month: MONTH, name: 'E2E Playwright · fotos privadas' });
  challengeId = challenge.id;
  await enroll(challengeId, tokens().participantId);
});

test.afterAll(async () => {
  await closeChallenge(MONTH);
});

test.describe('Participante', () => {
  test.use({ storageState: STATE.participant });

  test('cada foto viene privada y la captura marcada No privada advierte de los datos de salud', async ({ page }) => {
    await selectChallenge(page, challengeId, '/dashboard/upload');
    await page.getByLabel('Fecha').fill(DATE);
    const files = page.locator('input[type="file"]');
    await files.nth(0).setInputFiles(pngFile('entreno.png'));
    await files.nth(1).setInputFiles(pngFile('frecuencia.png'));

    const choices = page.getByRole('group', { name: 'Privacidad de la foto' });
    await expect(choices).toHaveCount(2);
    for (const choice of [choices.nth(0), choices.nth(1)]) {
      await expect(choice.getByRole('radio', { name: 'Privada (recomendado)' })).toBeChecked();
    }
    const warnings = page.getByRole('status').filter({ hasText: PERMANENT });
    await expect(warnings).toHaveCount(0);

    await choices.nth(1).getByRole('radio', { name: 'No privada' }).check();
    await expect(warnings).toHaveCount(1);
    await expect(warnings).toContainText(HEALTH);

    await page.getByRole('button', { name: /Registrar actividad/ }).click();
    await page.waitForURL('**/dashboard', { timeout: 30_000 });

    const mine = await api<{ id: string; photos: { type: string; isPrivate: boolean; url: string }[] }[]>(
      'GET',
      `/activities/me?challengeId=${challengeId}`,
      { token: tokens().participant },
    );
    activityId = mine.body[0].id;
    const privacy = Object.fromEntries(mine.body[0].photos.map((p) => [p.type, p.isPrivate]));
    expect(privacy).toEqual({ ACTIVITY: true, HEART_RATE: false });
  });
});

test.describe('Administrador', () => {
  test.use({ storageState: STATE.admin });

  test('ve las dos miniaturas y la insignia No privada, y abre cada foto sin opener', async ({ page }) => {
    await page.goto(`/dashboard/admin/validations?reto=${challengeId}`);
    const card = page.locator('.card').filter({ hasText: 'E2E Playwright · fotos privadas' });
    const thumbs = card.locator('img');
    await expect(thumbs).toHaveCount(2);
    for (const thumb of [thumbs.nth(0), thumbs.nth(1)]) {
      await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(card.getByText('No privada', { exact: true })).toHaveCount(1);
    // La pantalla no trae enlaces directos a las fotos
    await expect(card.getByRole('link')).toHaveCount(0);

    const publicTab = page.waitForEvent('popup');
    await card.getByRole('button', { name: 'Ver foto: FC (no privada)' }).click();
    const shown = await publicTab;
    await shown.waitForURL(/\/uploads\//);
    expect(shown.url()).not.toContain('_private');
    expect(await shown.evaluate(() => window.opener)).toBeNull();
    await shown.close();

    const privateTab = page.waitForEvent('popup');
    await card.getByRole('button', { name: 'Ver foto: Actividad (privada)' }).click();
    const hidden = await privateTab;
    await hidden.waitForURL(/\/api\/upload\/photo\?.*variant=view/);
    await hidden.close();
  });
});

test.describe('Reenvío', () => {
  test.use({ storageState: STATE.participant });

  test('muestra la privacidad de cada foto guardada sin permitir cambiarla', async ({ page }) => {
    const rejected = await api('POST', `/activities/${activityId}/reject`, {
      token: tokens().admin,
      body: { reason: 'Revisar la foto' },
    });
    expect([200, 201]).toContain(rejected.status);

    await selectChallenge(page, challengeId, `/dashboard/upload?reenviar=${activityId}`);
    await expect(page.getByText('Privada. Para cambiarla, quítala y vuelve a subirla.', { exact: true })).toBeVisible();
    await expect(
      page.getByText('No privada. Para cambiarla, quítala y vuelve a subirla.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.getByAltText('Foto del entrenamiento guardada')).toBeVisible();

    // Quitar una foto es la única forma de elegir otra vez, y vuelve a empezar como privada
    await page.getByRole('button', { name: 'Quitar' }).first().click();
    await expect(page.getByRole('radio', { name: 'Privada (recomendado)' })).toBeChecked();
  });
});
