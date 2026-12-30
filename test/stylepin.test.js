const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const http = require('node:http')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const { target, launch } = require('../src/scan')
const { summarize, rename, markdown } = require('../src/tokens')
const { proof } = require('../src/proof')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stylepin-test-'))
const cli = (...args) => exec(process.execPath, [path.resolve(__dirname, '../bin/stylepin.js'), ...args], {
  cwd: dir, env: { ...process.env, OPENAI_API_KEY: '', STYLEPIN_LOCAL_FIXTURE: '1' }, timeout: 45000
})
let base
const fixture = '<!doctype html><meta charset="utf-8"><style>' +
  'body{margin:0;background:#fedcba;color:rgb(35,42,50);font:16px/24px Arial}' +
  'main{display:grid;gap:17px}button{background:#ff5725;border:2px solid #121212;border-radius:11px;padding:7px 19px}' +
  'h1{font:700 52px/60px Arial;letter-spacing:-1px}footer{margin-top:1250px;color:#6633cc}' +
  '@media(max-width:500px){h1{font-size:31px}}@media(prefers-color-scheme:dark){body{background:#171719}}' +
  '</style><main><h1>Private page text</h1><button>First</button><button>Second</button>' +
  '<div hidden style="color:#33ff44">Hidden</div><div style="opacity:0"><span style="color:#33ff44">Ghost</span></div>' +
  '<footer>End</footer></main>'
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html')
  if (req.url === '/error') res.statusCode = 403
  res.end(req.url === '/challenge' ? '<title>Just a moment…</title>' : fixture)
})
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port
})
after(() => {
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
test('normalizes domains and localhost, rejects credentials and non-web schemes', () => {
  assert.equal(target('example.org/path').href, 'https://example.org/path')
  assert.equal(target('localhost:4000').href, 'http://localhost:4000/')
  for (const bad of ['https://user:secret@example.org', 'file:///C:/notes', 'javascript:alert(1)', 'ftp://host', ''])
    assert.throws(() => target(bad))
})
test('refuses invalid sizes or accidental overwrites before navigation', async () => {
  await assert.rejects(cli(base, '--width', '10'), /between 320/)
  const existing = path.join(dir, 'keep.md')
  fs.writeFileSync(existing, 'manual design')
  await assert.rejects(cli(base, '-o', 'keep.md'), /exists/)
  assert.equal(fs.readFileSync(existing, 'utf8'), 'manual design')
})
test('scans real HTTP, deduplicates repeated edges, omits hidden styles and private data', async () => {
  const run = await cli(base + '/private?token=neverprint#hash', '--proof', '--ai')
  assert.match(run.stderr, /OPENAI_API_KEY missing/)
  const md = fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf8')
  assert.match(md, /^---\nversion: alpha\nname: "127.0.0.1"/)
  for (const text of ['#FF5725', '#FEDCBA', '#232A32', '52px', '60px', '-1px', '17px', '7px', '19px', '11px', '## Shapes'])
    assert.ok(md.includes(text), text)
  assert.match(md, /11px \| 2 \| control radius ×2/)
  assert.doesNotMatch(md + run.stdout, /#33FF44|neverprint|private|Private page text/)
})
test('proof matches screenshot size, navigates below fold, switches categories and saves identical Markdown', async () => {
  const browser = await launch(false)
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(pathToFileURL(path.join(dir, 'DESIGN.proof.html')).href)
    assert.equal(await page.locator('#counter').innerText(), '1 / 2')
    await page.click('#next')
    assert.equal(await page.locator('#counter').innerText(), '2 / 2')
    await page.getByText('#6633CC').click()
    assert.ok(await page.locator('#stage').evaluate(el => el.scrollTop > 0))
    assert.ok(await page.locator('img').evaluate(img => img.naturalHeight > 1300))
    for (const title of ['Type', 'Spacing', 'Radii']) {
      await page.getByRole('button', { name: title, exact: true }).click()
      assert.ok(await page.locator('.current').count())
    }
    const ready = page.waitForEvent('download')
    await page.click('#save')
    const file = await ready
    assert.equal(fs.readFileSync(await file.path(), 'utf8'), fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf8'))
    await page.setViewportSize({ width: 375, height: 820 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
test('mobile and dark preferences change computed values', async () => {
  await cli(base, '--width', '390', '--dark', '-o', 'nested/mobile.md')
  const md = fs.readFileSync(path.join(dir, 'nested/mobile.md'), 'utf8')
  assert.match(md, /#171719/)
  assert.match(md, /31px/)
  assert.doesNotMatch(md, /52px|#FEDCBA/)
  assert.ok(!fs.existsSync(path.join(dir, 'nested/mobile.proof.html')))
})
test('rejects HTTP errors and challenge titles without leaving files', async () => {
  await assert.rejects(cli(base + '/error', '-o', 'bad.md'), /HTTP 403/)
  await assert.rejects(cli(base + '/challenge', '-o', 'bad.md'), /challenge page/)
  assert.ok(!fs.existsSync(path.join(dir, 'bad.md')))
})
test('mock naming accepts labels only and keeps values and fonts private where required', async () => {
  const tokens = summarize([{ box: [1,2,3,4], role: 'control', values: [
    ['colors', 'background', 'rgb(10, 20, 30)'], ['colors', 'text', 'rgb(1, 2, 3)'],
    ['typography', 'type', { fontFamily: 'PrivateFace', fontSize: '14px', fontWeight: 500 }],
    ['spacing', 'padding', '12px']
  ] }])
  const count = await rename(tokens, 'fake-key', async (url, opts) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    assert.doesNotMatch(opts.body, /fake-key|PrivateFace|boxes/)
    const suggestions = { 0: 'ink', 1: 'ink', 2: '</script>', 3: '#ffee33' }
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(suggestions) } }] }) }
  })
  assert.equal(count, 1)
  assert.equal(tokens[0].value, '#0A141E')
  assert.equal(tokens[0].name, 'ink')
  assert.notEqual(tokens[1].name, 'ink')
  assert.equal(tokens[3].value, '12px')
  await assert.rejects(rename(tokens, 'fake-key', async () => ({ ok: false })))
})
test('escapes script delimiters in inspector data', () => {
  const data = { host: 'test', width: 400, height: 900, shot: Buffer.from('') }
  const html = proof(data, [], markdown(data, []) + '</script><script>unexpected()')
  assert.ok(!html.includes('<script>unexpected'))
})
