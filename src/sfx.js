// ── 효과음 (2026-11-21) ──
// Web Audio 로 재생한다. 짧은 소리를 자주 겹쳐 내도 끊기거나 늦지 않게, 받아서 미리 풀어 둔다.
// 소리 파일: public/sfx/<이름>.ogg — 이걸 못 푸는 브라우저면 같은 이름의 .mp3. 출처·라이선스는 public/credits.html
// 브라우저는 사용자가 화면을 한 번 누르기 전에는 소리를 못 낸다 → 첫 터치에서 오디오를 연다(unlock).
const NAMES = ['hit1', 'hit2', 'hit3', 'crit', 'kill', 'hurt', 'pickup',
  'sk_slash', 'sk_blunt', 'sk_rock', 'sk_thunder', 'sk_wind', 'sk_fire', 'sk_roar', 'sk_storm',
  'upgrade', 'levelup', 'evolve', 'gacha', 'reveal', 'reveal_high', 'reward', 'chest',
  'boss_warn', 'boss_win', 'defeat', 'tap', 'error']
// 같은 소리를 다시 낼 때까지 최소 간격(초). 연타·연속 처치·전리품이 한꺼번에 쏟아질 때 소리가 뭉개지지 않게
const GAP = { hit: 0.05, crit: 0.06, kill: 0.07, hurt: 0.15, pickup: 0.08, upgrade: 0.06, error: 0.2, tap: 0.05 }
const GAP_DEF = 0.03
const MAX_VOICES = 16                   // 동시에 나는 소리 상한
// 버튼을 눌러서 나는 소리 — 이게 났으면 그 버튼의 기본 '딸깍'(tap)은 내지 않는다
const UI_NAMES = new Set(['upgrade', 'error', 'gacha', 'reward', 'chest', 'evolve'])
const KEY = 'paleoSfx'                  // '0' = 끔

let on = (() => { try { return localStorage.getItem(KEY) !== '0' } catch { return true } })()
let ctx = null, master = null, voices = 0, hitN = 0, uiN = 0
const raw = {}                          // 이름 → Promise<ArrayBuffer|null> (받기만, 푸는 건 오디오를 연 뒤)
const buf = {}                          // 이름 → AudioBuffer
const last = {}                         // 이름 → 마지막으로 낸 시각(ctx 시간)

const get = (n, ext) => fetch(`/sfx/${n}.${ext}`).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
function fetchAll() { for (const n of NAMES) if (!raw[n]) raw[n] = get(n, 'ogg') }
function decode(c, ab) { return new Promise(res => { try { const p = c.decodeAudioData(ab, res, () => res(null)); if (p && p.catch) p.catch(() => res(null)) } catch { res(null) } }) }
async function decodeAll() {
  for (const n of NAMES) {
    if (buf[n]) continue
    let ab = await raw[n]
    let b = ab ? await decode(ctx, ab) : null
    if (!b) { ab = await get(n, 'mp3'); b = ab ? await decode(ctx, ab) : null }   // ogg 를 못 푸는 브라우저
    if (b) buf[n] = b
  }
}
function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return
      ctx = new AC()
      master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination)
      fetchAll(); decodeAll()
    }
    if (ctx.state !== 'running' && on && !document.hidden) ctx.resume().catch(() => {})
  } catch {}
}

export function sfxIsOn() { return on }
export function setSfxOn(v) {
  on = !!v
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch {}
  if (on) unlock()
}
// 소리 내기. name: 위 NAMES 중 하나, 또는 'hit'(기본 타격 3종을 돌아가며)
export function sfx(name) {
  if (UI_NAMES.has(name)) uiN++
  if (!on || !ctx || ctx.state !== 'running') return
  const n = name === 'hit' ? 'hit' + (1 + (hitN++ % 3)) : name
  const b = buf[n]
  if (!b) return
  const t = ctx.currentTime
  if (last[name] != null && t - last[name] < (GAP[name] ?? GAP_DEF)) return
  if (voices >= MAX_VOICES) return
  last[name] = t
  try {
    const s = ctx.createBufferSource()
    s.buffer = b; s.connect(master); voices++
    s.onended = () => { voices--; try { s.disconnect() } catch {} }
    s.start()
  } catch {}
}

if (typeof window !== 'undefined') {
  // 첫 화면 그림을 먼저 받게 조금 늦게 소리 파일을 받아 둔다(전부 합쳐 약 0.4MB)
  const early = () => setTimeout(fetchAll, 800)
  if (document.readyState === 'complete') early(); else window.addEventListener('load', early, { once: true })
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, unlock, true)
  // 앱을 내리면 소리를 멈추고, 돌아오면 다시
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend().catch(() => {})
    else if (on) ctx.resume().catch(() => {})
  })
  // 버튼 기본 소리(tap): 그 버튼이 따로 소리(강화·소환·재화 부족 …)를 냈으면 내지 않는다.
  // 기준은 '누른 순간(pointerdown)'의 소리 수 — 누르는 순간 실행되는 버튼(능력치 강화 꾹 누르기)도, 손을 뗄 때(click) 실행되는 버튼도
  // 그 사이에 버튼 소리가 하나라도 났으면 tap 을 빼면 된다. click 처리기는 이 감시보다 늦게 돌므로 한 박자(setTimeout 0) 뒤에 본다
  let pdN = -1
  document.addEventListener('pointerdown', e => { pdN = (e.target && e.target.closest && e.target.closest('button')) ? uiN : -1 }, true)
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('button')
    const c = pdN >= 0 ? pdN : uiN
    pdN = -1
    if (!b || b.disabled) return
    setTimeout(() => { if (uiN === c) sfx('tap') }, 0)
  }, true)
}
