/** TEMP — remove later (job-demo). */
import { Router } from 'express';
import {
  listJobDemo,
  scheduleJobDemo,
} from '@/controller/admin/setting/JobDemoController';

const router = Router();

router.get('/', listJobDemo);
router.post('/', scheduleJobDemo);

export default router;
