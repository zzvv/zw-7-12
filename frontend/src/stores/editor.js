import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

const CLIPBOARD_MIME = 'application/x-datav-clipboard'
const CLIPBOARD_VERSION = 1

function genId() {
  return 'w_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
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

function migrateWidget(w, fromVersion) {
  const migrated = {
    id: genId(),
    type: w.type || 'rect',
    x: typeof w.x === 'number' ? w.x : 50,
    y: typeof w.y === 'number' ? w.y : 50,
    width: typeof w.width === 'number' && w.width > 0 ? w.width : 100,
    height: typeof w.height === 'number' && w.height > 0 ? w.height : 100,
    rotate: typeof w.rotate === 'number' ? w.rotate : 0,
    zIndex: 0,
    visible: w.visible !== false,
    locked: w.locked === true,
    props: w.props && typeof w.props === 'object' ? JSON.parse(JSON.stringify(w.props)) : {}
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
    if (!selected.length) return Promise.resolve(false)
    const widgetList = selected.map(w => ({
      type: w.type,
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
      rotate: w.rotate,
      visible: w.visible,
      locked: w.locked,
      props: JSON.parse(JSON.stringify(w.props))
    }))
    const payload = buildClipboardPayload('widgets', widgetList)
    if (navigator.clipboard && window.ClipboardItem) {
      return navigator.clipboard.write([
        new window.ClipboardItem({
          'text/plain': new Blob([payload], { type: 'text/plain' }),
          [CLIPBOARD_MIME]: new Blob([payload], { type: CLIPBOARD_MIME })
        })
      ]).then(() => true).catch(() => {
        fallbackCopy(payload)
        return true
      })
    }
    fallbackCopy(payload)
    return Promise.resolve(true)
  }

  function copyPageToClipboard() {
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
        props: JSON.parse(JSON.stringify(w.props))
      }))
    }
    const payload = buildClipboardPayload('page', pageData)
    if (navigator.clipboard && window.ClipboardItem) {
      return navigator.clipboard.write([
        new window.ClipboardItem({
          'text/plain': new Blob([payload], { type: 'text/plain' }),
          [CLIPBOARD_MIME]: new Blob([payload], { type: CLIPBOARD_MIME })
        })
      ]).then(() => true).catch(() => {
        fallbackCopy(payload)
        return true
      })
    }
    fallbackCopy(payload)
    return Promise.resolve(true)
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
    const text = await readClipboardText()
    const payload = parseClipboardPayload(text)
    if (!payload) return { ok: false, reason: 'clipboard-empty' }
    if (payload.kind === 'widgets') {
      return pasteWidgets(payload.data, payload.version, targetX, targetY)
    } else if (payload.kind === 'page') {
      return pastePage(payload.data, payload.version, targetX, targetY)
    }
    return { ok: false, reason: 'unknown-kind' }
  }

  function pasteWidgets(sourceList, fromVersion, targetX, targetY) {
    if (!Array.isArray(sourceList) || !sourceList.length) {
      return { ok: false, reason: 'empty-widgets' }
    }
    snapshot()
    const migrated = sourceList.map(w => migrateWidget(w, fromVersion))
    const minX = Math.min(...migrated.map(w => w.x))
    const minY = Math.min(...migrated.map(w => w.y))
    let offsetX, offsetY
    if (typeof targetX === 'number' && typeof targetY === 'number') {
      offsetX = targetX - minX
      offsetY = targetY - minY
    } else {
      pasteOffsetCounter.value++
      const step = 20
      offsetX = step * pasteOffsetCounter.value
      offsetY = step * pasteOffsetCounter.value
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
    return { ok: true, count: migrated.length, kind: 'widgets' }
  }

  function pastePage(pageData, fromVersion, targetX, targetY) {
    if (!pageData || !Array.isArray(pageData.widgets)) {
      return { ok: false, reason: 'invalid-page' }
    }
    snapshot()
    if (pageData.canvasWidth) canvasWidth.value = pageData.canvasWidth
    if (pageData.canvasHeight) canvasHeight.value = pageData.canvasHeight
    const migrated = pageData.widgets.map(w => migrateWidget(w, fromVersion))
    if (typeof targetX === 'number' && typeof targetY === 'number') {
      const minX = Math.min(...migrated.map(w => w.x))
      const minY = Math.min(...migrated.map(w => w.y))
      for (const w of migrated) {
        w.x = w.x - minX + targetX
        w.y = w.y - minY + targetY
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
    pasteOffsetCounter.value = 0
    return { ok: true, count: migrated.length, kind: 'page' }
  }

  function duplicateSelected() {
    if (!selectedWidgets.value.length) return
    snapshot()
    pasteOffsetCounter.value++
    const step = 20
    const offsetX = step * pasteOffsetCounter.value
    const offsetY = step * pasteOffsetCounter.value
    let currentZ = maxZIndex.value
    const newIds = []
    for (const w of selectedWidgets.value) {
      const nw = migrateWidget(w, CLIPBOARD_VERSION)
      nw.x = w.x + offsetX
      nw.y = w.y + offsetY
      currentZ++
      nw.zIndex = currentZ
      widgets.value.push(nw)
      newIds.push(nw.id)
    }
    selectedIds.value = newIds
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
