import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signedUploadFields } from './signed-upload.ts';

const base = {
  signature: 'firma',
  timestamp: 1700000000,
  apiKey: 'key',
  cloudName: 'demo',
  folder: 'reto-constancia/reto/ana/activity',
  uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload',
  allowedFormats: 'heic,jpg,png,webp',
  maxBytes: 100,
};

test('el comprobante reenvía type tal como llegó firmado', () => {
  const fields = Object.fromEntries(signedUploadFields({ ...base, type: 'authenticated' }));
  assert.equal(fields.type, 'authenticated');
  assert.equal(fields.allowed_formats, base.allowedFormats);
  assert.equal(fields.timestamp, '1700000000');
});

test('una foto privada reenvía type y eager tal como llegaron firmados', () => {
  const eager = 'c_limit,h_480,w_480/q_auto/f_jpg|c_limit,h_2000,w_2000/q_auto/f_jpg';
  const fields = Object.fromEntries(signedUploadFields({ ...base, type: 'authenticated', eager }));
  assert.equal(fields.type, 'authenticated');
  assert.equal(fields.eager, eager);
});

test('una foto no privada no lleva type ni eager', () => {
  assert.deepEqual(
    signedUploadFields(base).map(([name]) => name),
    ['api_key', 'timestamp', 'signature', 'folder', 'allowed_formats'],
  );
});
