import assert from 'node:assert/strict';
import { test } from 'node:test';

import { publicPhotoWarning, storedPrivacyLabel } from './photo-privacy.ts';

test('foto no privada: la captura de FC avisa primero de los datos de salud', () => {
  assert.match(publicPhotoWarning('ACTIVITY'), /^Cualquier persona que tenga el enlace/);
  assert.match(publicPhotoWarning('HEART_RATE'), /^Esta captura puede mostrar datos de salud/);
  assert.ok(publicPhotoWarning('HEART_RATE').endsWith(publicPhotoWarning('ACTIVITY')));
});

test('foto guardada: la privacidad se muestra como Privada o No privada', () => {
  assert.equal(storedPrivacyLabel(true), 'Privada');
  assert.equal(storedPrivacyLabel(false), 'No privada');
});
