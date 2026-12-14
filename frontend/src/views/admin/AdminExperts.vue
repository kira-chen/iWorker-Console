<script setup>
/**
 * 「专家」列表页（系统配置员 SYS_CONFIG；2026-09-01 PRD 对齐改造，基准=prd md + 交互原型 v2
 * renderExperts 覆写区 L1042 / expertActions 覆写区 L967）。
 *
 * 【本轮对齐要点】
 * - 措辞：全模块「平台技能」→「市场技能」；subtitle 照原型。
 * - 工具栏：搜索覆盖专家名+描述+分类（回车/【查询】触发）、专家分类筛选（选项同源字段字典）、
 *   状态筛选三态（未发布/审核中/已发布）。
 * - 列表列：状态标签并入专家名列（图标 avatar + 名称 + 三态标签同格）；列序 专家名|专家描述|分类|
 *   技能数|最新版本(无版本「-」)|最近更新时间(排序,默认降序)|操作。
 * - 状态三态为**展示层映射**（同岗位 Q6 手法：不改共享 publishState 语义）：草稿→未发布、
 *   各审核中→审核中、已发布→已发布。
 * - 操作列（照原型 expertActions）：查看 + 编辑（审核中 disabled）恒显；按状态给
 *   发布/删除（未发布）、撤回（审核中）、停用/版本管理（已发布）。
 * - 强确认降级：删除/停用改普通二次确认（文案照原型 modal）；删除引用数 N 直接取行 skillCount
 *   （Z7 拍板：不再前置调 delete-impact，接口函数保留）。被岗位引用的专家点【删除】直接提示「该专家被 N 个岗位引用…」，
 *   不弹确认（产品优化需求-202611 修改点 2）。
 * - 版本管理侧栏：统一 VersionDrawer，专家词表（启用/禁用、专家名称、historySubtitle 等）经 adapter 传入。
 * - 数据走 domainExpertMock（api 层分流，VITE_EXPERT_MOCK=0 关闭）。分页走统一 ListPagination，
 *   每页条数按窗口高度动态计算（2026-09-08 原型复刻批次 1 起全站统一，由 useAdminList 注入
 *   useDynPageSize；原「Z1 不实施动态分页」注释已过期，2026-09-09 PRD 复核·G5 清理）。
 */
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { queryString } from '@/utils/routeQuery'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import PageHeader from '@/components/PageHeader.vue'
import ListToolbar from '@/components/admin/ListToolbar.vue'
import StatusTag from '@/components/StatusTag.vue'
import RevokedTag from '@/components/admin/RevokedTag.vue'
import DeactivateDialog from '@/components/admin/DeactivateDialog.vue'
import { listPositions, getExpertUsage } from '@/api/position'
import { expertUsageImpactText } from '@/utils/positionModel'
import {
  listExperts,
  deleteExpert,
  unpublishExpert,
  publishExpert,
  withdrawExpert,
  getExpertNextVersionLabel,
  listExpertPublications,
  delistExpertPublication,
  relistExpertPublication
} from '@/api/domainExpert'
import { getFieldOptionNames } from '@/api/fieldDictMock'
import { EXPERT_TYPE, EXPERT_TYPE_LABEL, EXPERT_TYPE_OPTIONS } from '@/api/expertTypes'
import '@/assets/connector.css'
// 列宽单一真相源（11 个列表页统一）：不再本页自定数值，避免同语义列在页面间对不齐
import { COL, opsWidth, NA } from '@/utils/tableLayout'
import { useAdminList } from '@/composables/useAdminList'
import ListStates from '@/components/admin/ListStates.vue'
import ListPagination from '@/components/admin/ListPagination.vue'
import { KIND, derivePublishView, deriveTriView, isLocked } from '@/utils/publishState'
import { fmtTime } from '@/utils/docMeta'
import ExpertEditor from '@/components/admin/ExpertEditor.vue'
import ExpertTeamPanel from '@/components/admin/ExpertTeamPanel.vue'
import { listTeamsReferencingExpert } from '@/api/expertTeam'
import VersionDrawer from '@/components/admin/VersionDrawer.vue'
import { iconIsUrl } from '@/utils/iconDisplay'

// sort：最近更新时间排序方向（原型 expertSort，默认降序）
const query = reactive({ keyword: '', type: '', category: '', status: '', sort: 'desc' })

// 专家分类筛选选项：同源字段字典（fieldDictMock.expertCategory），不本页硬编码
const CATEGORY_OPTIONS = getFieldOptionNames('expertCategory')

// 状态筛选选项：三态展示口径（原型 expertStatus 下拉：全部状态/未发布/审核中/已发布）
const STATE_OPTIONS = [
  { value: 'draft', label: '未发布' },
  { value: 'review', label: '审核中' },
  { value: 'published', label: '已发布' }
]

// 取数编排统一走 useAdminList（见 docs/frontend/规范-管理后台列表页.md）
const list = useAdminList(listExperts, { params: () => ({ ...query }) })
const { rows, total, loading, loadError, loadErrorMessage, page, pageSize, isEmpty } = list
const fetchList = list.reload
const reload = list.search

const route = useRoute()

/* ---------- 「专家 | 专家团」视图切换（prd.专家团.md 一）----------
 * 同一页两个视图，不新增侧栏入口、共用专家页权限。专家团面板首次切入才挂载，之后用 v-show 保留各自的
 * 搜索 / 筛选 / 分页状态，来回切换不互相清空。可由 ?view=team 直达。 */
const view = ref(queryString(route.query.view) === 'team' ? 'team' : 'expert')
const teamMounted = ref(view.value === 'team')
watch(view, (v) => {
  if (v === 'team') teamMounted.value = true
})
const pageSubtitle = computed(() =>
  view.value === 'team' ? '平台全部专家团 —— 通用团 / 岗位团 / 市场团 统一管理' : '平台全部专家 —— 通用专家 / 岗位私有 / 市场专家 统一管理'
)

onMounted(() => {
  // 同名参数重复时 route.query.keyword 是数组，须归一成字符串（待办 yuepu#22，下同）
  const kw = queryString(route.query.keyword)
  if (kw) query.keyword = kw
  fetchList()
})

// 排序方向箭头
const sortArrow = computed(() => query.sort === 'desc' ? '↓' : '↑')

// 切换排序
function toggleSort() {
  query.sort = query.sort === 'desc' ? 'asc' : 'desc'
  fetchList()
}

/* ---------- 状态三态展示映射（展示层三态；同 AdminPositions displayView） ---------- */
// 草稿(INITIAL)→未发布；REVIEWING / PUBLISHED_REVIEWING / PUBLISHED_DELISTING →审核中；PUBLISHED→已发布。
// 2026-09-10 D2 收敛：模板只消费 label/tagType，直接取 deriveTriView（此前先 derivePublishView
// 再整包 spread 属死代码——细分 5 态词表仍由 versionAdapter 的 deriveView 走 derivePublishView）。
function displayView(row) {
  const tri = deriveTriView(KIND.DOMAIN_EXPERT, row)
  return { label: tri.label, tagType: tri.type }
}
// 审核中（任一在途待审动作）→ 编辑置灰、操作列只给撤回（isLocked 对专家即 !!pendingAction，批 2-2 收编）
function isReviewing(row) {
  return isLocked(KIND.DOMAIN_EXPERT, row)
}

/* ---------- 编辑 / 查看抽屉（新建 / 编辑 / 只读查看共用 ExpertEditor） ---------- */
const editorVisible = ref(false)
const editingId = ref(null)
const editorReadonly = ref(false)

function openCreate() {
  editingId.value = null
  editorReadonly.value = false
  editorVisible.value = true
}

// 编辑：进抽屉配置本专家（基本信息 / 专家帮你做 / 技能引用全在里面）。专家名点击同入口。
function openEdit(row) {
  if (isReviewing(row)) return
  editingId.value = row.id
  editorReadonly.value = false
  editorVisible.value = true
}

// 只读查看抽屉（原型 openExpertViewer：标题「查看专家」，footer 仅【关闭】）
function openView(row) {
  editingId.value = row.id
  editorReadonly.value = true
  editorVisible.value = true
}

/**
 * 抽屉内保存成功 → 刷新列表。新建保存会带回创建出的详情：就地把 editingId 切过去，
 * 抽屉从「新建」翻成「编辑」（连续动作，不用关掉再点开）。
 */
function onEditorSaved(created) {
  if (created?.id != null) editingId.value = created.id
  fetchList()
}

/**
 * 抽屉底部【发布】：编辑器已静默自动保存并收抽屉，此处接住 detail 打开版本管理侧栏。
 * detail 为刚保存后的最新数据（含 skillCount），发布门（≥1 技能）由编辑器把守。
 */
async function onEditorPublish(detail) {
  await fetchList()
  const row = rows.value.find((r) => r.id === detail.id) || detail
  versionRow.value = row
  versionDlgVisible.value = true
}

/* ---------- 版本管理侧栏（统一 VersionDrawer，专家词表经 adapter 传入） ---------- */
const versionDlgVisible = ref(false)
const versionRow = ref(null)

/**
 * 专家版本适配器（喂给统一 VersionDrawer）。
 * 注意 delist/relist 走 **publicationId=pub.id**（专家端点口径，与技能按 version、岗位按 version 都不同），
 * 故此处原样封装、不让抽屉自行拼参。
 * 2026-09-01 PRD 对齐：抽屉标题「版本管理」、历史区副标题、状态词 已启用 + 动作词 启用/禁用、
 * 确认文案「启用|禁用「名」的 vX.Y.Z？」、最后一个启用版本禁用置灰、启用互斥、entityKey「专家名称」。
 */
const versionAdapter = computed(() => {
  const row = versionRow.value
  if (!row) return null
  return {
    entityLabel: '专家',
    entityKey: '专家名称',
    name: row.name,
    id: row.id,
    title: '版本管理',
    deriveView: () => derivePublishView(KIND.DOMAIN_EXPERT, { status: row.status, pendingAction: row.pendingAction }),
    nextVersionLabel: getExpertNextVersionLabel,
    publish: publishExpert,
    withdraw: withdrawExpert,
    listVersions: listExpertPublications,
    mapRow: (p) => ({ ...p, verLabel: p.versionLabel || `v${p.version}`, releaseNotes: p.releaseNotes || '' }),
    delist: (r) => delistExpertPublication(row.id, r.id),
    relist: (r) => relistExpertPublication(row.id, r.id),
    // 更新类型词与 hint（原型 expertVersionManager bumpHint：MINOR 是「新增能力、技能或职责范围」）
    bumpOptions: [
      { value: 'NONE', label: '修订更新', hint: '修复问题或小幅调整' },
      { value: 'MINOR', label: '功能更新', hint: '新增能力、技能或职责范围' },
      { value: 'MAJOR', label: '重大更新', hint: '重大改动或不兼容变更' }
    ],
    historySubtitle: '每次审核通过生成一版专家配置快照；同一时间只能启用一个版本',
    delistTerm: '禁用',
    relistTerm: '启用',
    activeLabel: '已启用',
    delistConfirmText: (r, ver) => `禁用「${row.name}」的 ${ver}？`,
    relistConfirmText: (r, ver) => `启用「${row.name}」的 ${ver}？`,
    guardLastActive: true,
    lastActiveTip: '当前版本是该专家最后一个启用版本。如需停止对外提供，请先整体下架专家。',
    exclusiveActive: true,
    withdrawText: () => '撤回本次提交后将回到修改前状态。确认撤回？'
  }
})

// 【发布】（未发布行）/【版本管理】（已发布行）：首发前置门（≥1 技能）在【发布】上把守。
function openVersion(row) {
  const isDraft = row.status !== 'published' && !row.pendingAction
  if (isDraft && !(row.skillCount > 0)) {
    ElMessage.warning('至少引用 1 个技能才能发布')
    return
  }
  versionRow.value = row
  versionDlgVisible.value = true
}

// 侧栏内任一动作（提交发布/撤回/版本启停）成功 → 刷新列表并回写抽屉持有的行
// （否则抽屉按 status+pendingAction 派生的发布态停留在旧值，可能重复提交）。
async function onVersionDone() {
  await fetchList()
  const id = versionRow.value?.id
  if (id) versionRow.value = rows.value.find((r) => r.id === id) || versionRow.value
}

/* ---------- 列表【撤回】（审核中行，原型 openExpertVersion pendingAction 分支） ---------- */
const busyId = ref(null)

async function withdrawFromList(row) {
  if (busyId.value != null) return
  try {
    await ElMessageBox.confirm(
      `「${row.name}」当前处于审核中。撤回后回到修改前状态。`,
      '撤回审核申请',
      { type: 'warning', confirmButtonText: '撤回申请' }
    )
  } catch {
    return
  }
  busyId.value = row.id
  try {
    // mock 侧同步清 pendingAction / pendingVersion / pendingReleaseNotes
    await withdrawExpert(row.id)
    ElMessage.success('审核申请已撤回')
    fetchList()
  } catch (e) {
    ElMessage.error(e?.message || '撤回失败')
  } finally {
    busyId.value = null
  }
}

/* ---------- 引用清单（md prd.专家.md §二.1「岗位私有点击弹出引用清单（展示岗位名）」，口径同三个连接器页 openRefs） ----------
 * 专家行只带 positionIds，岗位名按 id 从岗位列表解析；岗位已被删则不会在 positionIds 里（deletePosition 会摘除）。 */
const refsDialog = reactive({ visible: false, title: '被岗位引用', names: [], loading: false })
// 注意（yuepu#90③，潜伏项不改）：这里用 size:1000 取全量岗位再映射名称；真实后端若限制 size，会退化成「岗位 #id」，
// 弹窗也无分页——接真实接口时应改为按 positionIds 批量取名。
let refsSeq = 0 // 请求序号：连点两个专家的引用清单时，迟到的上一个响应不能覆盖后一个（同 useAdminList）
/** 岗位 id → 岗位名（引用清单与删除前的引用拦截共用）；岗位列表里找不到的退化成「岗位 #id」。 */
async function positionNamesOf(ids) {
  const { list } = await listPositions({ size: 1000 })
  const nameOf = new Map((list || []).map((p) => [p.positionId, p.name]))
  return ids.map((id) => nameOf.get(id) || `岗位 #${id}`)
}
async function openRefs(row) {
  const seq = ++refsSeq
  refsDialog.names = []
  refsDialog.loading = true
  refsDialog.visible = true
  try {
    const names = await positionNamesOf(row.positionIds || [])
    if (seq !== refsSeq) return
    refsDialog.names = names
  } catch (e) {
    if (seq === refsSeq) ElMessage.error(e?.message || '加载引用清单失败')
  } finally {
    if (seq === refsSeq) refsDialog.loading = false
  }
}

/* ---------- 删除（强确认降级：普通二次确认；N 直接取行 skillCount，Z7 拍板） ---------- */
async function onDelete(row) {
  if (busyId.value != null) return
  // 被岗位引用：直接说明不能删，不再先弹「确认删除？」（产品优化需求-202611 修改点 2）；数据层 deleteExpert 仍兜底拦截
  const posIds = row.positionIds || []
  if (posIds.length) {
    busyId.value = row.id
    const names = await positionNamesOf(posIds).catch(() => posIds.map((id) => `岗位 #${id}`))
    busyId.value = null
    ElMessageBox.alert(`该专家被 ${names.length} 个岗位引用（${names.join('、')}），需先从岗位中移除后再删除`, '删除专家', {
      confirmButtonText: '知道了',
      type: 'warning'
    }).catch(() => {})
    return
  }
  try {
    await ElMessageBox.confirm(
      `删除「${row.name}」后会解除 ${row.skillCount ?? 0} 条技能引用，技能本体不受影响。确认删除？`,
      '删除专家',
      { type: 'warning', confirmButtonText: '删除', confirmButtonClass: 'el-button--danger' }
    )
  } catch {
    return
  }
  busyId.value = row.id
  try {
    await deleteExpert(row.id)
    ElMessage.success('专家已删除')
    fetchList()
  } catch (e) {
    ElMessage.error(e?.message || '删除失败')
  } finally {
    busyId.value = null
  }
}

/* ---------- 停用（点【停用】开 DeactivateDialog；停用=提交停用审核） ---------- */
// 强制回收（PRD 专家 §3.5.1）是弹窗里的勾选项，与普通停用同走审核、审核通过才回收；
// 专家被岗位引用时两者都不拦截，勾选后弹窗也不列影响范围（refCount 传 0）。
const stopTarget = ref(null) // 当前停用弹窗对应的行；null = 弹窗关闭
const stopDialogVisible = computed({
  get: () => stopTarget.value != null,
  set: (v) => { if (!v) stopTarget.value = null }
})

// 被专家团引用只提示不拦截（prd.专家团.md 四）：普通停用的正文追加缺员提示，勾选强制回收后影响范围写「已被 N 个专家团引用」
const stopRefTeams = ref([])
const stopPlainMessage = computed(() => {
  const name = stopTarget.value?.name || ''
  const refs = stopRefTeams.value
  const tip = refs.length ? '\n该专家被 ' + refs.length + ' 个专家团引用（' + refs.map((t) => t.name).join('、') + '），停用后这些团在客户端将标「缺员」。' : ''
  return '停用「' + name + '」需提交审核。审核通过前客户端仍可使用。' + tip
})

// 岗位侧影响范围（R13 §5）：引用它的岗位数 + 由它执行的自动化任务数。弹窗先开，查到再补这句；取不到不拦停用，只是不出这句
const stopImpact = ref('')
let impactSeq = 0
async function loadStopImpact(id) {
  const seq = ++impactSeq
  stopImpact.value = ''
  try {
    const text = expertUsageImpactText(await getExpertUsage('EXPERT', id))
    if (seq === impactSeq) stopImpact.value = text
  } catch {
    /* 取不到不出这句 */
  }
}

async function stopExpert(row) {
  if (busyId.value != null) return
  stopRefTeams.value = await listTeamsReferencingExpert(row.id)
  stopTarget.value = row
  loadStopImpact(row.id)
}

async function confirmStop({ forceRevoke, reason }) {
  const row = stopTarget.value
  if (!row || busyId.value != null) return
  busyId.value = row.id
  try {
    await unpublishExpert(row.id, { forceRevoke, reason })
    ElMessage.success(forceRevoke ? '已提交强制回收审核' : '已提交停用审核')
    stopTarget.value = null
    fetchList()
  } catch (e) {
    ElMessage.error(e?.message || (forceRevoke ? '提交强制回收失败' : '提交停用失败'))
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="list-page">
    <PageHeader title="专家" :subtitle="pageSubtitle" />

    <!-- 「专家 | 专家团」页签：样式同工具调用审计 / 访问审计（el-tabs，只当切换头，内容在下方 v-show） -->
    <el-tabs v-model="view" class="expert-view-tabs" data-testid="expert-view-switch">
      <el-tab-pane label="专家" name="expert" />
      <el-tab-pane label="专家团" name="team" />
    </el-tabs>

    <!-- display:contents：包一层只为挂 v-show，不改变 .list-page 的纵向 flex 间距 -->
    <div v-show="view === 'expert'" class="pane-contents">
    <ListToolbar>
      <el-input
        v-model="query.keyword"
        placeholder="搜索专家名、描述或分类"
        clearable
        class="lt-search"
        @keyup.enter="reload"
        @clear="reload"
      >
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
      <!-- 专家类型筛选：切换立即刷新 -->
      <el-select v-model="query.type" placeholder="全部专家类型" clearable class="lt-filter" @change="reload">
        <el-option v-for="t in EXPERT_TYPE_OPTIONS" :key="t.value" :label="t.label" :value="t.value" />
      </el-select>
      <!-- 专家分类筛选（同源字段字典）：切换立即刷新；clearable 清空 = 全部 -->
      <el-select v-model="query.category" placeholder="全部专家分类" clearable class="lt-filter" @change="reload">
        <el-option v-for="c in CATEGORY_OPTIONS" :key="c" :label="c" :value="c" />
      </el-select>
      <!-- 状态筛选三态（未发布/审核中/已发布） -->
      <el-select v-model="query.status" placeholder="全部状态" clearable class="lt-filter" @change="reload">
        <el-option v-for="o in STATE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-button @click="reload">查询</el-button>
      <template #right>
        <el-button type="primary" class="lt-create" @click="openCreate">＋ 新建专家</el-button>
      </template>
    </ListToolbar>

    <div class="table-wrap" v-loading="loading">
      <ListStates
        :loading="loading"
        :error="loadError"
        :error-message="loadErrorMessage"
        :empty="isEmpty"
        empty-text="还没有专家，点击「新建专家」创建第一个"
        @retry="fetchList"
      >
        <el-table
          :data="rows"
          style="width: 100%"
          row-key="id"
        >
          <!-- 专家名：图标 avatar + 名称（2026-09-11 按《列表页UI.png》把状态标签拆回独立列，
               稿面「状态」紧跟名称列之后；此前是三态标签与名称同格）。
               2026-09-10 体验优化 E1：列级 show-overflow-tooltip 会连标签一起截成「…」，
               改为名字自身弹性收缩省略（头像 flex:none 恒完整），悬停提示走原生 title。 -->
          <el-table-column label="专家名" :min-width="COL.NAME_MIN">
            <template #default="{ row }">
              <span class="ex-primary">
                <!-- 2026-09-04 PRD-20260903：头像按行「背景色」着色（原型 paintExpertList；缺省回落令牌底色） -->
                <span
                  class="ex-avatar"
                  :style="row.backgroundColor ? { backgroundColor: row.backgroundColor } : undefined"
                >
                  <img v-if="iconIsUrl(row.avatar)" :src="row.avatar" alt="" class="ex-avatar-img" />
                  <span v-else>{{ row.avatar || '☆' }}</span>
                </span>
                <a class="ex-name" :title="row.name" @click="openEdit(row)">{{ row.name }}</a>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="状态" :width="COL.STATUS + 56" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">
              <StatusTag :type="displayView(row).tagType">{{ displayView(row).label }}</StatusTag>
              <RevokedTag :info="row.revoked" />
            </template>
          </el-table-column>
          <el-table-column label="专家类型" :width="COL.TAG" align="center" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">
              <span v-if="row.type">{{ EXPERT_TYPE_LABEL[row.type] || row.type }}</span>
              <span v-else class="cell-na">—</span>
            </template>
          </el-table-column>
          <el-table-column label="专家描述" :min-width="COL.DESC_MIN" show-overflow-tooltip>
            <template #default="{ row }">{{ row.intro || '—' }}</template>
          </el-table-column>
          <el-table-column label="分类" :width="COL.TAG" align="center" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">
              <span v-if="row.category">{{ row.category }}</span>
              <span v-else class="cell-na">未分类</span>
            </template>
          </el-table-column>
          <!-- 技能数：当前引用的技能数量（2026-11-10 起含岗位私有 / 市场 / 通用三类；待办 yuepu#25 补列），列序照 md：分类 → 技能数 → 引用情况 -->
          <el-table-column label="技能数" :width="COL.COUNT" align="center" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">{{ row.skillCount ?? 0 }}</template>
          </el-table-column>
          <!-- 引用情况：只展示岗位引用（2026-10-20 浦月定）。市场专家原展示「N个技能」与左侧「技能数」列重复，改为「—」同通用专家；
               列宽 COL.COUNT（80）放不下「N个岗位引用」且不换行会被截断，放宽到 120 -->
          <el-table-column label="引用情况" :width="COL.COUNT + 40" align="center" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">
              <template v-if="row.type === EXPERT_TYPE.POSITION">
                <el-button v-if="row.positionCount > 0" link type="primary" @click="openRefs(row)">{{ row.positionCount }}个岗位引用</el-button>
                <span v-else class="cell-na">暂无引用</span>
              </template>
              <template v-else>
                <span class="cell-na">—</span>
              </template>
            </template>
          </el-table-column>
          <!-- 最新版本：无版本时占位「—」（E11 全站统一长横；原型两种横线混用，按站内 NA 口径取长横） -->
          <el-table-column label="最新版本" :width="COL.TAG" align="center" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #default="{ row }">
              <span v-if="row.latestVersionLabel">{{ row.latestVersionLabel }}</span>
              <span v-else class="cell-na">{{ NA }}</span>
            </template>
          </el-table-column>
          <!-- 最近更新时间：自定义排序按钮（对齐 05治理 UnifiedReview 风格），默认降序 -->
          <el-table-column :width="COL.TIME" class-name="col-nowrap" label-class-name="col-nowrap">
            <template #header>
              <button type="button" class="time-sort" @click="toggleSort">
                最近更新时间 <span class="time-sort-arrow">{{ sortArrow }}</span>
              </button>
            </template>
            <template #default="{ row }">
              <span v-if="row.updatedAt">{{ fmtTime(row.updatedAt) }}</span>
              <span v-else class="cell-na">—</span>
            </template>
          </el-table-column>
          <!-- 操作列（照原型 expertActions）：查看 + 编辑（审核中置灰）恒显；
               审核中→撤回；未发布→发布+删除；已发布→停用+版本管理。 -->
          <el-table-column label="操作" :width="opsWidth(4)" fixed="right">
            <template #default="{ row }">
              <div class="tbl-ops">
                <el-button link type="primary" @click="openView(row)">查看</el-button>
                <el-button
                  link
                  type="primary"
                  :disabled="isReviewing(row)"
                  :title="isReviewing(row) ? '审核中不可编辑' : undefined"
                  @click="openEdit(row)"
                >编辑</el-button>

                <!-- 审核中：仅撤回 -->
                <el-button
                  v-if="isReviewing(row)"
                  link
                  type="warning"
                  :loading="busyId === row.id"
                  @click="withdrawFromList(row)"
                >撤回</el-button>

                <!-- 未发布：发布（≥1 技能前置门）+ 删除 -->
                <template v-else-if="row.status === 'draft'">
                  <el-button link type="primary" @click="openVersion(row)">发布</el-button>
                  <el-button
                    link
                    type="danger"
                    title="删除前需二次确认"
                    :loading="busyId === row.id"
                    @click="onDelete(row)"
                  >删除</el-button>
                </template>

                <!-- 已发布：停用 + 版本管理 -->
                <template v-else>
                  <el-button
                    link
                    type="warning"
                    :loading="busyId === row.id"
                    @click="stopExpert(row)"
                  >停用</el-button>
                  <el-button link type="primary" @click="openVersion(row)">版本管理</el-button>
                </template>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </ListStates>
    </div>

    <ListPagination
      v-model:page="page"
      v-model:page-size="pageSize"
      :total="total"
      @change="fetchList"
    />

    <!-- 引用清单弹窗（岗位私有专家：标题「被岗位引用」，正文岗位名列表，按钮【关闭】；同连接器页） -->
    <el-dialog v-model="refsDialog.visible" :title="refsDialog.title" width="420px">
      <div v-if="refsDialog.names.length" class="refs-list">
        <div v-for="(n, i) in refsDialog.names" :key="i" class="refs-item">
          <el-tag type="info" size="small">{{ n }}</el-tag>
        </div>
      </div>
      <div v-else-if="!refsDialog.loading" class="cell-na">暂无引用</div>
      <template #footer>
        <el-button @click="refsDialog.visible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 专家编辑抽屉（新建 / 编辑 / 只读查看共用）。【发布】在抽屉底部：静默保存后收抽屉、开版本侧栏。 -->
    <ExpertEditor
      v-model:visible="editorVisible"
      :expert-id="editingId"
      :readonly="editorReadonly"
      @saved="onEditorSaved"
      @publish="onEditorPublish"
    />

    <!-- 停用确认弹窗：含「强制回收」勾选项（PRD 专家 §3.5.1），两种停用都走审核 -->
    <DeactivateDialog
      v-model="stopDialogVisible"
      type-label="专家"
      holder-text="已召唤该专家的员工"
      :name="stopTarget?.name || ''"
      :plain-message="stopPlainMessage"
      confirm-text="提交停用审核"
      :ref-count="stopRefTeams.length"
      ref-text="专家团"
      :impact-note="stopImpact"
      :submitting="busyId != null && busyId === stopTarget?.id"
      @confirm="confirmStop"
    />

    <!-- 版本管理侧栏（统一 VersionDrawer，与技能/岗位同一组件）。 -->
    <VersionDrawer
      v-model="versionDlgVisible"
      :adapter="versionAdapter"
      @done="onVersionDone"
    />
    </div>

    <ExpertTeamPanel v-if="teamMounted" v-show="view === 'team'" />
  </div>
</template>

<style scoped>
/* 引用清单弹窗（同 AdminBizSystems） */
.refs-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pane-contents {
  display: contents;
}
/* 页签头与下方内容的间距：同工具调用审计 .tca-tabs；抵消 .list-page 的 flex gap，贴着页头下方 */
.expert-view-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}
/* 专家名列：图标 + 名称 + 状态标签同格（原型 expert-primary）。
   E1（2026-09-10）：窄屏时只让名字收缩省略，状态标签与头像 flex:none 不被截断 */
.ex-primary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}
.ex-primary .status-tag {
  flex: none;
}
/* 图标：定宽定高小方块（原型 expert-avatar，与 MCP/岗位列表图标同构） */
.ex-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: var(--radius-sm);
}
/* 头像块照原型 L275 `.expert-avatar{width:32px;height:32px;border-radius:8px;background:#eef5f1;font-size:18px}`
   （2026-09-08 原型复刻批次 2C · E-G1 核对：原 26px 改 32px，与技能列表 .sk-icon 同尺寸）；底色由行内 style 按专家背景色覆盖 */
.ex-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex: none;
  font-size: 18px;
  line-height: 1;
  border-radius: 8px;
  background: var(--bg-sunken);
  overflow: hidden;
}
/* 行内 style 只覆盖底色，字色仍走令牌——暗色主题下字色翻成近白，配调色板的浅色底
   （#DCF5E4 等 7 色全是为浅色主题设计的低饱和浅色）字形几乎看不见。
   有自定义底色时固定用深色字，两个主题下都保证对比度。 */
.ex-avatar[style*='background'] {
  color: #1f1f1f; /* 定值：不能用令牌，令牌在暗色下本身就翻成近白 */
}
.ex-name {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--c-primary, #409eff);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ex-name:hover {
  text-decoration: underline;
}
/* 时间列排序按钮样式（对齐审核中心 UnifiedReview.vue） */
.time-sort {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  border: none;
  background: none;
  color: var(--c-text-base);
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  cursor: pointer;
  transition: color 0.2s;
}

.time-sort:hover {
  color: var(--c-accent);
}

.time-sort-arrow {
  font-size: 12px;
  color: var(--c-text-base);
  font-weight: var(--fw-medium);
}
</style>
