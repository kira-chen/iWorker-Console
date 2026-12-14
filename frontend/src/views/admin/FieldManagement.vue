<script setup>
/**
 * 字段字典（治理，SYS_CONFIG/ADMIN）—— 统一字段字典管理中心。
 *
 * 2026-09-01 按 PRD（prd.字段字典.md）+ 交互原型 v2 对齐重构：
 * - 收纳 2 个字段：平台技能›技能分类、专家›专家分类（2026-09-08 决议第 6 项：原「用户技能审核›风险类型/风险等级」
 *   两组从字段字典删除，改由用户技能审核模块自身常量 `utils/userSkillAuditMeta.js` 定义）；
 * - 字段本身固定（不可增删字段，类别/字段名归属不可改）；
 * - 编辑弹窗改为「草稿编辑 +【完成】统一保存」：每行 序号+输入框+删除，删除仅移出草稿，
 *   完成时统一校验（选项值不能为空/不能重复，弹窗内联报错）并整字段覆盖保存；
 * - 数据走 fieldDict.js（demo 默认 fieldDictMock 内存 mock）。
 * 2026-09-08 原型复刻批次 2B（D-1 / D-2 / D-3）：编辑弹窗选项行照原型 .fm5-option-row（描边 + 浅底 + 7px 圆角 +
 *   9px 11px 内距，序号 / 34px 输入框 / × 图标钮），列表限高 310 滚动；「＋ 添加选项」改 plain 描边按钮、纳入
 *   列表容器末尾、上加 1px 分隔线（.fm5-option-add）；弹窗点遮罩可关（md §三「关闭弹窗，放弃本次未保存修改」）。
 * 2026-09-12 删除确认的两次反复（以 md 为准）：审计 J19/K32 曾按当时 md「仅从当前编辑草稿中移除」撤掉确认弹窗；
 *   同日 PRD 方 ad4abbe 把 md §三 L48 改为「点击删除按钮弹出确认弹窗，确认后从当前编辑草稿中移除」，故按新 md 恢复。
 * 2026-11-10 产品优化需求-202611 修改点 15（R11）：技能分类、专家分类末尾加系统保留选项「其他」（接口给的选项带
 *   reserved: true）。编辑弹窗里这一行输入框与删除钮置灰、悬停提示「系统保留选项，不可修改」，【＋ 添加选项】插在它前面，
 *   保证它固定排最后；专家分类说明补「通用」「其他」的含义。
 */
import { ref, reactive, computed, onMounted, nextTick } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Edit } from '@element-plus/icons-vue'
import PageHeader from '@/components/PageHeader.vue'
import ListStates from '@/components/admin/ListStates.vue'
import '@/assets/connector.css'
import { listFieldDict, saveFieldOptions } from '@/api/fieldDict'

// 字段注册表（固定，展示顺序 = 原型分组顺序：平台技能 → 专家）
const FIELDS = [
  {
    key: 'skillCategory',
    category: '平台技能',
    categoryDesc: '平台技能相关的可配置字段',
    name: '技能分类',
    desc: '客户端市场技能的展示分类'
  },
  {
    key: 'expertCategory',
    category: '专家',
    categoryDesc: '专家相关的可配置字段',
    name: '专家分类',
    // R11：说明补「通用」「其他」的区别——两个都像兜底项，不写清楚管理员容易混用
    desc: '专家列表与编辑页使用的业务分类。「通用」指不限领域的通用能力，「其他」指不属于已列领域'
  }
]

// 折叠态（默认全部展开）。
const collapsed = ref(new Set())
function toggleCollapse(cat) {
  const next = new Set(collapsed.value)
  next.has(cat) ? next.delete(cat) : next.add(cat)
  collapsed.value = next
}
function isCollapsed(cat) {
  return collapsed.value.has(cat)
}

const loading = ref(false)
const loadError = ref(false)
// 每个字段的选项列表：{ [key]: [{id,name}] }
const optionsByField = reactive({})

async function fetchAll() {
  loading.value = true
  loadError.value = false
  try {
    const dict = await listFieldDict()
    for (const f of FIELDS) optionsByField[f.key] = dict[f.key] || []
  } catch (e) {
    // md 未要求展示失败原因，故不接入 loadErrorMessage（只显示「加载失败」+【重试】；测试审计 J63，2026-10-10 浦月选 A）
    loadError.value = true
  } finally {
    loading.value = false
  }
}

// 按「类别」分组：每组一个类别头 + 组内若干字段卡片。
const groups = computed(() => {
  const byCat = new Map()
  for (const f of FIELDS) {
    if (!byCat.has(f.category)) {
      byCat.set(f.category, { category: f.category, desc: f.categoryDesc, fields: [] })
    }
    const opts = optionsByField[f.key] || []
    byCat.get(f.category).fields.push({
      key: f.key,
      name: f.name,
      desc: f.desc,
      count: opts.length,
      preview: opts.map((o) => o.name).join('、')
    })
  }
  return [...byCat.values()]
})

/* ============ 编辑弹窗（草稿编辑，【完成】统一保存 —— 原型 openFieldEditor） ============ */
const dialogVisible = ref(false)
const dialogField = ref(null) // 当前编辑的字段声明
const draft = ref([]) // 草稿行 [{ name, reserved }]，reserved=系统保留选项（R11，只读、固定最后一行）
const dialogError = ref('') // 弹窗内联错误（完成时统一校验）
const saving = ref(false)
const optionInputs = ref([]) // 行输入框实例（「添加选项」后聚焦末行）

function openEdit(row) {
  dialogField.value = FIELDS.find((f) => f.key === row.key)
  draft.value = (optionsByField[row.key] || []).map((o) => ({ name: o.name, reserved: !!o.reserved }))
  dialogError.value = ''
  optionInputs.value = []
  dialogVisible.value = true
}

// 新行插在系统保留选项之前（R11：保留项固定排最后），没有保留项时追加到末尾
async function addOption() {
  const at = draft.value.at(-1)?.reserved ? draft.value.length - 1 : draft.value.length
  draft.value.splice(at, 0, { name: '', reserved: false })
  dialogError.value = ''
  await nextTick()
  optionInputs.value[at]?.focus?.()
}

// 删除仅从当前编辑草稿中移除，但先弹二次确认说明影响面（2026-09-12 对齐 md §三 L48，审计 J19/K32）；保存在【完成】时统一发生
async function removeOption(idx) {
  if (draft.value[idx]?.reserved) return // 系统保留选项不可删（按钮已置灰，这里兜底）
  const name = draft.value[idx]?.name?.trim() || '该选项'
  const impact =
    dialogField.value?.key === 'skillCategory'
      ? '删除后，已使用该分类的技能将显示为未分类。'
      : '删除后，已使用该分类的专家将显示为未分类。'
  try {
    await ElMessageBox.confirm(`确认删除"${name}"？${impact}`, '删除选项', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      confirmButtonClass: 'el-button--danger'
    })
  } catch {
    return
  }
  draft.value.splice(idx, 1)
  dialogError.value = ''
}

// 【完成】：统一校验（空值/重名）→ 整字段覆盖保存；失败弹窗保持打开并展示原因
async function confirmSave() {
  const clean = draft.value.map((r) => (r.name || '').trim())
  if (clean.some((n) => !n)) {
    dialogError.value = '选项值不能为空'
    return
  }
  if (new Set(clean).size !== clean.length) {
    dialogError.value = '选项值不能重复'
    return
  }
  saving.value = true
  try {
    const saved = await saveFieldOptions(dialogField.value.key, clean)
    optionsByField[dialogField.value.key] = saved
    dialogVisible.value = false
    ElMessage.success('字段选项已保存')
  } catch (e) {
    dialogError.value = e?.message || '保存失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

// 【取消】/关闭：放弃本次未保存修改
function cancelEdit() {
  dialogVisible.value = false
}

onMounted(fetchAll)
</script>

<template>
  <div class="list-page">
    <PageHeader
      title="字段字典"
      subtitle="集中维护平台各类可配置字段字典。「编辑」进入后可增删改该字段下的选项值。"
    />

    <div v-loading="loading" class="conn-list">
      <!-- 失败态收编（2026-09-09 冗余治理批 2-1）：错误分支交 ListStates 统一出——fetchAll 起手即置
           loadError=false，故其 v-if="error" 与原「!loading && loadError」逐帧等价；empty 恒 false（默认），
           页内多分支空态原样留在默认插槽 -->
      <ListStates :loading="loading" :error="loadError" @retry="fetchAll">

        <!-- 按「类别」分组（分层结构：类别头 + 组内字段卡片） -->
        <div v-for="g in groups" :key="g.category" class="aps-group">
          <!-- 类别头（无操作按钮：类别固定，不可新建/编辑/删除） -->
          <div class="aps-group-head">
            <el-button link class="aps-collapse-btn" @click="toggleCollapse(g.category)">
              <el-icon><component :is="isCollapsed(g.category) ? 'ArrowRight' : 'ArrowDown'" /></el-icon>
            </el-button>
            <span class="aps-group-name">{{ g.category }}</span>
            <span v-if="g.desc" class="aps-group-desc">{{ g.desc }}</span>
            <span class="aps-group-count">{{ g.fields.length }} 个字段</span>
            <span class="aps-group-sp"></span>
          </div>

          <!-- 组内字段卡片 -->
          <div v-if="!isCollapsed(g.category)" class="aps-group-body">
            <div v-for="fld in g.fields" :key="fld.key" class="np-row np-row--hover conn-row">
              <div class="conn-main">
                <div class="conn-line1">
                  <span class="conn-name">{{ fld.name }}</span>
                  <span class="fm-count">{{ fld.count }} 个选项</span>
                </div>
                <div class="conn-line2 fm-preview">
                  <span v-if="fld.preview">{{ fld.preview }}</span>
                  <span v-else class="fm-na">暂无选项</span>
                </div>
              </div>
              <div class="conn-ops">
                <el-button link type="primary" @click="openEdit(fld)">
                  <el-icon><Edit /></el-icon> 编辑
                </el-button>
              </div>
            </div>
          </div>
        </div>
      </ListStates>
    </div>

    <!-- 编辑弹窗：草稿编辑 +【完成】统一保存（原型 600px；点遮罩关闭 = 放弃未保存修改，md §三） -->
    <el-dialog
      v-model="dialogVisible"
      :title="dialogField ? `编辑${dialogField.name}` : '编辑字段'"
      width="600px"
    >
      <p class="fm-dlg-hint">{{ dialogField?.desc }}</p>

      <!-- 原型 renderFieldOptions L1626：行 + 「＋ 添加选项」+ 错误行同在 #fiveFieldOptions 容器内（限高 310 滚动） -->
      <div class="fm-opt-list">
        <!-- R11：系统保留选项（「其他」）这一行输入框与删除钮置灰，整行悬停提示；其他行 tooltip 关闭 -->
        <el-tooltip
          v-for="(row, i) in draft"
          :key="i"
          :disabled="!row.reserved"
          content="系统保留选项，不可修改"
          placement="top"
        >
          <div class="fm-opt-row" :class="{ 'is-reserved': row.reserved }">
            <span class="fm-opt-idx">{{ i + 1 }}</span>
            <el-input
              :ref="(el) => (optionInputs[i] = el)"
              v-model="row.name"
              maxlength="30"
              class="fm-opt-input"
              :disabled="row.reserved"
              @input="dialogError = ''"
            />
            <button
              type="button"
              class="fm-opt-del"
              :title="row.reserved ? '' : '删除'"
              :disabled="row.reserved"
              @click="removeOption(i)"
            >×</button>
          </div>
        </el-tooltip>

        <div class="fm-opt-add">
          <el-button plain @click="addOption">＋ 添加选项</el-button>
        </div>

        <div class="fm-dlg-error">{{ dialogError }}</div>
      </div>

      <template #footer>
        <el-button @click="cancelEdit">取消</el-button>
        <el-button type="primary" :loading="saving" @click="confirmSave">完成</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.fm-na {
  color: var(--el-text-color-placeholder);
}
.fm-count {
  color: var(--c-text-faint);
  font-size: var(--fs-xs);
}
.fm-preview {
  color: var(--c-text-muted);
  font-size: var(--fs-xs);
  margin-top: 2px;
}

/* 分层结构（复刻连接器 API 页 aps-group*） */
.aps-group {
  margin-bottom: var(--space-4);
}
.aps-group-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-1);
}
.aps-collapse-btn {
  padding: 0;
  color: var(--c-text-muted);
}
.aps-group-name {
  font-size: var(--fs-sm);
  font-weight: var(--fw-semibold);
  color: var(--c-text-strong);
}
.aps-group-desc {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aps-group-count {
  font-size: var(--fs-xs);
  color: var(--c-text-faint);
}
.aps-group-sp {
  flex: 1;
}
.aps-group-body {
  padding-top: var(--space-2);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
/* 字段卡片：左内容 + 右操作 */
.conn-main {
  flex: 1;
  min-width: 0;
}
.conn-line1 {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.conn-name {
  font-size: var(--fs-sm);
  font-weight: var(--fw-semibold);
  color: var(--c-text-strong);
}
.conn-ops {
  flex-shrink: 0;
}
.fm-dlg-hint {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  margin: 0 0 16px;
}
/* 选项列表（原型 .fm5-option-list{gap:8px;max-height:310px;overflow:auto}） */
.fm-opt-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 310px;
  overflow-y: auto;
}
/* 选项行（原型 .fm5-option-row{gap:8px;padding:9px 11px;border:1px solid line;border-radius:7px;background:#fafbfa}） */
.fm-opt-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px;
  border: 1px solid var(--border-base);
  border-radius: 7px;
  background: var(--bg-admin-card-head);
}
.fm-opt-idx {
  min-width: 12px;
  text-align: center;
  flex-shrink: 0;
  color: var(--c-text);
  font-size: var(--fs-sm);
}
/* 行内输入框 34px（原型 .fm5-option-row .input{height:34px}），不跟随后台 38px 档 */
.fm-opt-input {
  flex: 1;
  --el-component-size: 34px;
}
/* × 图标钮（原型 .icon-btn） */
.fm-opt-del {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--c-text-muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.fm-opt-del:hover {
  background: var(--bg-hover);
  color: var(--el-color-danger);
}
/* R11 系统保留选项：删除钮置灰不可点 */
.fm-opt-del:disabled,
.fm-opt-del:disabled:hover {
  background: transparent;
  color: var(--c-text-faint);
  cursor: not-allowed;
}
/* 「＋ 添加选项」（原型 .fm5-option-add{margin-top:16px;padding-top:14px;border-top:1px solid line}） */
.fm-opt-add {
  display: flex;
  gap: 8px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--border-base);
}
/* 错误行（原型 .fm5-dialog-error{min-height:18px;margin-top:7px;12px danger}）：常驻占位，避免报错时跳动 */
.fm-dlg-error {
  min-height: 18px;
  margin-top: 7px;
  color: var(--el-color-danger);
  font-size: var(--fs-xs);
}
</style>
