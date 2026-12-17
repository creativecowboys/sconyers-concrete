import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanCode, formatPhone, normalizePhone } from '../lib/admin/phone.ts'

test('US numbers in any format become 1 plus ten digits', () => {
  assert.equal(normalizePhone('(770) 555-1234'), '17705551234')
  assert.equal(normalizePhone('770.555.1234'), '17705551234')
  assert.equal(normalizePhone('+1 770 555 1234'), '17705551234')
  assert.equal(normalizePhone('1-770-555-1234'), '17705551234')
})

test('too short or junk is not a phone number', () => {
  assert.equal(normalizePhone('555-1234'), '')
  assert.equal(normalizePhone(''), '')
  assert.equal(normalizePhone(null), '')
  assert.equal(normalizePhone('23456789012'), '')
})

test('display and codes', () => {
  assert.equal(formatPhone('17705551234'), '(770) 555-1234')
  assert.equal(cleanCode(' 123 456 '), '123456')
  assert.equal(cleanCode('12345'), '')
})
