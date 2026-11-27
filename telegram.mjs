import { createPublicKey, verify } from 'node:crypto'

const telegramKey = createPublicKey({
  key: Buffer.from('302a300506032b6570032100e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d', 'hex'),
  format: 'der',
  type: 'spki',
})

export function getBotConfig() {
  const match = /^([a-zA-Z0-9_]{5,32}):(\d{1,16})$/.exec(process.env.TELEGRAM_BOT_CONFIG?.trim() ?? '')
  return match ? { username: match[1], id: match[2] } : null
}

export function verifyLaunch(raw, botId, now = Date.now()) {
  if (!raw || raw.length > 8192) return null

  const params = new URLSearchParams(raw)
  const signature = params.get('signature')
  const authDate = params.get('auth_date')
  if (new Set(params.keys()).size !== params.size || !/^[A-Za-z0-9_-]+={0,2}$/.test(signature ?? '') || !/^\d{1,12}$/.test(authDate ?? '')) return null
  const signatureBytes = Buffer.from(signature, 'base64url')
  const age = now / 1000 - Number(authDate)
  if (signatureBytes.length !== 64 || age < -60 || age > 24 * 60 * 60) return null

  const dataCheck = [...params.keys()]
    .filter(key => key !== 'hash' && key !== 'signature')
    .sort()
    .map(key => `${key}=${params.get(key)}`)
    .join('\n')
  if (!verify(null, Buffer.from(`${botId}:WebAppData\n${dataCheck}`), telegramKey, signatureBytes)) return null

  try {
    const user = JSON.parse(params.get('user') ?? 'null')
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return null
    return {
      id: `tg:${user.id}`,
      displayName: (typeof user.first_name === 'string' && user.first_name.trim().slice(0, 48)) || 'Telegram player',
      inviteCode: params.get('start_param')?.replace(/^ref_/, '') ?? '',
      mode: 'telegram',
    }
  } catch {
    return null
  }
}
