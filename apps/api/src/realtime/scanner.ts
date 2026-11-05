import type { Server, Socket } from 'socket.io'
import { getRedisClient, isRedisConnected } from '@/lib/redis'
import logger from '@/utils/logger'

const SESSION_TTL_SECONDS = 5 * 60
const REDIS_KEY_PREFIX = 'scanner:pair:'
const RATE_KEY_PREFIX = 'scanner:rate:'
const ROOM_PREFIX = 'scan:'

type PairingSession = {
  sessionId: string
  secret: string
  companyId: string
  createdAt: number
  locked: boolean
  lockedBySocketId?: string
}

const redisKey = (sessionId: string) => `${REDIS_KEY_PREFIX}${sessionId}`
const roomName = (sessionId: string) => `${ROOM_PREFIX}${sessionId}`
const rateKey = (sessionId: string) => `${RATE_KEY_PREFIX}${sessionId}`

async function readSession(sessionId: string): Promise<PairingSession | null> {
  const redis = getRedisClient()
  if (!redis || !isRedisConnected()) return null
  const raw = await redis.get(redisKey(sessionId))
  if (!raw) return null
  try {
    return JSON.parse(raw) as PairingSession
  } catch {
    return null
  }
}

async function writeSession(session: PairingSession): Promise<boolean> {
  const redis = getRedisClient()
  if (!redis || !isRedisConnected()) return false
  await redis.set(redisKey(session.sessionId), JSON.stringify(session), 'EX', SESSION_TTL_SECONDS)
  return true
}

function sanitizeBarcode(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  // Avoid accepting extremely long strings
  if (s.length > 128) return null
  return s
}

export function registerScannerSocketHandlers(io: Server) {
  io.on('connection', (socket: Socket) => {
    socket.on('scanner:pos:join', async (payload: { sessionId?: string; secret?: string }) => {
      const sessionId = String(payload?.sessionId ?? '').trim()
      const secret = String(payload?.secret ?? '').trim()
      if (!sessionId || !secret) {
        socket.emit('scanner:error', { code: 'BAD_REQUEST', message: 'sessionId and secret required' })
        return
      }

      const session = await readSession(sessionId)
      if (!session) {
        socket.emit('scanner:error', { code: 'NOT_FOUND', message: 'Session expired' })
        return
      }
      if (session.secret !== secret) {
        socket.emit('scanner:error', { code: 'UNAUTHORIZED', message: 'Invalid secret' })
        return
      }

      await socket.join(roomName(sessionId))
      socket.emit('scanner:joined', { role: 'pos', sessionId })
    })

    socket.on('scanner:phone:join', async (payload: { sessionId?: string; secret?: string }) => {
      const sessionId = String(payload?.sessionId ?? '').trim()
      const secret = String(payload?.secret ?? '').trim()
      if (!sessionId || !secret) {
        socket.emit('scanner:error', { code: 'BAD_REQUEST', message: 'sessionId and secret required' })
        return
      }

      const session = await readSession(sessionId)
      if (!session) {
        socket.emit('scanner:error', { code: 'NOT_FOUND', message: 'Session expired' })
        return
      }
      if (session.secret !== secret) {
        socket.emit('scanner:error', { code: 'UNAUTHORIZED', message: 'Invalid secret' })
        return
      }

      if (session.locked && session.lockedBySocketId && session.lockedBySocketId !== socket.id) {
        socket.emit('scanner:error', { code: 'LOCKED', message: 'Session already paired' })
        return
      }

      session.locked = true
      session.lockedBySocketId = socket.id
      const ok = await writeSession(session)
      if (!ok) {
        socket.emit('scanner:error', { code: 'SERVICE_UNAVAILABLE', message: 'Redis unavailable' })
        return
      }

      await socket.join(roomName(sessionId))
      socket.emit('scanner:joined', { role: 'phone', sessionId })
      io.to(roomName(sessionId)).emit('scanner:status', { sessionId, paired: true })
    })

    socket.on('scanner:barcode', async (payload: { sessionId?: string; barcode?: string }) => {
      const sessionId = String(payload?.sessionId ?? '').trim()
      const barcode = sanitizeBarcode(payload?.barcode)
      if (!sessionId || !barcode) return

      const session = await readSession(sessionId)
      if (!session) return

      // Only the paired phone can publish scans
      if (!session.locked || session.lockedBySocketId !== socket.id) return

      // Lightweight rate limit: max 10 scans/sec per session (requires Redis)
      const redis = getRedisClient()
      if (redis && isRedisConnected()) {
        const n = await redis.incr(rateKey(sessionId))
        if (n === 1) await redis.expire(rateKey(sessionId), 1)
        if (n > 10) return
      }

      io.to(roomName(sessionId)).emit('scanner:barcode', { sessionId, barcode, ts: Date.now() })
    })

    socket.on('disconnect', async () => {
      // Best-effort unlock if this socket was the paired phone.
      // If Redis is down, TTL will clear it anyway.
      try {
        const rooms = [...socket.rooms].filter((r) => r.startsWith(ROOM_PREFIX))
        const redis = getRedisClient()
        if (!redis || !isRedisConnected()) return
        for (const r of rooms) {
          const sessionId = r.slice(ROOM_PREFIX.length)
          const session = await readSession(sessionId)
          if (!session) continue
          if (session.lockedBySocketId === socket.id) {
            session.locked = false
            session.lockedBySocketId = undefined
            await writeSession(session)
            io.to(roomName(sessionId)).emit('scanner:status', { sessionId, paired: false })
          }
        }
      } catch (e) {
        logger.warn('scanner disconnect handler failed')
      }
    })
  })
}

