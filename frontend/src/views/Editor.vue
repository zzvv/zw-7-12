<template>
  <div class="editor-page">
    <Toolbar />
    <div class="editor-body">
      <ComponentPanel />
      <Canvas />
      <PropertyPanel />
    </div>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, inject, ref, provide } from 'vue'
import Toolbar from '../components/Toolbar.vue'
import ComponentPanel from '../components/ComponentPanel.vue'
import Canvas from '../components/Canvas.vue'
import PropertyPanel from '../components/PropertyPanel.vue'
import { useEditorStore } from '../stores/editor.js'
import { ElMessage } from 'element-plus'

const store = useEditorStore()
const pendingPasteAt = ref(null)
provide('pendingPasteAt', pendingPasteAt)

function isEditableTarget(e) {
  const t = e.target
  if (!t) return false
  const tag = (t.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (t.isContentEditable) return true
  return false
}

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

async function onKeyDown(e) {
  if (isEditableTarget(e)) return
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  const key = e.key.toLowerCase()
  if (key === 'c' && !e.shiftKey) {
    e.preventDefault()
    const r = await store.copyWidgetsToClipboard()
    if (r && r.ok) {
      const suffix = r.fallback ? '（兼容模式）' : ''
      ElMessage.success(`已复制 ${r.count} 个组件到剪贴板${suffix}`)
    } else {
      ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
    }
  } else if (key === 'c' && e.shiftKey) {
    e.preventDefault()
    const r = await store.copyPageToClipboard()
    if (r && r.ok) {
      const suffix = r.fallback ? '（兼容模式）' : ''
      ElMessage.success(`已复制页面（${r.count} 个组件）到剪贴板${suffix}`)
    } else {
      ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
    }
  } else if (key === 'v') {
    e.preventDefault()
    const p = pendingPasteAt.value
    pendingPasteAt.value = null
    const r = await store.pasteFromClipboard(p ? p.x : undefined, p ? p.y : undefined)
    if (r && r.ok) {
      const kindLabel = r.kind === 'page' ? '页面组件' : '组件'
      const offsetHint = r.offset && (r.offset.dx !== 0 || r.offset.dy !== 0)
        ? `（偏移 ${r.offset.dx}, ${r.offset.dy}px 避免重叠）`
        : ''
      ElMessage.success(`已粘贴 ${r.count} 个${kindLabel}${offsetHint}`)
    } else {
      ElMessage.warning(formatError(r ? r.reason : 'paste-error', r ? r.message : ''))
    }
  } else if (key === 'd') {
    e.preventDefault()
    const r = store.duplicateSelected()
    if (r && r.ok) {
      ElMessage.success(`已复制 ${r.count} 个组件`)
    } else if (r) {
      ElMessage.warning(formatError(r.reason, r.message))
    }
  } else if (key === 'a') {
    e.preventDefault()
    store.selectedIds = store.widgets.map(w => w.id)
  } else if (key === 'z' && !e.shiftKey) {
    e.preventDefault()
    store.undo()
  } else if ((key === 'z' && e.shiftKey) || key === 'y') {
    e.preventDefault()
    store.redo()
  } else if (key === 'delete' || key === 'backspace') {
    e.preventDefault()
    const count = store.selectedIds.length
    for (const id of [...store.selectedIds]) store.removeWidget(id)
    if (count > 0) ElMessage.success(`已删除 ${count} 个组件`)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<style scoped>
.editor-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #0d1b2a;
  color: #e0e0e0;
}
.editor-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}
</style>
