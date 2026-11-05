import { Router } from 'express';
import {
  getAllAuditLogs,
  getAuditLogById,
  getAuditLogsByEntity,
  getAuditLogsByUser,
  getAuditLogStats,
  deleteAuditLog,
} from '@/controller/global/audit/AuditLogController';

const auditRoutes = Router();


// Audit log management routes
auditRoutes.get('/', getAllAuditLogs);
auditRoutes.get('/stats', getAuditLogStats);
auditRoutes.get('/entity/:entityType/:entityId', getAuditLogsByEntity);
auditRoutes.get('/user/:userId', getAuditLogsByUser);
auditRoutes.get('/:id', getAuditLogById);
auditRoutes.delete('/:id', deleteAuditLog);

export default auditRoutes;
