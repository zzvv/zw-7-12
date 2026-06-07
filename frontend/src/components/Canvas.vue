<template>
  <div class="canvas-wrap" ref="canvasWrapRef" @wheel.prevent="handleWheel" @click.self="onCanvasClick">
    <div
      class="canvas-stage"
      ref="canvasStageRef"
      :style="stageStyle"
      @dragover.prevent
      @drop="onDrop"
      @mousedown.self="onStageMouseDown"
      @contextmenu.prevent="onCanvasContextMenu"
    >
      <div
        class="canvas-inner"
        ref="canvasInnerRef"
        :style="innerStyle"
      >
        <div class="grid-bg" :style="gridStyle" />
        <template v-for="w in store.widgets" :key="w.id">
          <WidgetRenderer
            v-if="w.visible"
            :widget="w"
            :selected="store.selectedIds.includes(w.id)"
            @select="store.selectWidget(w.id, $event)"
            @update="store.updateWidget(w.id, $event)"
            @bring-to-front="store.bringToFront(w.id)"
          />
        </template>
        <div v-if="isSelecting" class="select-box" :style="selectBoxStyle" />
      </div>
    </div>
    <div class="canvas-info">
      {{ store.canvasWidth }} × {{ store.canvasHeight }} px
    </div>
    <teleport to="body">
      <ul
        v-show="contextMenu.show"
        class="ctx-menu"
        :style="contextMenuStyle"
        @contextmenu.prevent
      >
        <li @click="ctxCopy">复制组件到剪贴板</li>
        <li @click="ctxCopyPage">复制整个页面到剪贴板</li>
        <li @click="ctxPaste">在此处粘贴</li>
        <li class="separator" />
        <li @click="ctxDuplicate">复制</li>
        <li @click="ctxDelete">删除</li>
      </ul>
    </teleport>
  </div>
</template>

<script setup>
import { ref, computed, inject, onBeforeUnmount, onMounted } from 'vue'
import { useEditorStore } from '../stores/editor.js'
import WidgetRenderer from './WidgetRenderer.vue'
import { ElMessage } from 'element-plus'

const store = useEditorStore()
const pendingPasteAt = inject('pendingPasteAt', ref(null))

const canvasWrapRef = ref(null)
const canvasStageRef = ref(null)
const canvasInnerRef = ref(null)

const contextMenu = ref({ show: false, x: 0, y: 0, canvasX: 0, canvasY: 0 })

const contextMenuStyle = computed(() => {
  let left = contextMenu.value.x
  let top = contextMenu.value.y
  const menuW = 220
  const menuH = 200
  if (left + menuW > window.innerWidth) {
    left = Math.max(0, window.innerWidth - menuW - 8)
  }
  if (top + menuH > window.innerHeight) {
    top = Math.max(0, window.innerHeight - menuH - 8)
  }
  return {
    left: left + 'px',
    top: top + 'px'
  }
})

function handleCloseContextMenu() {
  contextMenu.value.show = false
}

function handleScrollClose() {
  if (contextMenu.value.show) handleCloseContextMenu()
}

onMounted(() => {
  window.addEventListener('click', handleCloseContextMenu)
  window.addEventListener('scroll', handleScrollClose, true)
  window.addEventListener('resize', handleCloseContextMenu)
})
onBeforeUnmount(() => {
  window.removeEventListener('click', handleCloseContextMenu)
  window.removeEventListener('scroll', handleScrollClose, true)
  window.removeEventListener('resize', handleCloseContextMenu)
})

function formatError(reason, message) {
  const map = {
    'no-selection': '请先选择要复制的组件',
    'empty-page': '当前页面没有组件可复制',
    'copy-error': message ? '复制失败：' + message : '复制失败，请重试',
    'clipboard-empty': '剪贴板中没有可粘贴的内容',
    'invalid-format': '剪贴板内容不是有效的 DataV 组件或页面数据',
    'unknown-kind': '剪贴板内容类型不支持，请重新复制',
    'empty-widgets': '剪贴板中的组件数据为空',
    'invalid-page': '剪贴板中的页面数据无效',
    'migrate-failed': '数据转换失败，可能是版本不兼容',
    'paste-error': message ? '粘贴失败：' + message : '粘贴失败，请重试',
    'paste-widgets-error': message ? '粘贴组件失败：' + message : '粘贴组件失败，请重试',
    'paste-page-error': message ? '粘贴页面失败：' + message : '粘贴页面失败，请重试',
    'duplicate-error': message ? '复制失败：' + message : '复制失败，请重试'
  }
  return map[reason] || '操作失败' + (message ? '：' + message : '')
}

function onCanvasContextMenu(e) {
  const stageEl = canvasStageRef.value || e.currentTarget
  if (!stageEl) return
  const rect = stageEl.getBoundingClientRect()
  const canvasX = (e.clientX - rect.left) / store.scale
  const canvasY = (e.clientY - rect.top) / store.scale
  contextMenu.value = {
    show: true,
    x: e.clientX,
    y: e.clientY,
    canvasX: Math.max(0, Math.min(canvasX, store.canvasWidth)),
    canvasY: Math.max(0, Math.min(canvasY, store.canvasHeight))
  }
  e.preventDefault()
  e.stopPropagation()
}

async function ctxCopy() {
  handleCloseContextMenu()
  const r = await store.copyWidgetsToClipboard()
  if (r && r.ok) {
    const suffix = r.fallback ? '（兼容模式）' : ''
    ElMessage.success(`已复制 ${r.count} 个组件到剪贴板${suffix}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
  }
}

async function ctxCopyPage() {
  handleCloseContextMenu()
  const r = await store.copyPageToClipboard()
  if (r && r.ok) {
    const suffix = r.fallback ? '（兼容模式）' : ''
    ElMessage.success(`已复制页面（${r.count} 个组件）到剪贴板${suffix}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
  }
}

async function ctxPaste() {
  const { canvasX, canvasY } = contextMenu.value
  handleCloseContextMenu()
  if (typeof canvasX !== 'number' || typeof canvasY !== 'number' || isNaN(canvasX) || isNaN(canvasY)) {
    ElMessage.warning('粘贴位置无效，请重试')
    return
  }
  const r = await store.pasteFromClipboard(canvasX, canvasY)
  if (r && r.ok) {
    const kindLabel = r.kind === 'page' ? '页面组件' : '组件'
    const posLabel = `（位置 ${Math.round(canvasX)}, ${Math.round(canvasY)}）`
    ElMessage.success(`已粘贴 ${r.count} 个${kindLabel} 到指定位置${posLabel}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'paste-error', r ? r.message : ''))
  }
}

function ctxDuplicate() {
  handleCloseContextMenu()
  const r = store.duplicateSelected()
  if (r && r.ok) {
    ElMessage.success(`已复制 ${r.count} 个组件`)
  } else if (r) {
    ElMessage.warning(formatError(r.reason, r.message))
  }
}

function ctxDelete() {
  handleCloseContextMenu()
  for (const id of [...store.selectedIds]) store.removeWidget(id)
}

const stageStyle = computed(() => ({
  transform: `scale(${store.scale})`,
  transformOrigin: 'center center'
}))

const innerStyle = computed(() => ({
  width: store.canvasWidth + 'px',
  height: store.canvasHeight + 'px'
}))

const gridStyle = computed(() => ({
  backgroundSize: `${20 / store.scale}px ${20 / store.scale}px`
}))

function handleWheel(e) {
  if (e.ctrlKey || e.metaKey) {
    const delta = e.deltaY > 0 ? -0.05 : 0.05
    let s = store.scale + delta
    s = Math.max(0.25, Math.min(1.5, s))
    store.scale = Math.round(s * 100) / 100
  }
}

function onCanvasClick(e) {
  store.selectWidget(null)
  if (pendingPasteAt.value) pendingPasteAt.value = null
}

function onDrop(e) {
  const type = e.dataTransfer.getData('type')
  if (!type) return
  const stageEl = canvasStageRef.value || e.currentTarget
  if (!stageEl) return
  const rect = stageEl.getBoundingClientRect()
  const x = Math.max(0, Math.min((e.clientX - rect.left) / store.scale, store.canvasWidth))
  const y = Math.max(0, Math.min((e.clientY - rect.top) / store.scale, store.canvasHeight))
  addWidgetByType(type, x, y)
}

function addWidgetByType(type, x, y) {
  const defs = {
    text: { width: 200, height: 40, props: { text: '文本内容', fontSize: 24, color: '#ffffff', align: 'left' } },
    image: { width: 300, height: 200, props: { src: 'https://picsum.photos/300/200', objectFit: 'cover' } },
    rect: { width: 200, height: 120, props: { bg: 'rgba(64,158,255,0.2)', borderColor: '#409eff', borderWidth: 1, radius: 4 } },
    'chart-line': { width: 400, height: 280, props: { title: '折线图', type: 'line' } },
    'chart-bar': { width: 400, height: 280, props: { title: '柱状图', type: 'bar' } },
    'chart-pie': { width: 320, height: 280, props: { title: '饼图', type: 'pie' } },
    number: { width: 200, height: 80, props: { value: 12345, title: '数值指标', fontSize: 48, color: '#00ffcc' } },
    clock: { width: 220, height: 50, props: { format: 'YYYY-MM-DD HH:mm:ss' } },
    border: { width: 400, height: 300, props: { color: '#409eff', style: 'tech' } }
  }
  const d = defs[type] || { width: 100, height: 100, props: {} }
  store.addWidget(type, x, y, d)
}

// box selection
const isSelecting = ref(false)
const selectStart = ref({ x: 0, y: 0 })
const selectEnd = ref({ x: 0, y: 0 })

const selectBoxStyle = computed(() => {
  const x = Math.min(selectStart.value.x, selectEnd.value.x)
  const y = Math.min(selectStart.value.y, selectEnd.value.y)
  const w = Math.abs(selectEnd.value.x - selectStart.value.x)
  const h = Math.abs(selectEnd.value.y - selectStart.value.y)
  return {
    left: x + 'px',
    top: y + 'px',
    width: w + 'px',
    height: h + 'px'
  }
})

function onStageMouseDown(e) {
  if (e.button !== 0) return
  const stageEl = canvasStageRef.value || e.currentTarget
  if (!stageEl) return
  const rect = stageEl.getBoundingClientRect()
  const calcX = (clientX) => Math.max(0, Math.min((clientX - rect.left) / store.scale, store.canvasWidth))
  const calcY = (clientY) => Math.max(0, Math.min((clientY - rect.top) / store.scale, store.canvasHeight))
  const x = calcX(e.clientX)
  const y = calcY(e.clientY)
  isSelecting.value = true
  selectStart.value = { x, y }
  selectEnd.value = { x, y }

  const onMove = (ev) => {
    selectEnd.value = { x: calcX(ev.clientX), y: calcY(ev.clientY) }
  }
  const onUp = () => {
    isSelecting.value = false
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    const sx = Math.min(selectStart.value.x, selectEnd.value.x)
    const sy = Math.min(selectStart.value.y, selectEnd.value.y)
    const ex = Math.max(selectStart.value.x, selectEnd.value.x)
    const ey = Math.max(selectStart.value.y, selectEnd.value.y)
    const ids = store.widgets
      .filter(w => w.x >= sx && w.y >= sy && (w.x + w.width) <= ex && (w.y + w.height) <= ey)
      .map(w => w.id)
    if (ids.length) store.selectedIds = ids
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
</script>

<style scoped>
.canvas-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
  position: relative;
  background: #0a111a;
}
.canvas-stage {
  position: relative;
  box-shadow: 0 0 20px rgba(0,0,0,0.5);
}
.canvas-inner {
  position: relative;
  background: #0d1b2a;
  overflow: hidden;
}
.grid-bg {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px);
}
.select-box {
  position: absolute;
  border: 1px dashed #409eff;
  background: rgba(64,158,255,0.1);
  pointer-events: none;
  z-index: 9999;
}
.canvas-info {
  position: absolute;
  bottom: 8px;
  right: 12px;
  font-size: 11px;
  color: #556677;
}
</style>

<style>
.ctx-menu {
  position: fixed;
  z-index: 99999;
  list-style: none;
  margin: 0;
  padding: 4px 0;
  background: #1e2c3c;
  border: 1px solid #2a3b4d;
  border-radius: 4px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.5);
  min-width: 200px;
  font-size: 13px;
  color: #e0e0e0;
}
.ctx-menu li {
  padding: 8px 16px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.ctx-menu li:hover {
  background: #2a3b4d;
  color: #409eff;
}
.ctx-menu li.separator {
  height: 1px;
  padding: 0;
  margin: 4px 0;
  background: #2a3b4d;
  cursor: default;
}
.ctx-menu li.separator:hover {
  background: #2a3b4d;
}
</style>
