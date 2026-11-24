import { Response } from 'express';
import type { AuthRequest } from '@/middlewares/auth';
import { listJobStatuses, runJobNowForCompany } from '@/services/jobs/runner';
import { getCompanyIdOrRespond } from '@/utils/company-context';
import { JOB_NAMES } from '@/services/jobs/registry';

/** GET /admin/automation/jobs */
export const listAutomationJobs = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const jobs = listJobStatuses(companyId);
    return res.status(200).json({
      success: true,
      data: { jobs, available: JOB_NAMES },
    });
  } catch (e) {
    console.error('listAutomationJobs', e);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/** POST /admin/automation/run/:jobName */
export const runAutomationJob = async (req: AuthRequest, res: Response) => {
  try {
    const { jobName } = req.params;
    if (!jobName || !JOB_NAMES.includes(jobName)) {
      return res.status(400).json({
        success: false,
        error: 'Unknown job',
        available: JOB_NAMES,
      });
    }
    // The Company comes from the logged-in user only; a ?companyId= is ignored.
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const summary = await runJobNowForCompany(jobName, companyId);
    return res.status(200).json({ success: true, data: summary });
  } catch (e) {
    console.error('runAutomationJob', e);
    return res.status(500).json({
      success: false,
      message: e instanceof Error ? e.message : 'Internal server error',
    });
  }
};
