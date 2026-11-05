import { Request, Response, NextFunction } from 'express';
import { createAuditLogger, EntityType, AuditAction } from '../lib/audit-logger';

// Extend Request interface to include audit logger
export interface AuditRequest extends Request {
  auditLogger?: ReturnType<typeof createAuditLogger>;
}

/**
 * Audit Middleware
 * Automatically logs all POST, PUT, DELETE operations
 */
export const auditMiddleware = (entityType: EntityType) => {
  return async (req: AuditRequest, res: Response, next: NextFunction) => {
    try {
      // Create audit logger instance
      const auditLogger = createAuditLogger(req);
      
      // Attach to request for use in controllers
      req.auditLogger = auditLogger;
      
      // Store original res.json to intercept responses
      const originalJson = res.json;
      
      res.json = function(body: any) {
        // Log successful operations
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const method = req.method.toUpperCase();
          const entityId = req.params.id || req.params.userId || req.params.bookingId || 'unknown';
          
          // Log based on HTTP method
          switch (method) {
            case 'POST':
              if (body.success && body.data) {
                auditLogger.logCreate(
                  entityType,
                  body.data.id || entityId,
                  body.data,
                  `Created new ${entityType.toLowerCase()} via API`
                );
              }
              break;
              
            case 'PUT':
            case 'PATCH':
              if (body.success && body.data) {
                // Note: For updates, we'd need the old data, which requires controller-level logging
                auditLogger.log({
                  action: AuditAction.UPDATE,
                  entityType,
                  entityId,
                  newData: body.data,
                  description: `Updated ${entityType.toLowerCase()} via API`
                });
              }
              break;
              
            case 'DELETE':
              if (body.success) {
                auditLogger.logDelete(
                  entityType,
                  entityId,
                  null, // Old data not available in middleware
                  `Deleted ${entityType.toLowerCase()} via API`
                );
              }
              break;
          }
        }
        
        // Call original json method
        return originalJson.call(this, body);
      };
      
      next();
    } catch (error) {
      console.error('Audit middleware error:', error);
      next(); // Continue even if audit logging fails
    }
  };
};

/**
 * Simple audit middleware for specific operations
 */
export const simpleAuditMiddleware = (action: AuditAction, entityType: EntityType) => {
  return async (req: AuditRequest, res: Response, next: NextFunction) => {
    try {
      const auditLogger = createAuditLogger(req);
      req.auditLogger = auditLogger;
      
      // Log the operation
      const entityId = req.params.id || req.params.userId || req.params.bookingId || 'unknown';
      
      await auditLogger.log({
        action,
        entityType,
        entityId,
        description: `${action} operation on ${entityType.toLowerCase()}`
      });
      
      next();
    } catch (error) {
      console.error('Simple audit middleware error:', error);
      next();
    }
  };
};

/**
 * Audit middleware for financial operations
 */
export const financialAuditMiddleware = () => {
  return async (req: AuditRequest, res: Response, next: NextFunction) => {
    try {
      const auditLogger = createAuditLogger(req);
      req.auditLogger = auditLogger;
      
      // Log financial operations with additional metadata
      const originalJson = res.json;
      
      res.json = function(body: any) {
        if (res.statusCode >= 200 && res.statusCode < 300 && body.success) {
          const method = req.method.toUpperCase();
          const entityId = req.params.id || req.params.paymentId || 'unknown';
          
          switch (method) {
            case 'POST':
              if (body.data) {
                auditLogger.logPayment(
                  EntityType.PAYMENT,
                  body.data.id || entityId,
                  body.data,
                  `Payment processed: ${body.data.amount || 'Unknown amount'}`
                );
              }
              break;
              
            case 'PUT':
            case 'PATCH':
              auditLogger.log({
                action: AuditAction.UPDATE,
                entityType: EntityType.FINANCIAL_RECORD,
                entityId,
                newData: body.data,
                description: `Updated financial record`,
                metadata: {
                  operation: 'financial_update',
                  amount: body.data?.amount,
                  method: body.data?.method
                }
              });
              break;
          }
        }
        
        return originalJson.call(this, body);
      };
      
      next();
    } catch (error) {
      console.error('Financial audit middleware error:', error);
      next();
    }
  };
};
