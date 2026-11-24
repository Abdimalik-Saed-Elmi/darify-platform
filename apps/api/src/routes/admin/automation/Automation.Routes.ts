import { Router } from 'express';
import {
  listAutomationJobs,
  runAutomationJob,
} from '@/controller/admin/automation/AutomationController';

const router = Router();

router.get('/jobs', listAutomationJobs);
router.post('/run/:jobName', runAutomationJob);

export default router;
