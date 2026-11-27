import { rewards } from './catalog.js'

const telegram = window.Telegram?.WebApp
const select = (name) => document.getElementById(name)
const readInvite = () => new URL(location.href).searchParams.get('invite')
const itemMap = new Map(rewards.map(reward => [reward.id, reward]))
const views = ['drop', 'inventory', 'friends']
const initialInvite = readInvite()
const viewLinks = document.querySelectorAll('.navigation [data-view]')
const rewardDialog = select('reward-dialog')
const stage = document.querySelector('.drop-stage')
const claimButton = select('claim-button')
const bonusButton = select('bonus-button')
const dropReel = select('drop-reel')
const reelImage = select('reel-image')
const reelLabel = select('reel-label')
let state
let filter = 'all'
let loading = false
let opening = false
let hasError = false
let nextRefresh = 0
let clockOffset = 0
let toastTimer

if (telegram?.initData) {
  telegram.ready()
  telegram.expand()
  try {
    telegram.setHeaderColor('#121410')
    telegram.setBackgroundColor('#101110')
  } catch {}
}

const heroImage = document.querySelector('.hero-picture img')
function fallbackHero() {
  if (heroImage.getAttribute('src') === heroImage.dataset.alternative) return
  heroImage.parentElement.querySelector('source')?.remove()
  heroImage.src = heroImage.dataset.alternative
}
heroImage.addEventListener('error', fallbackHero)
if (heroImage.complete && !heroImage.naturalWidth) fallbackHero()

function rewardImage(reward, width) {
  const image = new Image(width, width)
  const asset = `/img/${reward.id}.webp`
  image.alt = ''
  image.decoding = 'async'
  image.addEventListener('error', () => { image.src = asset }, { once: true })
  image.src = `/.netlify/images?url=${asset}&w=${width * 2}&fm=webp`
  return image
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function rewardCard(reward, quantity) {
  const card = element('article', `reward-card tone-${reward.color}`)
  const art = element('div', 'reward-art')
  const copy = element('div', 'reward-copy')
  const note = quantity === undefined ? `${reward.odds}% DROP RATE` : `${quantity} COLLECTED`
  art.append(rewardImage(reward, 105))
  copy.append(element('span', 'rarity', reward.rarity), element('h3', '', reward.name), element('p', 'reward-note', note))
  const index = element('span', 'reward-index', reward.index)
  index.setAttribute('aria-hidden', 'true')
  card.append(art, copy, index)
  return card
}

select('reward-grid').append(...rewards.map(reward => rewardCard(reward)))

function renderInventory() {
  const rows = (state?.inventory ?? []).filter(row => itemMap.has(row.item))
  const visible = rows.filter(row => filter === 'all' || filter === row.item)
  const quantity = visible.reduce((total, row) => total + row.quantity, 0)
  select('inventory-grid').replaceChildren(...visible.map(row => rewardCard(itemMap.get(row.item), row.quantity)))
  select('inventory-count').textContent = `${quantity} ${quantity === 1 ? 'GIFT' : 'GIFTS'}`
  select('inventory-empty').hidden = Boolean(visible.length)
  select('inventory-empty-title').textContent = !state && loading ? 'LOADING GIFTS' : !state && hasError ? 'COULD NOT LOAD GIFTS' : rows.length ? 'NO MATCHING GIFTS' : 'NO GIFTS YET'
  select('inventory-empty-copy').textContent = !state && loading ? 'Getting your collection ready.' : !state && hasError ? 'Return to the Drop Zone to try again.' : 'Open a drop to see what you collect.'
  select('inventory-empty-action').hidden = !state && loading
  for (const button of select('inventory-filters').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.filter === filter))
}

function renderFriends() {
  const referral = state?.referral
  select('joined-count').textContent = referral?.joined ?? '0'
  select('qualified-count').textContent = referral?.qualified ?? '0'
  select('bonus-count').textContent = referral?.bonusDrops ?? '0'
  select('invite-link').value = referral ? new URL(referral.invite, location.origin).href : ''
  select('copy-invite').disabled = !referral
  select('share-invite').hidden = !referral || !(state.player.mode === 'telegram' || navigator.share)
  select('invite-description').textContent = !state && hasError ? 'Could not load your invite link. Try again in the Drop Zone.' : state?.player.mode === 'guest' ? 'This browser invite works outside Telegram. Your friend needs to be new to MELLDROP.' : 'Send your personal invite link to a friend who hasn’t joined yet.'
}

function renderDrop() {
  const dailyAvailable = state?.dailyAvailable
  const claimed = state && !dailyAvailable
  select('drop-status').classList.toggle('is-claimed', Boolean(claimed))
  select('drop-status').lastElementChild.textContent = claimed ? 'DROP CLAIMED' : 'DAILY DROP'
  claimButton.disabled = loading || Boolean(opening) || (!dailyAvailable && (Boolean(state) || !hasError))
  select('claim-label').textContent = opening === 'daily' ? 'Opening gift…' : claimed ? 'Gift opened today' : !state && hasError ? 'Try again' : 'Open free gift'
  const bonus = state?.referral.bonusDrops ?? 0
  bonusButton.hidden = bonus === 0
  bonusButton.disabled = Boolean(opening)
  select('bonus-label').textContent = opening === 'bonus' ? 'Opening bonus…' : `Open bonus drop (${bonus})`
}

function applyState(data) {
  state = data
  clockOffset = state.serverNow - Date.now()
  select('profile-name').textContent = state.player.name
  renderInventory()
  renderFriends()
  renderDrop()
  updateCountdown()
}

async function request(endpoint) {
  const headers = { 'Content-Type': 'application/json' }
  if (telegram?.initData) headers['X-Telegram-Init-Data'] = telegram.initData
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 18000)
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ invite: initialInvite }),
      signal: controller.signal,
    })
  } catch {
    throw new Error('Could not reach the Drop Zone. Try again in a moment.')
  } finally {
    clearTimeout(timeout)
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) {
    const error = new Error(payload?.message ?? 'Could not reach the Drop Zone. Try again in a moment.')
    error.state = payload?.state
    throw error
  }
  return payload
}

function showError(message = '') {
  const line = select('drop-error')
  line.textContent = message
  line.hidden = !message
}

async function refresh() {
  if (loading || opening) return
  loading = true
  hasError = false
  showError()
  renderDrop()
  renderInventory()
  try {
    applyState(await request('/api/session'))
    nextRefresh = Date.now() + 10000
    if (initialInvite && readInvite()) {
      const url = new URL(location.href)
      url.searchParams.delete('invite')
      history.replaceState(null, '', url)
    }
  } catch (error) {
    hasError = true
    nextRefresh = Date.now() + 15000
    showError(error.message)
    if (getView() !== 'drop') toast(error.message)
  } finally {
    loading = false
    renderDrop()
    renderInventory()
    renderFriends()
  }
}

function updateCountdown() {
  if (!state) return
  const left = Math.max(0, Math.ceil((state.resetsAt - Date.now() - clockOffset) / 1000))
  const units = [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60]
  select('countdown').replaceChildren(...units.flatMap((value, index) => [
    ...(index ? [element('b', '', ':')] : []),
    document.createTextNode(String(value).padStart(2, '0')),
  ]))
  if (!left && !document.hidden && Date.now() >= nextRefresh) {
    nextRefresh = Date.now() + 15000
    refresh()
  }
}

function haptic(type) {
  try {
    if (type === 'success') telegram?.HapticFeedback?.notificationOccurred('success')
    else telegram?.HapticFeedback?.impactOccurred('medium')
  } catch {}
}

function startDropReel() {
  const sequence = rewards
  let index = 0
  let stopped = false
  dropReel.hidden = false
  dropReel.classList.remove('is-settled')
  reelLabel.textContent = 'ROLLING DROP'
  const showNext = () => {
    const reward = sequence[index % sequence.length]
    reelImage.src = `/img/${reward.id}.webp`
    reelImage.alt = reward.name
    reelImage.classList.remove('reel-pop')
    // Restart the short pop animation on each collectible.
    void reelImage.offsetWidth
    reelImage.classList.add('reel-pop')
    index += 1
  }
  showNext()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const timer = reduceMotion ? null : setInterval(showNext, 190)
  return (reward) => {
    if (stopped) return
    stopped = true
    if (timer) clearInterval(timer)
    if (reward && itemMap.has(reward)) {
      const finalReward = itemMap.get(reward)
      reelImage.src = `/img/${finalReward.id}.webp`
      reelImage.alt = finalReward.name
      reelLabel.textContent = 'DROP UNLOCKED'
      dropReel.classList.add('is-settled')
    } else {
      dropReel.hidden = true
    }
  }
}

async function claim(type) {
  if (!state) return refresh()
  if (loading || opening || (type === 'daily' ? !state.dailyAvailable : !state.referral.bonusDrops)) return
  opening = type
  showError()
  stage.classList.add('is-opening')
  renderDrop()
  haptic('impact')
  let stopReel = startDropReel()
  try {
    const data = await request(`/api/claim?type=${type}`)
    stopReel(data.reward)
    await new Promise(resolve => setTimeout(resolve, 420))
    applyState(data.state)
    haptic('success')
    reveal(itemMap.get(data.reward))
  } catch (error) {
    stopReel()
    if (error.state) applyState(error.state)
    showError(error.message)
    if (getView() !== 'drop') toast(error.message)
  } finally {
    stopReel()
    dropReel.hidden = true
    dropReel.classList.remove('is-settled')
    opening = false
    stage.classList.remove('is-opening')
    renderDrop()
  }
}

function reveal(reward) {
  if (!reward) return
  const content = select('reveal-content')
  content.className = `dialog-content tone-${reward.color}`
  select('reveal-art').replaceChildren(rewardImage(reward, 155))
  select('reveal-rarity').textContent = reward.rarity
  select('reveal-title').textContent = reward.name.toUpperCase()
  if (!rewardDialog.open) rewardDialog.showModal()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const colors = ['#e8fa43', '#a4f25b', '#fdbb72', '#f4f5ea']
  for (let index = 0; index < 20; index++) {
    const angle = index * Math.PI / 10
    const radius = 70 + Math.random() * 125
    const particle = element('span', 'confetti')
    particle.setAttribute('aria-hidden', 'true')
    particle.style.setProperty('--particle', colors[index % colors.length])
    particle.style.setProperty('--travel-x', `${Math.cos(angle) * radius}px`)
    particle.style.setProperty('--travel-y', `${Math.sin(angle) * radius}px`)
    particle.style.setProperty('--spin', `${(index % 2 ? -1 : 1) * (180 + index * 12)}deg`)
    content.append(particle)
    setTimeout(() => particle.remove(), 850)
  }
}

function getView() {
  const hash = location.hash.slice(1)
  return views.includes(hash) ? hash : 'drop'
}

function renderView() {
  const view = getView()
  for (const name of views) select(`view-${name}`).hidden = view !== name
  for (const link of viewLinks) {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}

function toast(message) {
  const node = select('toast')
  node.hidden = false
  node.textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { node.hidden = true }, 3400)
}

claimButton.addEventListener('click', () => claim('daily'))
bonusButton.addEventListener('click', () => claim('bonus'))
select('reveal-inventory').addEventListener('click', () => rewardDialog.close())
rewardDialog.addEventListener('click', event => { if (event.target === rewardDialog) rewardDialog.close() })
select('inventory-filters').addEventListener('click', event => {
  const button = event.target.closest('button[data-filter]')
  if (!button) return
  filter = button.dataset.filter
  renderInventory()
})
select('copy-invite').addEventListener('click', async () => {
  const link = select('invite-link')
  try {
    await navigator.clipboard.writeText(link.value)
    toast('Invite link copied.')
  } catch {
    link.focus()
    link.select()
    toast('Copy the selected link to invite a friend.')
  }
})
select('share-invite').addEventListener('click', async () => {
  const url = select('invite-link').value
  const text = 'Open a free gift with me on MELLDROP.'
  try {
    if (state.player.mode === 'telegram') {
      telegram.openTelegramLink(`https://t.me/share/url?${new URLSearchParams({ url, text })}`)
    } else {
      await navigator.share({ title: 'MELLDROP', text, url })
    }
  } catch (error) {
    if (error.name !== 'AbortError') toast('Use Copy link to share your invite.')
  }
})
window.addEventListener('hashchange', () => {
  if (rewardDialog.open) rewardDialog.close()
  renderView()
  window.scrollTo({ top: 0 })
  if (getView() === 'friends' && Date.now() >= nextRefresh) refresh()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() >= nextRefresh) refresh()
})
renderView()
refresh()
setInterval(updateCountdown, 1000)
