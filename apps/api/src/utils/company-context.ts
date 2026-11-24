import { Request, Response } from 'express'

export const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId
  if (!companyId) {
    res.status(400).json({ success: false, error: 'Company ID required' })
    return null
  }
  return companyId
}
