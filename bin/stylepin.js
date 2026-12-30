#!/usr/bin/env node
const { parseArgs } = require('node:util')
const path = require('node:path')
const fs = require('node:fs')
const { target, scan } = require('../src/scan')
const { summarize, rename, markdown } = require('../src/tokens')
const { proof } = require('../src/proof')

const help = [
  'Stylepin · rendered CSS → DESIGN.md',
  '',
  '  stylepin example.org --proof',
  '  stylepin localhost:3000 --width 390 --dark -o mobile.md',
  '  stylepin --demo --proof',
  '',
  '  --proof       Save a local screenshot inspector beside the Markdown',
  '  --ai          Suggest token names with OPENAI_API_KEY (optional, paid)',
  '  --demo        Use the bundled offline example',
  '  --dark        Request a dark color scheme',
  '  --width PX    Viewport width, 320–2560 (default 1440)',
  '  --wait MS     Extra render delay, 0–15000 (default 350)',
  '  -o, --out     Output file (default DESIGN.md)',
  '  -f, --force   Replace existing generated files',
  '  -h, --help    Show usage'
].join('\n')

function number(value, min, max, flag) {
  if (!/^\d+$/.test(value) || +value < min || +value > max) throw Error('Expected --' + flag + ' between ' + min + ' and ' + max + '.')
  return +value
}

async function main() {
  const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, force: { type: 'boolean', short: 'f' },
    out: { type: 'string', short: 'o', default: 'DESIGN.md' },
    wait: { type: 'string', default: '350' }, width: { type: 'string', default: '1440' },
    demo: { type: 'boolean' }, proof: { type: 'boolean' }, ai: { type: 'boolean' }, dark: { type: 'boolean' }
  } })
  if (opts.help || !process.argv[2]) return console.log(help)
  if (positionals.length !== (opts.demo ? 0 : 1)) throw Error('Provide one URL or --demo. See --help.')
  const url = opts.demo ? null : target(positionals[0])
  const width = number(opts.width, 320, 2560, 'width')
  const wait = number(opts.wait, 0, 15000, 'wait')
  if (!/\.md$/i.test(opts.out)) throw Error('Choose a Markdown path ending in .md.')
  const html = opts.out.replace(/\.md$/i, '.proof.html')
  for (const file of opts.proof ? [opts.out, html] : [opts.out]) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat && (!opts.force || !stat.isFile())) throw Error(file + ' exists. Choose -o another.md or use --force for regular files.')
  }
  console.log('Measuring ' + (url?.hostname || 'the offline demo') + ' at ' + width + 'px…')
  const page = await scan(url, { ...opts, width, wait })
  const tokens = summarize(page.rows)
  if (!tokens.length) throw Error('No supported tokens found.')
  if (page.truncated) console.warn('Large page. Sample limited to 6,000 nodes and 8,000px.')
  if (!tokens.some(t => t.group === 'typography')) console.warn('No text styles found. Check for a loading screen or try --wait 2000.')
  if (opts.ai) {
    if (!process.env.OPENAI_API_KEY) console.warn('OPENAI_API_KEY missing. Using local names.')
    else {
      try { console.log('AI renamed ' + await rename(tokens, process.env.OPENAI_API_KEY) + ' tokens.') }
      catch { console.warn('AI naming unavailable. Using local names.') }
    }
  }
  const md = markdown(page, tokens)
  const inspector = opts.proof && proof(page, tokens, md)
  fs.mkdirSync(path.dirname(opts.out), { recursive: true })
  const write = (file, text) => fs.writeFileSync(file, text, { flag: opts.force ? 'w' : 'wx' })
  write(opts.out, md)
  console.log(tokens.length + ' tokens → ' + path.resolve(opts.out))
  if (inspector) {
    write(html, inspector)
    console.log('Open ' + path.resolve(html) + ' to inspect matches. It contains a screenshot.')
  }
}

main().catch(error => { console.error('Stylepin: ' + error.message); process.exitCode = 1 })
