const { chromium } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')

function target(input) {
  const raw = input.trim()
  if (!raw || /[\\\s]/.test(raw)) throw Error('Enter an HTTP or HTTPS URL.')
  const local = /^(localhost|127\.0\.0\.1|\[::1\])([:/?#]|$)/i.test(raw)
  const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : (local ? 'http://' : 'https://') + raw)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('Use HTTP or HTTPS without embedded credentials.')
  return url
}

async function launch(sandbox = true) {
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, chromiumSandbox: sandbox, timeout: 10000 })
    } catch { /* Try the next installed Chromium browser. */ }
  }
  throw Error('Cannot start Chromium. Install Chrome or run npx playwright-core@1.62.1 install chromium. Check that browser sandboxing is supported.')
}

// Runs in the page. Send measurements and positions back, never DOM text or class names.
function measure({ maxHeight, maxNodes }) {
  const width = innerWidth
  const height = Math.min(maxHeight, Math.max(innerHeight, document.documentElement.scrollHeight))
  const nodes = document.querySelectorAll('*')
  const rows = []
  const sides = ['Top', 'Right', 'Bottom', 'Left']
  const corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']
  for (let i = 0; i < Math.min(maxNodes, nodes.length); i++) {
    const el = nodes[i]
    if (!(el instanceof HTMLElement) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, rect.left), y = Math.max(0, rect.top)
    const w = Math.min(width, rect.right) - x, h = Math.min(height, rect.bottom) - y
    if (w < 1 || h < 1) continue
    const css = getComputedStyle(el)
    const tag = /^(h[1-6]|a|button|p|label|input|textarea|select|article|section|main|body|html|nav|header|footer|span|li|small|strong|code|aside|img)$/.test(el.localName) ? el.localName : 'div'
    const action = el.closest('button,a,[role=button],input,select,textarea')
    const role = action ? (action.matches('a') ? 'link' : 'control') :
      el.closest('h1,h2,h3,h4,h5,h6')?.localName || tag
    const hasText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()) ||
      /^(input|select|textarea)$/.test(tag)
    const values = []
    function add(group, prop, value) {
      if (!value || (group === 'colors' && /^(transparent|rgba\(0, 0, 0, 0\))$|, 0\)$| \/ 0\)$/.test(value))) return
      if (['spacing', 'rounded'].includes(group) && !/^\d+(\.\d+)?px$/.test(value)) return
      if (group === 'spacing' && !(parseFloat(value) > 0 && parseFloat(value) <= 256)) return
      if (group === 'rounded' && !parseFloat(value)) return
      if (!values.some(([g, p, v]) => g === group && p === prop && v === value))
        values.push([group, prop, value])
    }
    add('colors', 'background', css.backgroundColor)
    if (hasText && parseFloat(css.fontSize) > 0) {
      add('colors', 'text', css.color)
      const font = { fontFamily: css.fontFamily, fontSize: css.fontSize, fontWeight: Number(css.fontWeight) }
      if (css.lineHeight !== 'normal') font.lineHeight = css.lineHeight
      if (css.letterSpacing !== 'normal') font.letterSpacing = css.letterSpacing
      add('typography', 'type', font)
    }
    for (const side of sides) {
      if (parseFloat(css['border' + side + 'Width'])) add('colors', 'border', css['border' + side + 'Color'])
      add('spacing', 'padding', css['padding' + side])
      add('spacing', 'margin', css['margin' + side])
    }
    if (/flex|grid/.test(css.display)) {
      add('spacing', 'gap', css.rowGap)
      add('spacing', 'gap', css.columnGap)
    }
    for (const corner of corners) add('rounded', 'radius', css['border' + corner + 'Radius'])
    if (values.length) rows.push({ tag, role, box: [x, y, w, h], values })
  }
  return { width, height, rows, truncated: nodes.length > maxNodes || document.documentElement.scrollHeight > height }
}

async function scan(url, { width = 1440, dark = false, wait = 350, proof = false } = {}) {
  const local = !url || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  // Only permit the test runner's Playwright defaults on our own local fixtures.
  const fixture = local && process.env.STYLEPIN_LOCAL_FIXTURE === '1'
  const browser = await launch(Boolean(url) && !fixture)
  try {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light',
      reducedMotion: 'reduce', acceptDownloads: false, serviceWorkers: 'block'
    })
    if (!url) {
      await page.setContent(fs.readFileSync(path.join(__dirname, '../demo/index.html'), 'utf8'))
    } else {
      const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 })
        .catch(e => { throw Error('Navigation failed for ' + url.hostname + ' (' + (e.message.match(/ERR_[A-Z_]+/)?.[0] || 'timeout or browser error') + ').') })
      if (!response?.ok()) throw Error('Page returned HTTP ' + (response?.status() ?? 'error') + '.')
      if (!/html/i.test(response.headers()['content-type'] || '')) throw Error('Expected an HTML page.')
      await page.waitForLoadState('load', { timeout: 4000 }).catch(() => {})
    }
    await page.evaluate(() => Promise.race([document.fonts.ready.then(() => true), new Promise(r => setTimeout(r, 2500))]))
    await page.waitForTimeout(wait)
    if (/^(just a moment|access denied|attention required|verify you are human|captcha)/i.test(await page.title()))
      throw Error('Possible challenge page. Try another URL you can access.')
    await page.evaluate(() => {
      scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.getAnimations().forEach(a => a.pause())
    })
    const data = await page.evaluate(measure, { maxHeight: 8000, maxNodes: 6000 })
    const host = url ? target(page.url()).hostname : 'Forma Studio'
    if (url && !/^[a-z0-9.:[\]_-]+$/i.test(host)) throw Error('Unsupported hostname.')
    if (data.width !== width || !Number.isInteger(data.height) || data.height < 900 || data.height > 8000)
      throw Error('Unexpected page size.')
    if (!data.rows.length) throw Error('No rendered styles found. Try --wait 2000.')
    const shot = proof ? await page.screenshot({
      type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: data.width, height: data.height },
      fullPage: true, timeout: 15000
    }) : null
    return { ...data, host, dark, shot }
  } finally { await browser.close() }
}

module.exports = { target, scan, launch }
