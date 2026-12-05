// Проходимость Signal Run без терминала: кадры перехватываются, ответ
// выбирается по тому, что игра реально нарисовала.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taskArrow, taskMemory, taskType, taskBeacon, taskDigest, taskPulse, SCREENS, Run } from '../signal-run.mjs'

const ARROW = { '↑': 'up', '↓': 'down', '→': 'right', '←': 'left' }
const strip = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

let captured = ''
let memory = []
let memIndex = 0

function observe(chunk) {
  const text = chunk.toString()
  const cut = text.lastIndexOf('\x1b[2J')
  if (cut >= 0) captured = text.slice(cut)
  else captured += text
  const body = strip(captured)
  if (/Смотри внимательно/.test(body)) { memory = []; memIndex = 0 }
  const glyph = body.match(/^\s{2,}([↑↓←→])\s*$/m)
  if (glyph) memory.push(ARROW[glyph[1]])
}

function answer() {
  const text = strip(captured)
  const prompt = text.match(/Повтори:([^\n]*)/)
  if (prompt) {
    if (memIndex < memory.length) {
      const key = memory[memIndex]
      memIndex += 1
      return key
    }
    return null
  }
  const arrow = text.match(/Направление:\s*([↑↓←→])/)
  if (arrow) return ARROW[arrow[1]]
  const tokens = [...text.matchAll(/^\s*>\s*([0-9a-f]*)_?\s*$/gm)]
  if (tokens.length >= 2) {
    const token = tokens[0][1]
    const typed = tokens[1][1]
    if (typed.length < token.length) return token[typed.length]
  }
  const left = text.match(/было:\s*([0-9a-f]{6,})/)
  const right = text.match(/стало:\s*([0-9a-f]{6,})/)
  if (left && right) {
    for (let i = 0; i < left[1].length; i += 1) if (left[1][i] !== right[1][i]) return right[1][i]
  }
  if (/api\.underworld\.dev/.test(text) && /резолвится/.test(text)) return 'enter'
  if (/○●○/.test(text)) return ' '
  if (/● ПУЛЬС/.test(text)) return 'up'
  return null
}

function makeBoard() {
  return {
    async wait() { await new Promise((r) => setTimeout(r, 1)) },
    async next() {
      const until = Date.now() + 4000
      while (Date.now() < until) {
        const key = answer()
        if (key) return { key, at: Date.now() }
        await new Promise((r) => setTimeout(r, 1))
      }
      return null
    }
  }
}

const originalWrite = process.stdout.write.bind(process.stdout)
process.stdout.write = (chunk, ...rest) => {
  if (typeof chunk === 'string' && chunk.includes('\x1b[')) { observe(chunk); return true }
  return originalWrite(chunk, ...rest)
}
process.on('exit', () => { process.stdout.write = originalWrite })

test('примитивы отвечаются до конца', async () => {
  const run = new Run()
  assert.equal(await taskArrow(makeBoard(), run, { direction: 'left', timeout: 4000 }), true)
  assert.equal(await taskMemory(makeBoard(), run, { length: 3, showMs: 40, timeout: 3000 }), true)
  assert.equal(await taskType(makeBoard(), run, { token: 'a1b2c3', timeout: 4000 }), true)
  assert.equal(await taskBeacon(makeBoard(), run, { rounds: 2, travel: 260 }), true)
  assert.equal(await taskDigest(makeBoard(), run, { timeout: 4000 }), true)
  assert.equal(await taskPulse(makeBoard(), run, { period: 400, window: 200 }), true)
  assert.ok(run.correct >= 9, 'верных действий: ' + run.correct)
})

test('все девять экранов проходятся', async () => {
  for (const screen of SCREENS) {
    memory = []; memIndex = 0; captured = ''
    const run = new Run()
    const started = Date.now()
    const passed = await screen.play(makeBoard(), run)
    assert.equal(passed, true, 'экран ' + screen.id + ' не пройден')
    assert.ok(Date.now() - started < 30000, 'экран ' + screen.id + ' слишком медленный')
  }
})