import express from 'express';
import type { Server } from 'socket.io';
import {
  extractRequestToken,
  getClientIp,
  isAuthRequired,
  isSecureRequest,
  requireRoles,
  requireSessionMiddleware
} from './httpHelpers.js';
import { createProtectedSecurityRouter, createPublicSecurityRouter } from './security.js';
import { createReportsRouter } from './reports.js';
import { createPosRouter } from './pos.js';
import { createInventoryRouter } from './inventory.js';
import { createFiscalAdminRouter } from './fiscalAdmin.js';
import { createBillingRouter } from './billing.js';

export { extractRequestToken, getClientIp, isAuthRequired, isSecureRequest, requireRoles };

/**
 * Enrutador maestro /api que ensambla los módulos por dominio conservando contratos HTTP exactos.
 */
export function createApiRouter(io: Server) {
  const router = express.Router();

  // 1. Rutas públicas de autenticación con PIN (bóveda debe estar desbloqueada)
  router.use(createPublicSecurityRouter(io));

  // 2. Middleware de protección global sobre /api/* cuando require_auth está activo
  router.use(requireSessionMiddleware);

  // 3. Sub-enrutadores protegidos por dominio
  router.use(createProtectedSecurityRouter(io));
  router.use(createReportsRouter(io));
  router.use(createPosRouter(io));
  router.use(createInventoryRouter(io));
  router.use(createFiscalAdminRouter(io));
  router.use(createBillingRouter(io));

  return router;
}
