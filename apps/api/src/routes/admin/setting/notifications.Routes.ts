import { Router } from 'express'
import { getSettings, updateSettings } from '@/controller/admin/setting/NotificationSettingsController'

const router = Router()

// GET notification settings
router.get('/', getSettings)

// Update notification settings
router.put('/', updateSettings)

export default router
