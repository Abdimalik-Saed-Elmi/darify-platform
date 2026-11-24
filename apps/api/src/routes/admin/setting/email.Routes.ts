import { Router } from 'express'
import { getSettings, updateSettings, testEmail } from '@/controller/admin/setting/EmailSettingsController'

const router = Router()

// GET email settings
router.get('/', getSettings)

// Update email settings
router.put('/', updateSettings)

// Test email settings
router.post('/test', testEmail)

export default router
