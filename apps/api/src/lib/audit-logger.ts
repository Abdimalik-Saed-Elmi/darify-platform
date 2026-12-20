import { Request } from 'express';
import prisma from './prisma';
import { redactSecrets } from './audit-redaction';

// Define custom interface for authenticated requests
interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  companyId?: string;
  buildingId?: string;
}

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export enum AuditAction {
  CREATE = 'CREATE',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
  LOGIN = 'LOGIN',
  LOGIN_FAILED = 'LOGIN_FAILED',
  LOGOUT = 'LOGOUT',
  VIEW = 'VIEW',
  EXPORT = 'EXPORT',
  IMPORT = 'IMPORT',
  APPROVE = 'APPROVE',
  REJECT = 'REJECT',
  CANCEL = 'CANCEL',
  CONFIRM = 'CONFIRM',
  PAYMENT = 'PAYMENT',
  REFUND = 'REFUND'
}

export enum EntityType {
  USER = 'USER',
  CUSTOMER = 'CUSTOMER',
  BOOKING = 'BOOKING',
  FLIGHT = 'FLIGHT',
  PAYMENT = 'PAYMENT',
  TICKET = 'TICKET',
  PASSENGER = 'PASSENGER',
  SEAT = 'SEAT',
  COMPANY = 'COMPANY',
  BRANCH = 'BRANCH',
  BUILDING = 'BUILDING',
  FINANCIAL_RECORD = 'FINANCIAL_RECORD',
  INVOICE = 'INVOICE',
  REPORT = 'REPORT',
  ASSOCIATION = 'ASSOCIATION',
  ASSOC_BUILDING_ATTACHMENT = 'ASSOC_BUILDING_ATTACHMENT'
}

interface AuditLogData {
  action: AuditAction;
  entityType: EntityType;
  entityId: string;
  oldData?: any;
  newData?: any;
  description?: string;
  metadata?: Record<string, any>;
}

/**
 * Professional Audit Logger
 * Provides comprehensive audit logging for all manager operations
 */
export class AuditLogger {
  private req: AuthenticatedRequest;
  private userId: string;
  private userEmail: string;
  private userName: string;
  private userRole: string;
  private companyId?: string;
  private buildingId?: string;
  private ipAddress?: string;

  constructor(req: AuthenticatedRequest) {
    this.req = req;
    this.userId = req.user?.id || 'system';
    this.userEmail = req.user?.email || 'system@skyport.com';
    this.userName = req.user?.name || 'System';
    this.userRole = req.user?.role || 'SYSTEM';
    this.companyId = req.user?.companyId;
    this.buildingId = req.user?.buildingId;
    this.ipAddress = this.getClientIP();
  }

  /**
   * Get client IP address from request
   */
  private getClientIP(): string {
    return (
      this.req.headers['x-forwarded-for'] as string ||
      this.req.headers['x-real-ip'] as string ||
      this.req.connection.remoteAddress ||
      this.req.socket.remoteAddress ||
      'unknown'
    );
  }

  /**
   * Get client IP address from request (static helper)
   */
  static getClientIP(req: Request): string {
    return (
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      (req.headers['x-real-ip'] as string) ||
      (req.connection?.remoteAddress) ||
      (req.socket?.remoteAddress) ||
      'unknown'
    );
  }

  /**
   * Create audit log entry
   */
  async log(data: AuditLogData): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          action: data.action,
          entityType: data.entityType,
          entityId: data.entityId,
          oldData: redactSecrets(data.oldData),
          newData: redactSecrets(data.newData),
          ipAddress: this.ipAddress,
          userId: this.userId,
          description: data.description,
          metadata: data.metadata ? {
            ...redactSecrets(data.metadata),
            userEmail: this.userEmail,
            userName: this.userName,
            userRole: this.userRole,
            companyId: this.companyId,
            buildingId: this.buildingId,
            userAgent: this.req.headers['user-agent'],
            timestamp: new Date().toISOString()
          } : null
        }
      });

      // Log to console for development
      if (process.env.NODE_ENV === 'development') {
        console.log(`🔍 [AUDIT] ${data.action} ${data.entityType}:${data.entityId} by ${this.userName} (${this.userEmail})`);
      }
    } catch (error) {
      console.error('❌ Failed to create audit log:', error);
      // Don't throw error to avoid breaking the main operation
    }
  }

  /**
   * Log CREATE operations
   */
  async logCreate(entityType: EntityType, entityId: string, newData: any, description?: string): Promise<void> {
    await this.log({
      action: AuditAction.CREATE,
      entityType,
      entityId,
      newData,
      description: description || `Created new ${entityType.toLowerCase()}`,
      metadata: {
        operation: 'create',
        success: true
      }
    });
  }

  /**
   * Log UPDATE operations
   */
  async logUpdate(entityType: EntityType, entityId: string, oldData: any, newData: any, description?: string): Promise<void> {
    // Calculate changes
    const changes = this.calculateChanges(oldData, newData);
    
    await this.log({
      action: AuditAction.UPDATE,
      entityType,
      entityId,
      oldData,
      newData,
      description: description || `Updated ${entityType.toLowerCase()}`,
      metadata: {
        operation: 'update',
        changes,
        fieldsChanged: Object.keys(changes),
        success: true
      }
    });
  }

  /**
   * Log DELETE operations
   */
  async logDelete(entityType: EntityType, entityId: string, oldData: any, description?: string): Promise<void> {
    await this.log({
      action: AuditAction.DELETE,
      entityType,
      entityId,
      oldData,
      description: description || `Deleted ${entityType.toLowerCase()}`,
      metadata: {
        operation: 'delete',
        success: true
      }
    });
  }

  /**
   * Log VIEW operations (for sensitive data access)
   */
  async logView(entityType: EntityType, entityId: string, description?: string): Promise<void> {
    await this.log({
      action: AuditAction.VIEW,
      entityType,
      entityId,
      description: description || `Viewed ${entityType.toLowerCase()}`,
      metadata: {
        operation: 'view',
        success: true
      }
    });
  }

  /**
   * Log PAYMENT operations
   */
  async logPayment(entityType: EntityType, entityId: string, paymentData: any, description?: string): Promise<void> {
    await this.log({
      action: AuditAction.PAYMENT,
      entityType,
      entityId,
      newData: paymentData,
      description: description || `Payment processed for ${entityType.toLowerCase()}`,
      metadata: {
        operation: 'payment',
        amount: paymentData.amount,
        method: paymentData.method,
        success: true
      }
    });
  }

  /**
   * Log EXPORT operations
   */
  async logExport(entityType: EntityType, exportData: any, description?: string): Promise<void> {
    await this.log({
      action: AuditAction.EXPORT,
      entityType,
      entityId: 'bulk-export',
      newData: { recordCount: exportData.length },
      description: description || `Exported ${entityType.toLowerCase()} data`,
      metadata: {
        operation: 'export',
        recordCount: exportData.length,
        success: true
      }
    });
  }

  /**
   * Calculate changes between old and new data
   */
  private calculateChanges(oldData: any, newData: any): Record<string, { old: any; new: any }> {
    const changes: Record<string, { old: any; new: any }> = {};
    
    if (!oldData || !newData) return changes;

    const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
    
    for (const key of allKeys) {
      if (oldData[key] !== newData[key]) {
        changes[key] = {
          old: oldData[key],
          new: newData[key]
        };
      }
    }

    return changes;
  }

  /**
   * Log failed operations
   */
  async logFailure(action: AuditAction, entityType: EntityType, entityId: string, error: string, data?: any): Promise<void> {
    await this.log({
      action,
      entityType,
      entityId,
      newData: data,
      description: `Failed to ${action.toLowerCase()} ${entityType.toLowerCase()}`,
      metadata: {
        operation: action.toLowerCase(),
        error,
        success: false
      }
    });
  }
}

/**
 * Factory function to create audit logger instance
 */
export function createAuditLogger(req: AuthenticatedRequest): AuditLogger {
  return new AuditLogger(req);
}

/**
 * Utility function for quick audit logging
 */
export async function quickAuditLog(
  req: AuthenticatedRequest,
  action: AuditAction,
  entityType: EntityType,
  entityId: string,
  data?: any,
  description?: string
): Promise<void> {
  const logger = createAuditLogger(req);
  await logger.log({
    action,
    entityType,
    entityId,
    newData: data,
    description
  });
}

/**
 * Middleware to automatically log requests
 */
export function auditMiddleware(entityType: EntityType) {
  return async (req: AuthenticatedRequest, res: Response, next: Function) => {
    const logger = createAuditLogger(req);
    
    // Store logger in request for use in controllers
    (req as any).auditLogger = logger;
    
    next();
  };
}

/**
 * Log failed login attempt (doesn't require authentication)
 */
export async function logFailedLoginAttempt(
  req: Request,
  email: string,
  reason: string
): Promise<void> {
  try {
    const ipAddress = AuditLogger.getClientIP(req);
    const userAgent = req.headers['user-agent'] || 'unknown';

    await prisma.auditLog.create({
      data: {
        action: AuditAction.LOGIN_FAILED,
        entityType: EntityType.USER,
        entityId: 'unknown', // User ID unknown for failed logins
        description: `Failed login attempt for email: ${email}. Reason: ${reason}`,
        ipAddress,
        userId: null, // No authenticated user
        metadata: {
          email,
          reason,
          userAgent,
          timestamp: new Date().toISOString(),
        },
      },
    });

    // Log to console for development
    if (process.env.NODE_ENV === 'development') {
      console.log(`🔒 [AUDIT] Failed login attempt: ${email} from ${ipAddress}`);
    }
  } catch (error) {
    console.error('❌ Failed to create failed login audit log:', error);
    // Don't throw error to avoid breaking the login flow
  }
}
