#!/usr/bin/env node
// Signal Run — мини-игра профиля RainShinay.
// Девять экранов, три жизни, один рейд. Ничего не скачивает и не отправляет:
// весь рейд живёт в памяти процесса. Node 18+, Windows/Linux/macOS.

import readline from 'node:readline'

const ESC = '\x1b['
const CLEAR = ESC + '2J' + ESC + 'H'
const HIDE = ESC + '?25l'
const SHOW = ESC + '?25h'
const RESET = ESC + '0m'
const DIM = ESC + '2m'
const BOLD = ESC + '1m'
const RED = ESC + '31m'
const GREEN = ESC + '32m'
const YELLOW = ESC + '33m'
const CYAN = ESC + '36m'

const ARROWS = { up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D' }
const ARROW_NAMES = { '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left' }
const GLYPH = { up: '↑', down: '↓', left: '←', right: '→' }
const HEX = '0123456789abcdef'

const rand = (n) => Math.floor(Math.random() * n)
const pick = (list) => list[rand(list.length)]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

// ---- Экран -------------------------------------------------------------

function createScreen() {
  return { lines: [], out: '' }
}

function frame(screen, title, body, footer) {
  const width = Math.min(process.stdout.columns || 72, 72)
  const rule = '─'.repeat(width)
  const out = [CLEAR, RESET + BOLD + '  ' + title + RESET, DIM + '  ' + rule + RESET]
  for (const line of body) out.push('  ' + line)
  out.push(DIM + '  ' + rule + RESET)
  for (const line of footer) out.push('  ' + DIM + line + RESET)
  process.stdout.write(out.join('\n') + '\n')
}

function bar(value, width = 24) {
  const filled = clamp(Math.round(value * width), 0, width)
  return '[' + '█'.repeat(filled) + DIM + '░'.repeat(width - filled) + RESET + ']'
}

// ---- Ввод --------------------------------------------------------------

class Keyboard {
  constructor() {
    this.queue = []
    this.waiters = []
    this.closed = false
    this.onData = (chunk) => {
      const text = chunk.toString('utf8')
      if (text === '\u0003') return this.quit()
      if (text === '\u001b') return this.push({ key: 'escape', raw: text })
      if (ARROW_NAMES[text]) return this.push({ key: ARROW_NAMES[text], raw: text })
      for (const ch of text) this.push({ key: ch.toLowerCase(), raw: ch })
    }
    process.stdin.setRawMode?.(true)
    process.stdin.resume()
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', this.onData)
    this.timer = setInterval(() => this.flushTimeouts(), 25)
  }

  push(event) {
    event.at = Date.now()
    const waiter = this.waiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.resolve(event)
    } else {
      this.queue.push(event)
    }
  }

  flushTimeouts() {
    const now = Date.now()
    for (const waiter of [...this.waiters]) {
      if (waiter.deadline && now >= waiter.deadline) {
        this.waiters.splice(this.waiters.indexOf(waiter), 1)
        clearTimeout(waiter.timer)
        waiter.resolve(null)
      }
    }
  }

  next(deadline) {
    const queued = this.queue.shift()
    if (queued) return Promise.resolve(queued)
    return new Promise((resolve) => {
      const waiter = { resolve, deadline, timer: null }
      if (deadline) {
        waiter.timer = setTimeout(() => {
          const at = this.waiters.indexOf(waiter)
          if (at >= 0) this.waiters.splice(at, 1)
          resolve(null)
        }, Math.max(0, deadline - Date.now()))
      }
      this.waiters.push(waiter)
    })
  }

  async wait(ms) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const left = end - Date.now()
      const event = await this.next(end)
      if (event && event.key === 'escape') throw new Quit()
      if (!event) return
      await sleep(Math.min(left, 10))
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    process.stdin.off('data', this.onData)
    process.stdin.setRawMode?.(false)
    process.stdin.pause()
    process.stdout.write(SHOW)
  }

  quit() {
    this.close()
    process.stdout.write(CLEAR + RESET + 'Рейд прерван.\n')
    process.exit(0)
  }
}

class Quit extends Error {}

export class Run {
  constructor() {
    this.lives = 3
    this.deaths = []
    this.correct = 0
    this.wrong = 0
    this.startedAt = Date.now()
    this.board = null
  }

  get accuracy() {
    const total = this.correct + this.wrong
    return total ? this.correct / total : 0
  }
}

// ---- Примитивы ---------------------------------------------------------

export async function taskArrow(board, run, options = {}) {
  const timeout = options.timeout ?? 1200
  const direction = options.direction || pick(Object.keys(GLYPH))
  const startedAt = Date.now()
  let done = false
  const render = () => {
    const left = Math.max(0, timeout - (Date.now() - startedAt)) / timeout
    frame(board, options.title || 'СИГНАЛ', [
      '',
      '   Направление:  ' + BOLD + CYAN + GLYPH[direction] + RESET,
      '   Время:        ' + bar(left),
      '',
      DIM + '   Стрелка должна совпасть с направлением пакета.' + RESET
    ], ['Esc — выйти'])
  }
  render()
  const ticker = setInterval(render, 60)
  const event = await board.next(startedAt + timeout)
  clearInterval(ticker)
  if (event && event.key === 'escape') throw new Quit()
  if (!event) { run.wrong += 1; return false }
  if (event.key === direction) { run.correct += 1; await flash(board, 'пакет прошёл', GREEN); return true }
  run.wrong += 1
  await flash(board, 'пакет потерян', RED)
  return false
}

async function flash(board, text, color = GREEN) {
  frame(board, 'СИГНАЛ', ['', '   ' + color + BOLD + text + RESET, ''], [])
  await sleep(260)
}

export async function taskMemory(board, run, options = {}) {
  const length = options.length ?? 4
  const showMs = options.showMs ?? 520
  const sequence = Array.from({ length }, () => pick(['up', 'down', 'left', 'right']))
  frame(board, options.title || 'ЭХО-КАМЕРА', ['', '   Смотри внимательно…', ''], ['Esc — выйти'])
  await sleep(420)
  for (const step of sequence) {
    frame(board, options.title || 'ЭХО-КАМЕРА', ['', '   ' + BOLD + CYAN + GLYPH[step] + RESET, ''], [])
    await sleep(showMs)
    frame(board, options.title || 'ЭХО-КАМЕРА', ['', '   ' + DIM + '·' + RESET, ''], [])
    await sleep(Math.max(90, showMs * 0.35))
  }
  for (let index = 0; index < sequence.length; index += 1) {
    const step = sequence[index]
    frame(board, options.title || 'ЭХО-КАМЕРА', ['', '   Повтори: ' + sequence.map((s, i) => (i < index ? GREEN + GLYPH[s] + RESET : i === index ? CYAN + BOLD + GLYPH[s] + RESET : DIM + GLYPH[s] + RESET)).join(' '), ''], [])
    const event = await board.next(Date.now() + (options.timeout ?? 2000))
    if (event && event.key === 'escape') throw new Quit()
    if (!event) { run.wrong += 1; await flash(board, 'сигнал истёк', RED); return false }
    if (event.key !== step) { run.wrong += 1; await flash(board, 'обратная петля сорвана', RED); return false }
    run.correct += 1
  }
  await flash(board, 'эхо совпало', GREEN)
  return true
}

export async function taskType(board, run, options = {}) {
  const token = options.token || randomToken(4 + rand(3))
  let typed = ''
  const timeout = options.timeout ?? 5000
  const startedAt = Date.now()
  const render = () => {
    const left = clamp(1 - (Date.now() - startedAt) / timeout, 0, 1)
    frame(board, options.title || 'ЛОГИ', [
      '',
      '   ' + DIM + '>' + RESET + ' ' + BOLD + token + RESET,
      '   ' + DIM + '>' + RESET + ' ' + typed + RED + (typed.length < token.length ? '_' : '') + RESET,
      '   ' + bar(left),
      '',
      DIM + '   Печатайте без ошибок.' + RESET
    ], ['Esc — выйти'])
  }
  render()
  while (typed.length < token.length) {
    const event = await board.next(startedAt + timeout)
    if (event && event.key === 'escape') throw new Quit()
    if (!event) { run.wrong += 1; await flash(board, 'строка обрезана по таймауту', RED); return false }
    if (event.key.length !== 1) { run.wrong += 1; await flash(board, 'посторонняя команда', RED); return false }
    if (event.key !== token[typed.length]) { run.wrong += 1; await flash(board, 'опечатка в логе', RED); return false }
    typed += event.key
    run.correct += 1
    render()
  }
  await flash(board, 'команда принята', GREEN)
  return true
}

function randomToken(length) {
  let out = ''
  for (let i = 0; i < length; i += 1) out += HEX[rand(HEX.length)]
  return out
}

export async function taskBeacon(board, run, options = {}) {
  const rounds = options.rounds ?? 3
  const travel = options.travel ?? 900
  let hits = 0
  for (let round = 0; round < rounds; round += 1) {
    const startedAt = Date.now()
    let answered = false
    const render = () => {
      const progress = clamp((Date.now() - startedAt) / travel, 0, 1)
      const slot = progress < 0.34 ? 0 : progress < 0.67 ? 1 : 2
      const beam = ['●○○', '○●○', '○○●'][slot]
      frame(board, 'МАЯК', [
        '',
        '   ' + (slot === 1 ? GREEN + BOLD : DIM) + beam + RESET,
        '   нажмите ПРОБЕЛ, когда маяк в центре',
        '',
        '   кругов: ' + hits + ' / ' + rounds
      ], ['Esc — выйти'])
    }
    render()
    const ticker = setInterval(render, 30)
    while (!answered) {
      const event = await board.next(startedAt + travel + 220)
      if (event && event.key === 'escape') throw new Quit()
      if (!event) break
      answered = true
      clearInterval(ticker)
      const progress = (Date.now() - startedAt) / travel
      if (progress >= 0.34 && progress <= 0.67) {
        hits += 1
        run.correct += 1
        await flash(board, 'маяк пойман', GREEN)
      } else {
        run.wrong += 1
        await flash(board, progress < 0.34 ? 'слишком рано' : 'слишком поздно', RED)
        return false
      }
    }
    clearInterval(ticker)
    if (!answered) { run.wrong += 1; return false }
  }
  return hits === rounds
}

export async function taskDigest(board, run, options = {}) {
  const length = 12
  const left = randomToken(length)
  let right = left
  const index = rand(length)
  let replacement = HEX[rand(HEX.length)]
  while (replacement === left[index]) replacement = HEX[rand(HEX.length)]
  right = left.slice(0, index) + replacement + left.slice(index + 1)
  const timeout = options.timeout ?? 3200
  const startedAt = Date.now()
  const show = () => {
    const mark = (text) => text.split('').map((ch, i) => (i === index && Date.now() - startedAt > timeout * 0.6 ? RED + BOLD + ch + RESET : ch)).join('')
    frame(board, 'ХЕШ', [
      '',
      '   было:   ' + DIM + left + RESET,
      '   стало:  ' + mark(right),
      '',
      '   ' + bar(clamp(1 - (Date.now() - startedAt) / timeout, 0, 1)),
      '',
      DIM + '   Введите символ, который отличается.' + RESET
    ], ['Esc — выйти'])
  }
  show()
  const ticker = setInterval(show, 80)
  const event = await board.next(startedAt + timeout)
  clearInterval(ticker)
  if (event && event.key === 'escape') throw new Quit()
  if (!event) { run.wrong += 1; await flash(board, 'целостность не подтверждена', RED); return false }
  if (event.key === replacement) { run.correct += 1; await flash(board, 'хеш сходится', GREEN); return true }
  run.wrong += 1
  await flash(board, 'подмена не найдена', RED)
  return false
}

export async function taskPulse(board, run, options = {}) {
  const period = options.period ?? 1600
  const windowMs = options.window ?? 420
  const startedAt = Date.now()
  const render = () => {
    const phase = (Date.now() - startedAt) % period
    const inWindow = phase < windowMs
    frame(board, 'ПУЛЬС', [
      '',
      '   ' + (inWindow ? GREEN + BOLD + '● ПУЛЬС' : DIM + '○ ждать') + RESET,
      '',
      DIM + '   Нажмите ↑ внутри окна, иначе туннель уснёт.' + RESET
    ], ['Esc — выйти'])
  }
  render()
  const ticker = setInterval(render, 40)
  while (true) {
    const event = await board.next(Date.now() + 2200)
    if (event && event.key === 'escape') throw new Quit()
    if (event && event.key === 'up') {
      const phase = (Date.now() - startedAt) % period
      clearInterval(ticker)
      if (phase < windowMs) { run.correct += 1; await flash(board, 'пульс удержан', GREEN); return true }
      run.wrong += 1; await flash(board, 'пульс вне окна', RED); return false
    }
    if (!event) { clearInterval(ticker); run.wrong += 1; return false }
    if (event.key !== 'up') { clearInterval(ticker); run.wrong += 1; await flash(board, 'не та клавиша', RED); return false }
  }
}

// ---- Экраны ------------------------------------------------------------

export const SCREENS = [
  {
    id: 1, title: '01 · ВХОД',
    hint: ['Сигнал идёт от клиента к серверу.', 'Направление подсвечено — жмите стрелку.', 'Обрыв или таймаут — экран заново.'],
    async play(board, run) {
      for (let i = 0; i < 5; i += 1) {
        const ok = await taskArrow(board, run, { title: '01 · ВХОД · узел ' + (i + 1) + ' из 5', timeout: 1300 })
        if (!ok) return false
        await board.wait(120)
      }
      return true
    }
  },
  {
    id: 2, title: '02 · МАСКИРОВКА',
    hint: ['Пакет меняет адрес на каждом узле.', 'Повторите цепочку три раза.', 'Порядок важен: ошибка — экран заново.'],
    async play(board, run) {
      for (let round = 0; round < 3; round += 1) {
        const ok = await taskMemory(board, run, { title: '02 · МАСКИРОВКА · цепочка ' + (round + 1) + ' из 3', length: 3, showMs: 460, timeout: 1800 })
        if (!ok) return false
        await board.wait(120)
      }
      return true
    }
  },
  {
    id: 3, title: '03 · HOSTS',
    hint: ['Домен подсвечивается на мгновение.', 'Жмите Enter, пока он активен.', 'Пропуск — запрос уйдёт не туда.'],
    async play(board, run) {
      for (let i = 0; i < 6; i += 1) {
        const timeout = Math.max(700, 1500 - i * 120)
        const startedAt = Date.now()
        let answered = false
        const ticker = setInterval(() => {
          const live = Date.now() - startedAt < timeout * 0.7
          frame(board, '03 · HOSTS', [
            '',
            '   ' + (live ? GREEN + BOLD + 'api.underworld.dev' : DIM + 'api.underworld.dev' + RESET),
            '   ' + (live ? 'резолвится…' : 'молчит'),
            '',
            '   доменов: ' + i + ' / 6',
            '',
            DIM + '   Enter — пока домен живой.' + RESET
          ], ['Esc — выйти'])
        }, 40)
        const event = await board.next(startedAt + timeout)
        clearInterval(ticker)
        answered = Boolean(event)
        if (event && event.key === 'escape') throw new Quit()
        const inTime = answered && Date.now() - startedAt <= timeout * 0.7
        if (!inTime) { run.wrong += 1; await flash(board, 'домен ушёл в никуда', RED); return false }
        run.correct += 1
        await flash(board, 'запись найдена', GREEN)
      }
      return true
    }
  },
  {
    id: 4, title: '04 · ЭХО-КАМЕРА',
    hint: ['Сигналы показываются мельком.', 'Повторите всю последовательность.', 'Длина растёт на каждом круге.'],
    async play(board, run) {
      for (let round = 0; round < 3; round += 1) {
        const ok = await taskMemory(board, run, { title: '04 · ЭХО-КАМЕРА · круг ' + (round + 1) + ' из 3', length: 4 + round, showMs: 460, timeout: 1900 })
        if (!ok) return false
      }
      return true
    }
  },
  {
    id: 5, title: '05 · ЛОГИ',
    hint: ['Команда появляется целиком.', 'Печатайте символ в символ.', 'Опечатка — экран заново.'],
    async play(board, run) {
      for (let i = 0; i < 2; i += 1) {
        const ok = await taskType(board, run, { title: '05 · ЛОГИ · строка ' + (i + 1) + ' из 2', token: randomToken(5 + i), timeout: 6500 })
        if (!ok) return false
        await board.wait(120)
      }
      return true
    }
  },
  {
    id: 6, title: '06 · МАЯК',
    hint: ['Маяк проходит три позиции.', 'Пробел — ровно в центре.', 'Рано и поздно считаются ошибкой.'],
    async play(board, run) {
      const ok = await taskBeacon(board, run, { rounds: 3, travel: 950 })
      return ok
    }
  },
  {
    id: 7, title: '07 · МЕШАННЫЙ ТРАФИК',
    hint: ['Правила разных экранов вперемешку.', 'Смотрите, чего ждёт текущий кадр.', 'Одна ошибка — экран заново.'],
    async play(board, run) {
      const plan = ['arrow', 'beacon', 'memory', 'pulse', 'arrow', 'beacon']
      for (let i = 0; i < plan.length; i += 1) {
        const kind = plan[i]
        const title = '07 · МЕШАННЫЙ ТРАФИК · ' + (i + 1) + ' из ' + plan.length
        let ok = false
        if (kind === 'arrow') ok = await taskArrow(board, run, { title, timeout: 1100 })
        else if (kind === 'memory') ok = await taskMemory(board, run, { title, length: 3, showMs: 420, timeout: 1700 })
        else if (kind === 'beacon') ok = await taskBeacon(board, run, { rounds: 1, travel: 900 })
        else ok = await taskPulse(board, run, { period: 1500, window: 430 })
        if (!ok) return false
      }
      return true
    }
  },
  {
    id: 8, title: '08 · ХЕШ',
    hint: ['Два хеша почти одинаковы.', 'Найдите отличающийся символ.', 'Введите его одну клавишу.'],
    async play(board, run) {
      for (let i = 0; i < 2; i += 1) {
        const ok = await taskDigest(board, run, { timeout: i === 0 ? 3400 : 2600 })
        if (!ok) return false
      }
      return true
    }
  },
  {
    id: 9, title: '09 · ТИШИНА',
    hint: ['Всё, что было раньше, плюс пульс.', 'Сети нельзя верить до конца.', 'Доживите до конца экрана.'],
    async play(board, run) {
      const plan = ['pulse', 'arrow', 'memory', 'beacon', 'digest', 'arrow', 'pulse']
      for (let i = 0; i < plan.length; i += 1) {
        const kind = plan[i]
        const title = '09 · ТИШИНА · ' + (i + 1) + ' из ' + plan.length
        let ok = false
        if (kind === 'pulse') ok = await taskPulse(board, run, { period: 1400, window: 380 })
        else if (kind === 'arrow') ok = await taskArrow(board, run, { title, timeout: 1000 })
        else if (kind === 'memory') ok = await taskMemory(board, run, { title, length: 4, showMs: 400, timeout: 1600 })
        else if (kind === 'beacon') ok = await taskBeacon(board, run, { rounds: 2, travel: 850 })
        else ok = await taskDigest(board, run, { timeout: 2400 })
        if (!ok) return false
      }
      return true
    }
  }
]

// ---- Запуск ------------------------------------------------------------

function titleCard() {
  const art = [
    '   ▄▄▄ ▄  ▄ ▄▄▄ ▄▄▄ ▄▄  ▄▄▄ ▄  ▄ ▄▄▄ ▄▄▄ ▄▄  ',
    '   ▄▄▄ ██▄█ █ █ █▄▄ █▄▄ █ █ █▄▄█ █▄▄ █▄█ █▄▄ ',
    '   ▄▄▄ █  █ █▄█ █▄▄ █  █ █ █ █  █ █▄▄ █ █ █▄▄ '
  ]
  const lines = ['', ...art.map((line) => CYAN + line + RESET), '', BOLD + '   Signal Run · девять экранов, три жизни' + RESET, '']
  lines.push('   ' + DIM + 'Стрелки, Enter, буквы и пробел. Esc — выйти.' + RESET)
  lines.push('   ' + DIM + 'Рейд никуда не отправляется: всё считается локально.' + RESET)
  lines.push('')
  process.stdout.write(CLEAR + lines.join('\n') + '\n')
}

export function createBoard() {
  return new Keyboard()
}

export async function main() {
  const board = new Keyboard()
  const run = new Run()
  board.run = run
  process.stdout.write(HIDE)
  try {
    titleCard()
    await board.wait(1400)
    for (const screen of SCREENS) {
      const passed = await playScreen(board, run, screen)
      if (!passed) {
        run.lives -= 1
        run.deaths.push(screen.id)
        if (run.lives <= 0) return finish(board, run, false)
        frame(board, 'ОБРЫВ', [
          '',
          '   ' + RED + BOLD + 'связь потеряна на экране ' + screen.id + RESET,
          '   осталось жизней: ' + run.lives,
          '',
          DIM + '   Экран начнётся заново.' + RESET
        ], [])
        await board.wait(900)
        const retry = await playScreen(board, run, screen)
        if (!retry) {
          run.lives -= 1
          run.deaths.push(screen.id)
          if (run.lives <= 0) return finish(board, run, false)
        }
      }
    }
    return finish(board, run, true)
  } catch (error) {
    if (error instanceof Quit) return void 0
    board.close()
    throw error
  } finally {
    board.close()
  }
}

async function playScreen(board, run, screen) {
  frame(board, screen.title, [
    '',
    ...screen.hint.map((line) => '   ' + line),
    '',
    DIM + '   Enter — начать, Esc — выйти.' + RESET
  ], [])
  while (true) {
    const event = await board.next(0)
    if (event && event.key === 'escape') throw new Quit()
    if (event && (event.key === 'enter' || event.key === '\r' || event.key === '\n')) break
  }
  return screen.play(board, run)
}

function finish(board, run, survived) {
  const seconds = ((Date.now() - run.startedAt) / 1000).toFixed(1)
  const accuracy = Math.round(run.accuracy * 100)
  const verdict = survived
    ? GREEN + BOLD + 'сеть осталась под контролем' + RESET
    : RED + BOLD + 'связь потеряна' + RESET
  const lost = run.deaths.length ? run.deaths.join(', ') : '—'
  frame(board, survived ? 'РЕЙД ПРОЙДЕН' : 'РЕЙД ОКОНЧЕН', [
    '',
    '   ' + verdict,
    '',
    '   время:        ' + seconds + ' с',
    '   точность:     ' + accuracy + '% (' + run.correct + ' верно, ' + run.wrong + ' ошибок)',
    '   жизни:        ' + Math.max(0, run.lives) + ' из 3',
    '   обрывы:       экраны ' + lost,
    '',
    DIM + '   Enter — ещё рейд, Esc — выйти.' + RESET
  ], [])
  return new Promise((resolve) => {
    const step = async () => {
      const event = await board.next(0)
      if (!event) return setTimeout(step, 40)
      if (event.key === 'escape') { board.close(); return resolve(void 0) }
      if (event.key === 'enter' || event.key === '\r' || event.key === '\n') {
        board.close()
        return resolve(main())
      }
      return setTimeout(step, 40)
    }
    step()
  })
}

const invokedDirectly = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())
if (invokedDirectly) {
  main().catch((error) => {
    process.stdout.write(SHOW)
    console.error(error)
    process.exit(1)
  })
}