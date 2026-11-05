import { Router } from 'express';
import {
  getAutomationSettings,
  updateAutomationSettings,
} from '@/controller/admin/setting/AutomationSettingsController';

const router = Router();

router.get('/', getAutomationSettings);
router.put('/', updateAutomationSettings);

export default router;
