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

async function onKeyDown(e) {
  if (isEditableTarget(e)) return
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  const key = e.key.toLowerCase()
  if (key === 'c' && !e.shiftKey) {
    e.preventDefault()
    if (store.selectedIds.length) {
      const ok = await store.copyWidgetsToClipboard()
      if (ok) ElMessage.success(`已复制 ${store.selectedIds.length} 个组件到剪贴板`)
    } else {
      ElMessage.warning('请先选择组件')
    }
  } else if (key === 'c' && e.shiftKey) {
    e.preventDefault()
    if (store.widgets.length) {
      await store.copyPageToClipboard()
      ElMessage.success(`已复制页面（${store.widgets.length} 个组件）到剪贴板`)
    }
  } else if (key === 'v') {
    e.preventDefault()
    const p = pendingPasteAt.value
    pendingPasteAt.value = null
    const result = await store.pasteFromClipboard(p ? p.x : undefined, p ? p.y : undefined)
    if (result.ok) {
      ElMessage.success(`已粘贴 ${result.count} 个${result.kind === 'page' ? '页面组件' : '组件'}`)
    } else {
      if (result.reason === 'clipboard-empty') {
        ElMessage.warning('剪贴板中没有可粘贴的 DataV 内容')
      } else {
        ElMessage.error('粘贴失败：' + result.reason)
      }
    }
  } else if (key === 'd') {
    e.preventDefault()
    store.duplicateSelected()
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
    for (const id of [...store.selectedIds]) store.removeWidget(id)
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
