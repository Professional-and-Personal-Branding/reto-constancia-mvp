import {
  ALLOWED_FORMATS,
  canonicalDeliveryUrl,
  classifyAssetUrl,
  folderFor,
  isOwnedAsset,
  isPrivateUploadPath,
  normalizeBase,
  OwnershipContext,
  parseFolder,
} from './upload-policy';

const CH = '11111111-1111-4111-8111-111111111111';
const OTHER_CH = '22222222-2222-4222-8222-222222222222';
const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BETO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BASE = 'reto-constancia';

const cloud: OwnershipContext = {
  base: BASE,
  challengeId: CH,
  userId: ANA,
  purpose: 'activity',
  cloudName: 'demo',
  publicBaseUrl: 'http://localhost:3000',
};
const local: OwnershipContext = { ...cloud, cloudName: undefined };
const id = (purpose = 'activity', user = ANA, challenge = CH) => `${BASE}/${challenge}/${user}/${purpose}/abc123`;
const cloudUrl = (publicId: string, ext = 'jpg', version = 'v17/') =>
  `https://res.cloudinary.com/demo/image/upload/${version}${publicId}.${ext}`;
const signedUrl = (publicId: string, ext = 'pdf', version = 'v17/') =>
  `https://res.cloudinary.com/demo/image/authenticated/s--AbC_1-x--/${version}${publicId}.${ext}`;
const canonical = (publicId: string, version = 'v17/') =>
  `https://res.cloudinary.com/demo/image/authenticated/${version}${publicId}.pdf`;
const proofCtx: OwnershipContext = { ...cloud, purpose: 'payment-proof' };

describe('formatos y carpetas', () => {
  it('formatos exactos por propósito, en orden alfabético', () => {
    expect(ALLOWED_FORMATS).toEqual({ activity: 'heic,jpg,png,webp', 'payment-proof': 'heic,jpg,pdf,png,webp' });
  });

  it('la carpeta incluye el reto, el usuario y el propósito', () => {
    expect(folderFor(BASE, CH, ANA, 'payment-proof')).toBe(`${BASE}/${CH}/${ANA}/payment-proof`);
  });

  it('parseFolder reconoce solo carpetas derivadas', () => {
    expect(parseFolder(BASE, `${BASE}/${CH}/${ANA}/activity`)).toEqual({ challengeId: CH, userId: ANA, purpose: 'activity' });
    for (const bad of [`${BASE}`, `${BASE}/2026-05`, `${BASE}/${CH}/${ANA}/otro`, `otra/${CH}/${ANA}/activity`, `${BASE}/${CH}/${ANA}/activity/x`]) {
      expect(parseFolder(BASE, bad)).toBeNull();
    }
  });

  it('normalizeBase quita barras y rechaza caracteres que romperían las carpetas', () => {
    expect(normalizeBase('/reto-constancia/')).toBe('reto-constancia');
    expect(normalizeBase('apps/reto_v2')).toBe('apps/reto_v2');
    expect(() => normalizeBase('reto constancia')).toThrow(/CLOUDINARY_FOLDER/);
    expect(() => normalizeBase('reto.prod')).toThrow(/CLOUDINARY_FOLDER/);
  });
});

describe('isOwnedAsset en modo Cloudinary', () => {
  it('acepta el archivo propio con y sin versión', () => {
    expect(isOwnedAsset({ url: cloudUrl(id()), publicId: id() }, cloud)).toBe(true);
    expect(isOwnedAsset({ url: cloudUrl(id(), 'png', ''), publicId: id() }, cloud)).toBe(true);
  });

  it.each([
    ['otro host', `https://evil.com/demo/image/upload/${id()}.jpg`],
    ['un host que solo empieza igual', `https://res.cloudinary.com.evil.com/demo/image/upload/${id()}.jpg`],
    ['otra cuenta', `https://res.cloudinary.com/otra/image/upload/${id()}.jpg`],
    ['http', cloudUrl(id()).replace('https:', 'http:')],
    ['la URL de otro archivo', cloudUrl(`${BASE}/${CH}/${ANA}/activity/otro`)],
    ['un PDF en una actividad', cloudUrl(id(), 'pdf')],
    ['la extensión jpeg', cloudUrl(id(), 'jpeg')],
    ['una query', `${cloudUrl(id())}?x=1`],
  ])('rechaza %s', (_name, url) => {
    expect(isOwnedAsset({ url, publicId: id() }, cloud)).toBe(false);
  });

  it.each([
    ['otro reto', id('activity', ANA, OTHER_CH)],
    ['otro usuario', id('activity', BETO)],
    ['otro propósito', id('payment-proof')],
    ['un id con ..', `${BASE}/${CH}/${ANA}/activity/../x`],
    ['la carpeta sin archivo', `${BASE}/${CH}/${ANA}/activity/`],
  ])('rechaza el id de %s', (_name, publicId) => {
    expect(isOwnedAsset({ url: cloudUrl(publicId), publicId }, cloud)).toBe(false);
  });

  it('un comprobante acepta PDF', () => {
    const proof = id('payment-proof');
    expect(isOwnedAsset({ url: signedUrl(proof, 'pdf'), publicId: proof }, proofCtx)).toBe(true);
    expect(isOwnedAsset({ url: signedUrl(proof, 'jpg', ''), publicId: proof }, proofCtx)).toBe(true);
  });

  it.each([
    ['la URL pública', cloudUrl(id('payment-proof'), 'pdf')],
    ['la URL autenticada sin firma de entrega', canonical(id('payment-proof'))],
    ['una firma de entrega vacía', signedUrl(id('payment-proof'), 'pdf').replace('s--AbC_1-x--', 's----')],
    ['otra cuenta', signedUrl(id('payment-proof'), 'pdf').replace('/demo/', '/otra/')],
    ['la URL de otro archivo', signedUrl(`${BASE}/${CH}/${ANA}/payment-proof/otro`, 'pdf')],
    ['una query', `${signedUrl(id('payment-proof'), 'pdf')}?x=1`],
  ])('un comprobante rechaza %s', (_name, url) => {
    expect(isOwnedAsset({ url, publicId: id('payment-proof') }, proofCtx)).toBe(false);
  });

  it('una foto de actividad admite la entrega pública y la autenticada de la carpeta propia', () => {
    for (const url of [cloudUrl(id()), signedUrl(id(), 'jpg'), signedUrl(id(), 'heic', '')]) {
      expect(isOwnedAsset({ url, publicId: id() }, cloud)).toBe(true);
    }
  });

  it.each([
    ['otro tipo de entrega', cloudUrl(id()).replace('/upload/', '/private/')],
    ['la autenticada sin firma de entrega', canonical(id()).replace('.pdf', '.jpg')],
    ['una firma de entrega en la ruta pública', cloudUrl(id()).replace('/upload/', '/upload/s--AbC_1-x--/')],
    ['una firma de entrega vacía', signedUrl(id(), 'jpg').replace('s--AbC_1-x--', 's----')],
    ['una transformación en la ruta', cloudUrl(id()).replace('/upload/', '/upload/w_10/')],
    ['la autenticada de otra carpeta', signedUrl(id('activity', BETO), 'jpg')],
    ['la autenticada con otra cuenta', signedUrl(id(), 'jpg').replace('/demo/', '/otra/')],
    ['un PDF autenticado', signedUrl(id(), 'pdf')],
    ['una query en la autenticada', `${signedUrl(id(), 'jpg')}?x=1`],
  ])('una foto de actividad rechaza %s', (_name, url) => {
    expect(isOwnedAsset({ url, publicId: id() }, cloud)).toBe(false);
  });
});

describe('URL guardada y clasificación', () => {
  const storage = { cloudName: 'demo', local: false, publicBaseUrl: 'http://localhost:3000' };
  const localStorage = { local: true, publicBaseUrl: 'http://localhost:3000' };

  it('la URL guardada pierde la firma de entrega', () => {
    const proof = id('payment-proof');
    expect(canonicalDeliveryUrl(signedUrl(proof, 'pdf'))).toBe(canonical(proof));
    expect(canonicalDeliveryUrl(signedUrl(proof, 'pdf', ''))).toBe(canonical(proof, ''));
    expect(canonicalDeliveryUrl(signedUrl(id(), 'jpg'))).toBe(
      `https://res.cloudinary.com/demo/image/authenticated/v17/${id()}.jpg`,
    );
  });

  it('las demás URL se guardan tal cual', () => {
    for (const url of [
      `http://localhost:3000/uploads/${id('payment-proof')}.pdf`,
      cloudUrl(id()),
      'https://placehold.co/600x400.png?text=pago',
      'no es una URL',
    ]) {
      expect(canonicalDeliveryUrl(url)).toBe(url);
    }
  });

  it('clasifica privado y público, en Cloudinary y en local, con su formato', () => {
    expect(classifyAssetUrl(canonical(id('payment-proof')), storage)).toEqual({
      visibility: 'private',
      store: 'cloudinary',
      format: 'pdf',
    });
    expect(classifyAssetUrl(cloudUrl(id(), 'JPG'), storage)).toEqual({
      visibility: 'public',
      store: 'cloudinary',
      format: 'jpg',
    });
    expect(classifyAssetUrl(`http://localhost:3000/uploads/${id()}.png`, localStorage)).toEqual({
      visibility: 'public',
      store: 'local',
      format: 'png',
    });
    expect(classifyAssetUrl(`http://localhost:3000/uploads/_private/${id()}.png`, localStorage)).toEqual({
      visibility: 'private',
      store: 'local',
      format: 'png',
    });
  });

  it('una URL del seed es externa, y sin Cloudinary nada se firma como autenticado', () => {
    for (const [url, where] of [
      ['https://placehold.co/600x400.png?text=pago', storage],
      ['https://x/proof.png', localStorage],
      [canonical(id('payment-proof')), localStorage],
      ['https://res.cloudinary.com/otra/image/upload/p.pdf', storage],
    ] as const) {
      expect(classifyAssetUrl(url, where).visibility).toBe('external');
    }
    expect(classifyAssetUrl('basura', storage)).toEqual({ visibility: 'external', store: null, format: '' });
  });

  it('nada privado se sirve de forma estática, ni escrito de otra forma', () => {
    for (const path of [
      `/_private/${BASE}/${CH}/${ANA}/activity/a.png`,
      `//_private/${BASE}/a.png`,
      `/./_private/${BASE}/a.png`,
      `/_PRIVATE/${BASE}/a.png`,
      `/%5Fprivate/${BASE}/a.png`,
      `/_private./${BASE}/a.png`,
      `/_private%5C${BASE}/a.png`,
    ]) {
      expect(isPrivateUploadPath(path)).toBe(true);
    }
  });

  it('una carpeta base que empiece por _private se rechaza', () => {
    for (const base of ['_private', '_private/reto', '_Private-reto']) {
      expect(() => normalizeBase(base)).toThrow(/CLOUDINARY_FOLDER/);
    }
  });

  it('las rutas de comprobantes no se sirven de forma estática, ni escritas de otra forma', () => {
    const base = `/${BASE}/${CH}/${ANA}`;
    for (const path of [
      `${base}/payment-proof/a.pdf`,
      `${base}/PAYMENT-PROOF/a.pdf`,
      `${base}/payment%2Dproof/a.pdf`,
      `${base}/payment-proof%5Ca.pdf`,
      `${base}/payment-proof./a.pdf`,
      '/%E0%A4%A',
    ]) {
      expect(isPrivateUploadPath(path)).toBe(true);
    }
    expect(isPrivateUploadPath(`${base}/activity/a.png`)).toBe(false);
  });
});

describe('isOwnedAsset en modo local', () => {
  it('acepta la ruta pública y la privada del simulador, y ninguna otra carpeta', () => {
    const at = (path: string) => `http://localhost:3000/uploads/${path}.png`;
    for (const url of [at(id()), at(`_private/${id()}`)]) {
      expect(isOwnedAsset({ url, publicId: id() }, local)).toBe(true);
    }
    for (const url of [at(`otra/${id()}`), at(`_private/_private/${id()}`)]) {
      expect(isOwnedAsset({ url, publicId: id() }, local)).toBe(false);
    }
  });

  it('acepta la URL local del archivo propio', () => {
    expect(isOwnedAsset({ url: `http://localhost:3000/uploads/${id()}.png`, publicId: id() }, local)).toBe(true);
  });

  it('respeta un PUBLIC_URL con path', () => {
    const ctx = { ...local, publicBaseUrl: 'https://api.example.org/reto/' };
    expect(isOwnedAsset({ url: `https://api.example.org/reto/uploads/${id()}.png`, publicId: id() }, ctx)).toBe(true);
    expect(isOwnedAsset({ url: `https://api.example.org/uploads/${id()}.png`, publicId: id() }, ctx)).toBe(false);
  });

  it('rechaza otro origen', () => {
    expect(isOwnedAsset({ url: `http://localhost:4000/uploads/${id()}.png`, publicId: id() }, local)).toBe(false);
    expect(isOwnedAsset({ url: `https://example.com/uploads/${id()}.png`, publicId: id() }, local)).toBe(false);
  });

  it('la carpeta derivada no cambia con el saneado del simulador', () => {
    const folder = folderFor(BASE, CH, ANA, 'activity');
    expect(folder.replace(/[^a-zA-Z0-9/_-]/g, '_')).toBe(folder);
  });
});
