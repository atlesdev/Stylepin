// Rank by distinct elements. A four-sided border counts once per element.
function color(value) {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)
  if (match) return '#' + match.slice(1).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase()
  if (/^(rgba?|oklch|oklab|hsl|hwb|lab|lch|color)\([a-z0-9.,% /+-]+\)$/i.test(value)) return value
}

function cleanFont(font) {
  const fontFamily = font.fontFamily.replace(/[^\p{L}\p{N} _,'".-]/gu, '').slice(0, 160)
  if (!fontFamily || !Number.isFinite(font.fontWeight) || !/^[\d.]+px$/.test(font.fontSize)) return
  const clean = { fontFamily, fontSize: font.fontSize, fontWeight: font.fontWeight }
  for (const k of ['lineHeight', 'letterSpacing']) {
    if (/^-?[\d.]+px$/.test(font[k])) clean[k] = font[k]
  }
  return clean
}

function label(t) {
  const { group, uses, value } = t
  const { role, prop } = uses[0]
  if (group === 'spacing') return 'space-' + value.slice(0, -2).replace('.', '-')
  if (group === 'rounded') return parseFloat(value) >= 999 ? 'pill' : 'radius-' + value.slice(0, -2).replace('.', '-')
  if (group === 'typography') {
    if (/^h[1-6]$/.test(role)) return role
    if (['link', 'control', 'code', 'small', 'label'].includes(role)) return role
    return parseFloat(value.fontSize) >= 28 && role !== 'p' ? 'display' : 'body'
  }
  if (uses.some(u => ['body', 'html'].includes(u.role) && u.prop === 'background')) return 'canvas'
  if (uses.some(u => u.role === 'control' && u.prop === 'background')) return 'control-fill'
  if (role === 'control' && prop === 'text') return 'control-text'
  if (role === 'link' && prop === 'text' && uses.length === 1) return 'link'
  if (uses.some(u => u.prop === 'border') && !uses.some(u => u.prop === 'text')) return 'border'
  if (prop === 'text' && uses.length === 1 && role === 'p') return 'paragraph'
  return prop === 'background' ? 'surface' : prop
}

const limits = { colors: 16, typography: 12, spacing: 12, rounded: 8 }
function summarize(rows) {
  const groups = Object.fromEntries(Object.keys(limits).map(k => [k, new Map()]))
  for (const [index, row] of rows.entries()) {
    if (!/^(h[1-6]|link|control|p|label|article|section|main|body|html|nav|header|footer|span|li|small|strong|code|aside|img|div)$/.test(row.role)) continue
    if (row.box.length !== 4 || !row.box.every(Number.isFinite)) continue
    for (const [group, prop, raw] of row.values) {
      if (!Object.hasOwn(groups, group) || !/^(background|text|border|padding|margin|gap|type|radius)$/.test(prop)) continue
      if (group !== 'typography' && typeof raw !== 'string') continue
      if ((group === 'spacing' || group === 'rounded') && !/^\d+(\.\d+)?px$/.test(raw)) continue
      const value = group === 'colors' ? color(raw) : group === 'typography' ? cleanFont(raw) : raw
      if (!value) continue
      const key = JSON.stringify(value)
      const map = groups[group]
      if (!map.has(key)) map.set(key, { group, value, uses: new Map(), boxes: new Map(), important: false })
      const token = map.get(key)
      const usage = row.role + '-' + prop
      if (!token.uses.has(usage)) token.uses.set(usage, { role: row.role, prop, count: 0 })
      token.uses.get(usage).count++
      token.boxes.set(index, row.box)
      if (/^(h1|h2|control|body|html)$/.test(row.role)) token.important = true
    }
  }
  return Object.entries(groups).flatMap(([group, map]) => {
    const score = t => t.boxes.size + (t.important ? 5 : 0)
    const best = [...map.values()].sort((a, b) => score(b) - score(a)).slice(0, limits[group])
    if (group === 'typography') best.sort((a, b) => parseFloat(b.value.fontSize) - parseFloat(a.value.fontSize))
    if (['spacing', 'rounded'].includes(group)) best.sort((a, b) => parseFloat(a.value) - parseFloat(b.value))
    const names = new Set()
    return best.map(t => {
      const uses = [...t.uses.values()].sort((a, b) => b.count - a.count)
      const result = { group, value: t.value, count: t.boxes.size, uses, boxes: [...t.boxes.values()].slice(0, 100) }
      const base = label(result)
      let name = base
      for (let n = 2; names.has(name); n++) name = base + '-' + n
      names.add(name)
      return { ...result, name }
    })
  })
}

// Only synthetic IDs, roles and measured values go to the naming API.
async function rename(tokens, key, request = fetch) {
  const compact = tokens.map(({ group, name, value, uses, count }, id) => ({
    id, group, name, count, uses: uses.slice(0, 3),
    value: group === 'typography' ? { ...value, fontFamily: undefined } : value
  }))
  const response = await request('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(20000), redirect: 'error',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.STYLEPIN_MODEL || 'gpt-5-mini',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Name design tokens by measured role. Return a JSON object mapping each numeric ID to a unique lowercase kebab-case name within its group. Use 32 characters or fewer. No other fields.' },
        { role: 'user', content: JSON.stringify(compact) }
      ]
    })
  })
  if (!response.ok) throw Error('Naming request failed')
  const names = JSON.parse((await response.json()).choices[0].message.content)
  let changed = 0
  for (const [i, t] of tokens.entries()) {
    const proposed = names[i]
    if (typeof proposed !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(proposed) ||
        /^(null|yes|no|on|off|true|false|constructor|prototype)$/.test(proposed)) continue
    if (tokens.some(o => o.group === t.group && o.name === proposed)) continue
    t.name = proposed
    changed++
  }
  return changed
}

function markdown({ host, dark, width, height, truncated }, tokens) {
  const lines = ['---', 'version: alpha', 'name: ' + JSON.stringify(host)]
  const grouped = g => tokens.filter(t => t.group === g)
  for (const group of Object.keys(limits)) {
    if (!grouped(group).length) continue
    lines.push(group + ':')
    for (const t of grouped(group)) {
      const prefix = '  ' + t.name + ':'
      if (typeof t.value === 'string') lines.push(prefix + ' ' + JSON.stringify(t.value))
      else {
        lines.push(prefix)
        for (const [k, v] of Object.entries(t.value)) lines.push('    ' + k + ': ' + JSON.stringify(v))
      }
    }
  }
  lines.push('---', '', '# ' + host, '', '## Overview', '',
    'Stylepin sampled a ' + width + 'px viewport with a ' + (dark ? 'dark' : 'light') + ' theme preference. ' +
    'Values are computed CSS. Names describe likely roles on this single page.',
    'Use the most frequent values as defaults for matching elements. Keep rare values local until confirmed elsewhere.')
  if (truncated) lines.push('Sampling stopped at the first 6,000 nodes or ' + height + 'px of page height.')
  for (const [group, title] of Object.entries({ colors: 'Colors', typography: 'Typography', spacing: 'Layout', rounded: 'Shapes' })) {
    if (!grouped(group).length) continue
    lines.push('', '## ' + title, '', '| Token | Observed value | Elements | Common uses |', '| --- | --- | ---: | --- |')
    for (const { name, value, uses, count } of grouped(group)) {
      const v = group === 'typography' ? [value.fontSize, value.fontWeight, value.lineHeight && 'line ' + value.lineHeight,
        value.letterSpacing && 'tracking ' + value.letterSpacing, value.fontFamily].filter(Boolean).join(' · ') : value
      const evidence = uses.slice(0, 3).map(u => u.role + ' ' + u.prop + ' ×' + u.count).join(', ')
      lines.push('| ' + name + ' | ' + v + ' | ' + count + ' | ' + evidence + ' |')
    }
  }
  return lines.join('\n') + '\n'
}

module.exports = { summarize, rename, markdown }
