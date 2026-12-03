import { HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { ChallengesController } from './challenges.controller';

describe('ChallengesController: rutas de acceso al comprobante', () => {
  const proto = ChallengesController.prototype;
  const route = (handler: object) => ({
    path: Reflect.getMetadata(PATH_METADATA, handler),
    method: Reflect.getMetadata(METHOD_METADATA, handler),
    headers: Reflect.getMetadata(HEADERS_METADATA, handler),
    roles: Reflect.getMetadata(ROLES_KEY, handler),
  });
  const noStore = [{ name: 'Cache-Control', value: 'no-store' }];

  it('la propia es para cualquier sesión, la ajena solo para el admin y ninguna se cachea', () => {
    expect(route(proto.myPaymentProof)).toEqual({
      path: ':id/participants/me/payment-proof',
      method: RequestMethod.GET,
      headers: noStore,
      roles: undefined,
    });
    expect(route(proto.participantPaymentProof)).toEqual({
      path: ':id/participants/:userId/payment-proof',
      method: RequestMethod.GET,
      headers: noStore,
      roles: [UserRole.ADMIN],
    });
  });

  it('me se declara antes que :userId para que no se tome como un usuario', () => {
    const handlers = Object.getOwnPropertyNames(proto);
    expect(handlers.indexOf('myPaymentProof')).toBeLessThan(handlers.indexOf('participantPaymentProof'));
  });
});
