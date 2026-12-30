const fs = require('node:fs')
const path = require('node:path')

function proof(page, tokens, markdown) {
  const template = fs.readFileSync(path.join(__dirname, 'viewer.html'), 'utf8')
  const { host, width, height, shot } = page
  const data = JSON.stringify({ host, width, height, tokens, markdown, jpeg: shot.toString('base64') })
  return template.replace('/*DATA*/', () => data.replace(/</g, '\\u003c'))
}

module.exports = { proof }
