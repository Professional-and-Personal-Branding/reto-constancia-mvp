import {
  ALLOWED_FORMATS,
  canonicalProofUrl,
  classifyProofUrl,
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

  it('una foto de actividad no cambia de regla: la URL autenticada no vale', () => {
    expect(isOwnedAsset({ url: signedUrl(id(), 'jpg'), publicId: id() }, cloud)).toBe(false);
    expect(isOwnedAsset({ url: cloudUrl(id()), publicId: id() }, cloud)).toBe(true);
  });
});

describe('comprobantes: URL guardada y clasificación', () => {
  const storage = { cloudName: 'demo', local: false, publicBaseUrl: 'http://localhost:3000' };
  const localStorage = { local: true, publicBaseUrl: 'http://localhost:3000' };

  it('la URL guardada pierde la firma de entrega', () => {
    const proof = id('payment-proof');
    expect(canonicalProofUrl(signedUrl(proof, 'pdf'))).toBe(canonical(proof));
    expect(canonicalProofUrl(signedUrl(proof, 'pdf', ''))).toBe(canonical(proof, ''));
  });

  it('las demás URL se guardan tal cual', () => {
    for (const url of [
      `http://localhost:3000/uploads/${id('payment-proof')}.pdf`,
      cloudUrl(id()),
      'https://placehold.co/600x400.png?text=pago',
      'no es una URL',
    ]) {
      expect(canonicalProofUrl(url)).toBe(url);
    }
  });

  it('clasifica autenticado, público anterior, local y externo, con su formato', () => {
    expect(classifyProofUrl(canonical(id('payment-proof')), storage)).toEqual({ kind: 'authenticated', format: 'pdf' });
    expect(classifyProofUrl(cloudUrl(id('payment-proof'), 'JPG'), storage)).toEqual({ kind: 'public-legacy', format: 'jpg' });
    expect(classifyProofUrl(`http://localhost:3000/uploads/${id('payment-proof')}.png`, localStorage)).toEqual({ kind: 'local', format: 'png' });
  });

  it('una URL del seed es externa, y sin Cloudinary nada se firma como autenticado', () => {
    expect(classifyProofUrl('https://placehold.co/600x400.png?text=pago', storage).kind).toBe('external');
    expect(classifyProofUrl('https://x/proof.png', localStorage).kind).toBe('external');
    expect(classifyProofUrl(canonical(id('payment-proof')), localStorage).kind).toBe('external');
    expect(classifyProofUrl('https://res.cloudinary.com/otra/image/upload/p.pdf', storage).kind).toBe('external');
    expect(classifyProofUrl('basura', storage)).toEqual({ kind: 'external', format: '' });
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
