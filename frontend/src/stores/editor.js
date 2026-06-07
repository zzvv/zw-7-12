import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

const CLIPBOARD_MIME = 'application/x-datav-clipboard'
const CLIPBOARD_VERSION = 1
const PASTE_OFFSET_STEP = 24
const PASTE_OFFSET_MAX_ATTEMPTS = 50

function genId() {
  return 'w_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
}

function deepClone(obj) {
  if (obj === null || obj === undefined) return obj
  if (typeof obj !== 'object') return obj
  if (obj instanceof Date) return new Date(obj.getTime())
  if (obj instanceof RegExp) return new RegExp(obj.source, obj.flags)
  if (Array.isArray(obj)) {
    const arr = []
    for (let i = 0; i < obj.length; i++) arr.push(deepClone(obj[i]))
    return arr
  }
  const out = {}
  for (const key of Object.keys(obj)) {
    out[key] = deepClone(obj[key])
  }
  return out
}

function buildClipboardPayload(kind, data) {
  return JSON.stringify({
    __datav_clipboard__: true,
    version: CLIPBOARD_VERSION,
    kind,
    exportedAt: Date.now(),
    data
  })
}

function parseClipboardPayload(text) {
  try {
    const obj = JSON.parse(text)
    if (!obj || !obj.__datav_clipboard__) return null
    return obj
  } catch (e) {
    return null
  }
}

function rectsOverlap(a, b, padding = 4) {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  )
}

function anyOverlap(migratedList, existingList, dx, dy) {
  for (const m of migratedList) {
    const mr = { x: m.x + dx, y: m.y + dy, width: m.width, height: m.height }
    for (const e of existingList) {
      if (rectsOverlap(mr, e)) return true
    }
  }
  return false
}

function findNonOverlapOffset(migratedList, existingList, baseDx, baseDy) {
  if (!existingList.length) return { dx: baseDx, dy: baseDy }
  let attempts = 0
  let dx = baseDx
  let dy = baseDy
  while (anyOverlap(migratedList, existingList, dx, dy) && attempts < PASTE_OFFSET_MAX_ATTEMPTS) {
    attempts++
    dx += PASTE_OFFSET_STEP
    dy += PASTE_OFFSET_STEP
  }
  return { dx, dy }
}

function migrateWidget(w, fromVersion) {
  if (!w || typeof w !== 'object') {
    return {
      id: genId(), type: 'rect', x: 50, y: 50, width: 100, height: 100,
      rotate: 0, zIndex: 0, visible: true, locked: false, props: {}
    }
  }
  const migrated = {
    id: genId(),
    type: typeof w.type === 'string' && w.type.length > 0 ? w.type : 'rect',
    x: typeof w.x === 'number' ? w.x : 50,
    y: typeof w.y === 'number' ? w.y : 50,
    width: typeof w.width === 'number' && w.width > 0 ? w.width : 100,
    height: typeof w.height === 'number' && w.height > 0 ? w.height : 100,
    rotate: typeof w.rotate === 'number' ? w.rotate : 0,
    zIndex: 0,
    visible: w.visible !== false,
    locked: w.locked === true,
    props: w.props && typeof w.props === 'object' ? deepClone(w.props) : {}
  }
  return migrated
}

export const useEditorStore = defineStore('editor', () => {
  const canvasWidth = ref(1920)
  const canvasHeight = ref(1080)
  const scale = ref(0.6)
  const widgets = ref([])
  const selectedIds = ref([])
  const history = ref([])
  const historyIndex = ref(-1)
  const pasteOffsetCounter = ref(0)

  const selectedWidgets = computed(() => widgets.value.filter(w => selectedIds.value.includes(w.id)))
  const maxZIndex = computed(() => widgets.value.length ? Math.max(...widgets.value.map(w => w.zIndex)) : 0)

  function snapshot() {
    if (historyIndex.value < history.value.length - 1) {
      history.value = history.value.slice(0, historyIndex.value + 1)
    }
    history.value.push(JSON.stringify(widgets.value))
    if (history.value.length > 50) history.value.shift()
    else historyIndex.value++
  }

  function addWidget(type, x, y, defaults = {}) {
    snapshot()
    const w = {
      id: genId(),
      type,
      x: x || 50,
      y: y || 50,
      width: defaults.width || 300,
      height: defaults.height || 200,
      rotate: 0,
      zIndex: maxZIndex.value + 1,
      visible: true,
      locked: false,
      props: { ...defaults.props }
    }
    widgets.value.push(w)
    selectedIds.value = [w.id]
    return w
  }

  function updateWidget(id, patch) {
    const w = widgets.value.find(i => i.id === id)
    if (!w) return
    if (patch.x !== undefined) w.x = patch.x
    if (patch.y !== undefined) w.y = patch.y
    if (patch.width !== undefined) w.width = patch.width
    if (patch.height !== undefined) w.height = patch.height
    if (patch.rotate !== undefined) w.rotate = patch.rotate
    if (patch.zIndex !== undefined) w.zIndex = patch.zIndex
    if (patch.visible !== undefined) w.visible = patch.visible
    if (patch.locked !== undefined) w.locked = patch.locked
    if (patch.props) w.props = { ...w.props, ...patch.props }
  }

  function removeWidget(id) {
    snapshot()
    widgets.value = widgets.value.filter(w => w.id !== id)
    selectedIds.value = selectedIds.value.filter(i => i !== id)
  }

  function selectWidget(id, multi = false) {
    if (multi) {
      if (selectedIds.value.includes(id)) {
        selectedIds.value = selectedIds.value.filter(i => i !== id)
      } else {
        selectedIds.value.push(id)
      }
    } else {
      selectedIds.value = id ? [id] : []
    }
  }

  function moveBy(dx, dy) {
    for (const id of selectedIds.value) {
      const w = widgets.value.find(i => i.id === id)
      if (w && !w.locked) {
        w.x += dx
        w.y += dy
      }
    }
  }

  function bringToFront(id) {
    const w = widgets.value.find(i => i.id === id)
    if (w) w.zIndex = maxZIndex.value + 1
  }

  function sendToBack(id) {
    const w = widgets.value.find(i => i.id === id)
    if (w) w.zIndex = 1
  }

  function undo() {
    if (historyIndex.value > 0) {
      historyIndex.value--
      widgets.value = JSON.parse(history.value[historyIndex.value])
      selectedIds.value = []
    }
  }

  function redo() {
    if (historyIndex.value < history.value.length - 1) {
      historyIndex.value++
      widgets.value = JSON.parse(history.value[historyIndex.value])
      selectedIds.value = []
    }
  }

  function exportJSON() {
    return JSON.stringify({ canvasWidth: canvasWidth.value, canvasHeight: canvasHeight.value, widgets: widgets.value }, null, 2)
  }

  function importJSON(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json
    if (data.canvasWidth) canvasWidth.value = data.canvasWidth
    if (data.canvasHeight) canvasHeight.value = data.canvasHeight
    widgets.value = data.widgets || []
    selectedIds.value = []
    snapshot()
  }

  function clearCanvas() {
    snapshot()
    widgets.value = []
    selectedIds.value = []
  }

  function copyWidgetsToClipboard() {
    const selected = selectedWidgets.value
    if (!selected.length) return Promise.resolve({ ok: false, reason: 'no-selection' })
    try {
      const widgetList = selected.map(w => ({
        type: w.type,
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        rotate: w.rotate,
        visible: w.visible,
        locked: w.locked,
        props: deepClone(w.props)
      }))
      const payload = buildClipboardPayload('widgets', widgetList)
      const doCopy = () => {
        try {
          fallbackCopy(payload)
          return true
        } catch (e) {
          return false
        }
      }
      if (navigator.clipboard && window.ClipboardItem) {
        return navigator.clipboard.write([
          new window.ClipboardItem({
            'text/plain': new Blob([payload], { type: 'text/plain' }),
            [CLIPBOARD_MIME]: new Blob([payload], { type: CLIPBOARD_MIME })
          })
        ]).then(() => ({ ok: true, count: widgetList.length })).catch(() => ({
          ok: doCopy(),
          count: widgetList.length,
          fallback: true
        }))
      }
      return Promise.resolve({ ok: doCopy(), count: widgetList.length, fallback: true })
    } catch (e) {
      return Promise.resolve({ ok: false, reason: 'copy-error', message: e.message })
    }
  }

  function copyPageToClipboard() {
    if (!widgets.value.length) return Promise.resolve({ ok: false, reason: 'empty-page' })
    try {
      const pageData = {
        canvasWidth: canvasWidth.value,
        canvasHeight: canvasHeight.value,
        widgets: widgets.value.map(w => ({
          type: w.type,
          x: w.x,
          y: w.y,
          width: w.width,
          height: w.height,
          rotate: w.rotate,
          visible: w.visible,
          locked: w.locked,
          props: deepClone(w.props)
        }))
      }
      const payload = buildClipboardPayload('page', pageData)
      const doCopy = () => {
        try {
          fallbackCopy(payload)
          return true
        } catch (e) {
          return false
        }
      }
      if (navigator.clipboard && window.ClipboardItem) {
        return navigator.clipboard.write([
          new window.ClipboardItem({
            'text/plain': new Blob([payload], { type: 'text/plain' }),
            [CLIPBOARD_MIME]: new Blob([payload], { type: CLIPBOARD_MIME })
          })
        ]).then(() => ({ ok: true, count: pageData.widgets.length })).catch(() => ({
          ok: doCopy(),
          count: pageData.widgets.length,
          fallback: true
        }))
      }
      return Promise.resolve({ ok: doCopy(), count: pageData.widgets.length, fallback: true })
    } catch (e) {
      return Promise.resolve({ ok: false, reason: 'copy-error', message: e.message })
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch (e) {}
    document.body.removeChild(ta)
  }

  async function readClipboardText() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        return await navigator.clipboard.readText()
      } catch (e) {}
    }
    return ''
  }

  async function pasteFromClipboard(targetX, targetY) {
    try {
      const text = await readClipboardText()
      if (!text || !text.length) return { ok: false, reason: 'clipboard-empty' }
      const payload = parseClipboardPayload(text)
      if (!payload) return { ok: false, reason: 'invalid-format' }
      if (payload.kind === 'widgets') {
        return pasteWidgets(payload.data, payload.version, targetX, targetY)
      } else if (payload.kind === 'page') {
        return pastePage(payload.data, payload.version, targetX, targetY)
      }
      return { ok: false, reason: 'unknown-kind', kind: payload.kind }
    } catch (e) {
      return { ok: false, reason: 'paste-error', message: e.message }
    }
  }

  function pasteWidgets(sourceList, fromVersion, targetX, targetY) {
    if (!Array.isArray(sourceList) || !sourceList.length) {
      return { ok: false, reason: 'empty-widgets' }
    }
    try {
      snapshot()
      const migrated = sourceList.map(w => migrateWidget(w, fromVersion)).filter(Boolean)
      if (!migrated.length) return { ok: false, reason: 'migrate-failed' }

      const existingRects = widgets.value.map(w => ({
        x: w.x, y: w.y, width: w.width, height: w.height
      }))

      let offsetX, offsetY
      if (typeof targetX === 'number' && typeof targetY === 'number') {
        const minX = Math.min(...migrated.map(w => w.x))
        const minY = Math.min(...migrated.map(w => w.y))
        const baseDx = targetX - minX
        const baseDy = targetY - minY
        const adjusted = findNonOverlapOffset(migrated, existingRects, baseDx, baseDy)
        offsetX = adjusted.dx
        offsetY = adjusted.dy
      } else {
        pasteOffsetCounter.value++
        const step = PASTE_OFFSET_STEP
        const baseDx = step * pasteOffsetCounter.value
        const baseDy = step * pasteOffsetCounter.value
        const adjusted = findNonOverlapOffset(migrated, existingRects, baseDx, baseDy)
        offsetX = adjusted.dx
        offsetY = adjusted.dy
      }

      let currentZ = maxZIndex.value
      const newIds = []
      for (const w of migrated) {
        w.x += offsetX
        w.y += offsetY
        currentZ++
        w.zIndex = currentZ
        widgets.value.push(w)
        newIds.push(w.id)
      }
      selectedIds.value = newIds
      return { ok: true, count: migrated.length, kind: 'widgets', offset: { dx: offsetX, dy: offsetY } }
    } catch (e) {
      return { ok: false, reason: 'paste-widgets-error', message: e.message }
    }
  }

  function pastePage(pageData, fromVersion, targetX, targetY) {
    if (!pageData || !Array.isArray(pageData.widgets)) {
      return { ok: false, reason: 'invalid-page' }
    }
    try {
      snapshot()
      const hadWidgets = widgets.value.length > 0
      if (pageData.canvasWidth) canvasWidth.value = pageData.canvasWidth
      if (pageData.canvasHeight) canvasHeight.value = pageData.canvasHeight
      const migrated = pageData.widgets.map(w => migrateWidget(w, fromVersion)).filter(Boolean)
      if (!migrated.length) return { ok: false, reason: 'migrate-failed' }

      const existingRects = widgets.value.map(w => ({
        x: w.x, y: w.y, width: w.width, height: w.height
      }))

      if (typeof targetX === 'number' && typeof targetY === 'number') {
        const minX = Math.min(...migrated.map(w => w.x))
        const minY = Math.min(...migrated.map(w => w.y))
        const baseDx = targetX - minX
        const baseDy = targetY - minY
        const adjusted = findNonOverlapOffset(migrated, existingRects, baseDx, baseDy)
        for (const w of migrated) {
          w.x += adjusted.dx
          w.y += adjusted.dy
        }
      } else if (hadWidgets) {
        pasteOffsetCounter.value++
        const step = PASTE_OFFSET_STEP
        const baseDx = step * pasteOffsetCounter.value
        const baseDy = step * pasteOffsetCounter.value
        const adjusted = findNonOverlapOffset(migrated, existingRects, baseDx, baseDy)
        for (const w of migrated) {
          w.x += adjusted.dx
          w.y += adjusted.dy
        }
      }

      let currentZ = maxZIndex.value
      const newIds = []
      for (const w of migrated) {
        currentZ++
        w.zIndex = currentZ
        widgets.value.push(w)
        newIds.push(w.id)
      }
      selectedIds.value = newIds
      if (!hadWidgets) pasteOffsetCounter.value = 0
      return { ok: true, count: migrated.length, kind: 'page', replacedCanvas: !hadWidgets }
    } catch (e) {
      return { ok: false, reason: 'paste-page-error', message: e.message }
    }
  }

  function duplicateSelected() {
    if (!selectedWidgets.value.length) return { ok: false, reason: 'no-selection' }
    try {
      snapshot()
      const sourceWidgets = selectedWidgets.value.map(w => deepClone(w))
      const migrated = sourceWidgets.map(w => migrateWidget(w, CLIPBOARD_VERSION)).filter(Boolean)
      if (!migrated.length) return { ok: false, reason: 'migrate-failed' }

      const existingRects = widgets.value.map(w => ({
        x: w.x, y: w.y, width: w.width, height: w.height
      }))

      pasteOffsetCounter.value++
      const step = PASTE_OFFSET_STEP
      const baseDx = step * pasteOffsetCounter.value
      const baseDy = step * pasteOffsetCounter.value
      const adjusted = findNonOverlapOffset(migrated, existingRects, baseDx, baseDy)

      let currentZ = maxZIndex.value
      const newIds = []
      for (let i = 0; i < migrated.length; i++) {
        const nw = migrated[i]
        const orig = selectedWidgets.value[i]
        nw.x = orig.x + adjusted.dx
        nw.y = orig.y + adjusted.dy
        currentZ++
        nw.zIndex = currentZ
        widgets.value.push(nw)
        newIds.push(nw.id)
      }
      selectedIds.value = newIds
      return { ok: true, count: migrated.length }
    } catch (e) {
      return { ok: false, reason: 'duplicate-error', message: e.message }
    }
  }

  // init snapshot
  snapshot()

  return {
    canvasWidth, canvasHeight, scale, widgets, selectedIds, selectedWidgets,
    history, historyIndex,
    addWidget, updateWidget, removeWidget, selectWidget, moveBy,
    bringToFront, sendToBack, undo, redo, exportJSON, importJSON, clearCanvas, snapshot,
    copyWidgetsToClipboard, copyPageToClipboard, pasteFromClipboard, duplicateSelected,
    CLIPBOARD_VERSION
  }
})
