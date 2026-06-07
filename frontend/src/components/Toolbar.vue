<template>
  <div class="toolbar">
    <div class="toolbar-left">
      <span class="logo">DataV 设计器</span>
    </div>
    <div class="toolbar-center">
      <el-button-group>
        <el-button size="small" @click="store.undo" :disabled="!canUndo">
          <el-icon><Arrow-Left /></el-icon> 撤销
        </el-button>
        <el-button size="small" @click="store.redo" :disabled="!canRedo">
          <el-icon><Arrow-Right /></el-icon> 重做
        </el-button>
      </el-button-group>
      <el-divider direction="vertical" />
      <el-button size="small" @click="copyWidget" :disabled="store.selectedIds.length === 0">
        <el-icon><CopyDocument /></el-icon> 复制
      </el-button>
      <el-button size="small" @click="copyToClipboard" :disabled="store.selectedIds.length === 0">
        <el-icon><Upload /></el-icon> 复制到剪贴板
      </el-button>
      <el-button size="small" @click="copyPageToClipboard" :disabled="store.widgets.length === 0">
        <el-icon><Download /></el-icon> 复制页面
      </el-button>
      <el-button size="small" type="primary" @click="pasteFromClipboard">
        <el-icon><View /></el-icon> 粘贴
      </el-button>
      <el-button size="small" @click="deleteWidget" :disabled="store.selectedIds.length === 0">
        <el-icon><Delete /></el-icon> 删除
      </el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @click="clearAll">
        <el-icon><Circle-Close /></el-icon> 清空
      </el-button>
    </div>
    <div class="toolbar-right">
      <span class="scale-label">缩放</span>
      <el-slider v-model="store.scale" :min="0.25" :max="1.5" :step="0.05" style="width: 120px; margin: 0 12px" />
      <span class="scale-val">{{ Math.round(store.scale * 100) }}%</span>
      <el-divider direction="vertical" />
      <el-button size="small" type="primary" @click="preview">
        <el-icon><View /></el-icon> 预览
      </el-button>
      <el-button size="small" type="success" @click="exportJSON">
        <el-icon><Download /></el-icon> 导出
      </el-button>
      <el-upload
        action=""
        :auto-upload="false"
        :show-file-list="false"
        :on-change="handleImport"
        style="display:inline-block; margin-left:8px"
      >
        <el-button size="small">
          <el-icon><Upload /></el-icon> 导入
        </el-button>
      </el-upload>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useEditorStore } from '../stores/editor.js'
import { ArrowLeft, ArrowRight, CopyDocument, Delete, CircleClose, View, Download, Upload } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'

const store = useEditorStore()
const router = useRouter()

const canUndo = computed(() => store.historyIndex > 0)
const canRedo = computed(() => store.historyIndex < store.history.length - 1)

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

function copyWidget() {
  const r = store.duplicateSelected()
  if (r && r.ok) {
    ElMessage.success(`已复制 ${r.count} 个组件`)
  } else if (r) {
    ElMessage.warning(formatError(r.reason, r.message))
  }
}

async function copyToClipboard() {
  const r = await store.copyWidgetsToClipboard()
  if (r && r.ok) {
    const suffix = r.fallback ? '（兼容模式）' : ''
    ElMessage.success(`已复制 ${r.count} 个组件到剪贴板${suffix}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
  }
}

async function copyPageToClipboard() {
  const r = await store.copyPageToClipboard()
  if (r && r.ok) {
    const suffix = r.fallback ? '（兼容模式）' : ''
    ElMessage.success(`已复制页面（${r.count} 个组件）到剪贴板${suffix}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'copy-error', r ? r.message : ''))
  }
}

async function pasteFromClipboard() {
  const r = await store.pasteFromClipboard()
  if (r && r.ok) {
    const kindLabel = r.kind === 'page' ? '页面组件' : '组件'
    const offsetHint = r.offset && (r.offset.dx !== 0 || r.offset.dy !== 0)
      ? `（偏移 ${r.offset.dx}, ${r.offset.dy}px 避免重叠）`
      : ''
    ElMessage.success(`已粘贴 ${r.count} 个${kindLabel}${offsetHint}`)
  } else {
    ElMessage.warning(formatError(r ? r.reason : 'paste-error', r ? r.message : ''))
  }
}

function deleteWidget() {
  for (const id of [...store.selectedIds]) {
    store.removeWidget(id)
  }
}

function clearAll() {
  ElMessageBox.confirm('确定清空画布吗？', '提示', { type: 'warning' }).then(() => {
    store.clearCanvas()
    ElMessage.success('已清空')
  }).catch(() => {})
}

function preview() {
  localStorage.setItem('datav_preview', store.exportJSON())
  window.open('/preview', '_blank')
}

function exportJSON() {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'datav-project.json'
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success('导出成功')
}

function handleImport(file) {
  const reader = new FileReader()
  reader.onload = (e) => {
    try {
      store.importJSON(e.target.result)
      ElMessage.success('导入成功')
    } catch (err) {
      ElMessage.error('导入失败：' + err.message)
    }
  }
  reader.readAsText(file.raw)
}
</script>

<style scoped>
.toolbar {
  height: 48px;
  background: #1b2838;
  border-bottom: 1px solid #2a3b4d;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
}
.logo {
  font-size: 16px;
  font-weight: bold;
  color: #409eff;
}
.toolbar-center, .toolbar-right {
  display: flex;
  align-items: center;
}
.scale-label { font-size: 12px; color: #8899aa; }
.scale-val { font-size: 12px; color: #ccddee; width: 40px; text-align: right; }
</style>
