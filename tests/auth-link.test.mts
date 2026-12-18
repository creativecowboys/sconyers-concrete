import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTokenHash, confirmPath, emailLinkType, safeNext } from '../lib/admin/auth-link.ts'

test('safeNext keeps admin paths and refuses anything else', () => {
  assert.equal(safeNext('/admin/jobs'), '/admin/jobs')
  assert.equal(safeNext('https://evil.example'), '/admin')
  assert.equal(safeNext('//evil.example'), '/admin')
  assert.equal(safeNext(null), '/admin')
})

test('emailLinkType only accepts known email types', () => {
  assert.equal(emailLinkType('email'), 'email')
  assert.equal(emailLinkType('magiclink'), 'magiclink')
  assert.equal(emailLinkType('sms'), null)
  assert.equal(emailLinkType(undefined), null)
})

test('cleanTokenHash refuses odd characters', () => {
  assert.equal(cleanTokenHash('pkce_abc123DEF-_x'), 'pkce_abc123DEF-_x')
  assert.equal(cleanTokenHash('abc"><script>'), '')
  assert.equal(cleanTokenHash('short'), '')
})

test('confirmPath builds the button page address', () => {
  assert.equal(confirmPath('abcdefgh12', 'email', '/admin'), '/admin/auth/confirm?token_hash=abcdefgh12&type=email')
  assert.equal(
    confirmPath('abcdefgh12', 'email', '/admin/jobs'),
    '/admin/auth/confirm?token_hash=abcdefgh12&type=email&next=%2Fadmin%2Fjobs'
  )
})
