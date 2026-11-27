import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { and, count, desc, eq, sql } from 'drizzle-orm'
import { db } from '../../db/index.ts'
import { claims, players } from '../../db/schema.ts'
import { rewards } from '../../public/catalog.js'
import { getBotConfig, verifyLaunch } from './telegram.mjs'

const dailyDate = (now) => now.toISOString().slice(0, 10)
const validInvite = /^[a-f0-9]{16}$/
const validGuest = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

const respond = (body, status = 200, cookie) => {
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (cookie) headers.set('Set-Cookie', cookie)
  return Response.json(body, { status, headers })
}

async function playerSession(request, url) {
  const launch = request.headers.get('x-telegram-init-data')
  if (launch) {
    const bot = getBotConfig()
    if (!bot) return { message: 'Telegram mode is not configured for this deployment.', status: 503 }
    const player = verifyLaunch(launch, bot.id)
    return player ? { player, bot } : { message: 'Close and reopen MELLDROP in Telegram to continue.', status: 401 }
  }

  const body = await request.text()
  if (body.length > 1024) return { message: 'That request was too large.', status: 413 }
  let payload
  try {
    payload = body ? JSON.parse(body) : {}
  } catch {
    return { message: 'That request could not be read.', status: 400 }
  }

  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const cookieName = local ? 'melldrop_guest' : '__Host-melldrop_guest'
  const existing = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
  const returning = validGuest.test(existing ?? '')
  const guest = returning ? existing : randomUUID()
  const cookie = returning ? undefined : `${cookieName}=${guest}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${local ? '' : '; Secure'}`
  const inviteCode = typeof payload?.invite === 'string' ? payload.invite : ''
  return { player: { id: `guest:${guest}`, mode: 'guest', displayName: 'Guest player', inviteCode }, cookie }
}

async function findOrCreatePlayer(player) {
  const [existing] = await db.select().from(players).where(eq(players.id, player.id)).limit(1)
  if (existing) {
    if (existing.displayName !== player.displayName) {
      await db.update(players).set({ displayName: player.displayName }).where(eq(players.id, player.id))
      existing.displayName = player.displayName
    }
    return existing
  }

  const [referrer] = validInvite.test(player.inviteCode)
    ? await db.select({ id: players.id }).from(players).where(and(eq(players.inviteCode, player.inviteCode), eq(players.mode, player.mode))).limit(1)
    : []
  const referredBy = referrer?.id !== player.id ? referrer?.id : undefined
  const [created] = await db.insert(players).values({
    id: player.id,
    mode: player.mode,
    displayName: player.displayName,
    inviteCode: randomBytes(8).toString('hex'),
    referredBy,
  }).onConflictDoNothing({ target: players.id }).returning()
  if (created) return created
  const [concurrent] = await db.select().from(players).where(eq(players.id, player.id)).limit(1)
  return concurrent
}

function chooseReward() {
  let roll = randomInt(rewards.reduce((sum, item) => sum + item.odds, 0))
  for (const reward of rewards) {
    if (roll < reward.odds) return reward.id
    roll -= reward.odds
  }
}

async function openDrop(playerId, type, now) {
  const item = chooseReward()
  if (type === 'bonus') {
    const result = await db.execute(sql`
      WITH credit AS (
        UPDATE players SET bonus_drops = bonus_drops - 1
        WHERE id = ${playerId} AND bonus_drops > 0 RETURNING id
      )
      INSERT INTO claims (player_id, item)
      SELECT id, ${item} FROM credit RETURNING item
    `)
    return result.rows[0]?.item
  }

  const result = await db.execute(sql`
    WITH claimed AS (
      INSERT INTO claims (player_id, item, daily_date) VALUES (${playerId}, ${item}, ${dailyDate(now)})
      ON CONFLICT (player_id, daily_date) DO NOTHING RETURNING item
    ), qualified AS (
      UPDATE players SET referral_rewarded = true
      WHERE id = ${playerId} AND referred_by IS NOT NULL AND NOT referral_rewarded
        AND EXISTS (SELECT 1 FROM claimed)
      RETURNING referred_by
    ), credited AS (
      UPDATE players SET bonus_drops = bonus_drops + 1
      WHERE id IN (SELECT referred_by FROM qualified)
    )
    SELECT item FROM claimed
  `)
  return result.rows[0]?.item
}

async function getState(player, bot) {
  const now = new Date()
  const resetsAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  const [inventory, referred, balance, today] = await Promise.all([
    db.select({ item: claims.item, quantity: count(), latest: sql`max(${claims.createdAt})` })
      .from(claims).where(eq(claims.playerId, player.id)).groupBy(claims.item).orderBy(desc(sql`max(${claims.createdAt})`)),
    db.select({ joined: count(), qualified: sql`count(*) filter (where ${players.referralRewarded})`.mapWith(Number) })
      .from(players).where(eq(players.referredBy, player.id)),
    db.select({ bonusDrops: players.bonusDrops }).from(players).where(eq(players.id, player.id)).limit(1),
    db.select({ item: claims.item }).from(claims)
      .where(and(eq(claims.playerId, player.id), eq(claims.dailyDate, dailyDate(now)))).limit(1),
  ])
  const invite = bot ? `https://t.me/${bot.username}?startapp=ref_${player.inviteCode}` : `/?invite=${player.inviteCode}`
  return {
    player: { name: player.displayName, mode: player.mode },
    dailyAvailable: !today.length,
    serverNow: now.getTime(),
    resetsAt,
    inventory: inventory.map(({ item, quantity }) => ({ item, quantity })),
    referral: { ...referred[0], invite, bonusDrops: balance[0].bonusDrops },
  }
}

export default async function handler(request) {
  const url = new URL(request.url)
  if (!['/api/session', '/api/claim'].includes(url.pathname)) return respond({ message: 'Not found.' }, 404)
  if (request.method !== 'POST') return respond({ message: 'Method not allowed.' }, 405)
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) return respond({ message: 'Origin not allowed.' }, 403)
  if (Number(request.headers.get('content-length')) > 1024) return respond({ message: 'That request was too large.' }, 413)

  try {
    const type = url.searchParams.get('type')
    const claiming = url.pathname === '/api/claim'
    if (claiming && !['daily', 'bonus'].includes(type)) return respond({ message: 'Unknown drop type.' }, 400)
    const { player, bot, cookie, message, status } = await playerSession(request, url)
    if (!player) return respond({ message }, status)
    const record = await findOrCreatePlayer(player)

    if (!claiming) return respond(await getState(record, bot), 200, cookie)

    const reward = await openDrop(record.id, type, new Date())
    const state = await getState(record, bot)
    if (!reward) {
      const message = type === 'daily' ? 'You already opened today’s gift.' : 'No bonus drops are available right now.'
      return respond({ message, state }, 409, cookie)
    }
    return respond({ reward, state }, 200, cookie)
  } catch {
    console.error('MELLDROP could not complete a database request.')
    return respond({ message: 'MELLDROP is temporarily unavailable. Try again in a moment.' }, 503)
  }
}
