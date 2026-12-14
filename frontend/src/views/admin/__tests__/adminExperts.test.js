// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { makeElTableStubs } from './helpers/elTableStub'
import { passthrough, elEmpty } from './helpers/commonStubs'
import { makeListProbes } from './helpers/listPageStubs'

/**
 * AdminExperts.vue 单测。
 * 2026-09-12 对齐 docs/PRD/数字员工管理端PRD/03能力/专家/prd.专家.md
 *   §一.1 导航栏（专家类型筛选 / 分类 8 项同源字段字典 / 状态三态）/ §一.3 加载失败【重试】/ §二.1 列表展示 / §二.2 排序 /
 *   §二.3.1 三态按钮 / §二.3.2 查看编辑 / §二.3.3 发布 / §二.3.4 撤回 / §二.3.5 停用 / §二.3.7 删除。
 * el-table 用共享桩（helpers/elTableStub，T39）；真实挂载冒烟见 adminExpertsSmoke.test.js。
 * 2026-09-01 PRD 对齐改造取代旧口径（原断言基于：二态状态列 / 「版本发布」单入口 /
 * 查影响面+回填名强确认删除 / 「平台技能」措辞），本文件按新契约重写：
 * - 三态展示映射（未发布/审核中/已发布）；分类列 / 最新版本「—」占位；
 * - 操作列按状态：查看+编辑恒显（审核中编辑置灰）、未发布=发布/删除、审核中=撤回、已发布=停用/版本管理（强制回收并入停用弹窗）；
 * - 删除降级普通二次确认、停用走 DeactivateDialog 弹窗（N 取行 skillCount，不再调 delete-impact）；
 * - 「查看」开只读抽屉；发布门 0 技能拦下（2026-11-10 起措辞「至少引用 1 个技能」）；版本抽屉适配器带专家词表（版本管理/启用/禁用）。
 * 2026-10-09 对齐 prd.专家.md §3.5.1「强制回收」（/test-audit 补缺口 A4/A5）：未发布行「已回收」标签。
 * 2026-10-12 强制回收改为【停用】弹窗里的勾选项（DeactivateDialog 用真组件，el-dialog/checkbox/input 用桩；
 *   弹窗自身交互另见 components/admin/__tests__/deactivateDialog.test.js），本页只验接线：开弹窗 → 勾选 → 提交 → 提示 / 关窗 / 刷新。
 * 注：状态标签 2026-09-11（38c3567）已拆独立列；2026-09-12 审计 J1 闭环——拍板覆盖 md，md §二.1 由文档组回写为
 * 「状态作为独立列紧跟名称列之后展示」，本文件补列序用例（写法照 adminMcp.test.js「列结构」）。
 */

vi.mock('@element-plus/icons-vue', () => ({ Plus: {}, Search: {} }))
// 路由桩：query 可变（每条用例 beforeEach 复位为 {}），供「地址栏带 keyword」类用例改写（yuepu#22 防回归）
const routeState = vi.hoisted(() => ({ query: {} }))
vi.mock('vue-router', () => ({ useRoute: () => routeState, useRouter: () => ({}) }))

// 专家团引用查询（prd.专家团.md 四）：默认无引用；个别用例改写返回值验证提示
const listTeamsReferencingExpert = vi.fn(async () => [])
vi.mock('@/api/expertTeam', () => ({ listTeamsReferencingExpert }))
vi.mock('@/components/admin/ExpertTeamPanel.vue', () => ({ default: { name: 'ExpertTeamPanel', template: '<div class="team-panel-stub" />' } }))

const listExperts = vi.fn()
// 引用清单弹窗按 positionIds 解析岗位名（岗位列表接口桩）
const listPositions = vi.fn()
vi.mock('@/api/position', () => ({ listPositions: (...a) => listPositions(...a) }))
const deleteExpert = vi.fn()
const unpublishExpert = vi.fn()
const withdrawExpert = vi.fn()
vi.mock('@/api/domainExpert', () => ({
  listExperts: (...a) => listExperts(...a),
  deleteExpert: (...a) => deleteExpert(...a),
  unpublishExpert: (...a) => unpublishExpert(...a),
  withdrawExpert: (...a) => withdrawExpert(...a),
  // 版本抽屉适配器所需（本页只组装 adapter，不直接调用）
  publishExpert: vi.fn(),
  getExpertNextVersionLabel: vi.fn(),
  listExpertPublications: vi.fn(),
  delistExpertPublication: vi.fn(),
  relistExpertPublication: vi.fn()
}))

// 抽屉本体另有独立单测（expertEditor.test.js）；本页只验「开没开、带的哪个 id、是否只读」。
// 桩内藏一个 .stub-publish 按钮：点它即以 publishDetail.value 发 publish(detail)，模拟抽屉底部【发布】。
const editorProps = vi.fn()
const publishDetail = vi.hoisted(() => ({ value: null }))
vi.mock('@/components/admin/ExpertEditor.vue', () => ({
  default: {
    name: 'ExpertEditor',
    props: { visible: Boolean, expertId: [String, Number, null], readonly: Boolean },
    emits: ['saved', 'publish'],
    setup(props, { emit }) {
      return () => {
        editorProps(props.visible, props.expertId, props.readonly)
        return props.visible
          ? h('div', { class: 'expert-editor', 'data-readonly': String(props.readonly) }, [
              String(props.expertId),
              h('button', { class: 'stub-publish', onClick: () => emit('publish', publishDetail.value) })
            ])
          : null
      }
    }
  }
}))

// 版本管理侧栏（统一 VersionDrawer）：本页只验「开没开、带的哪个专家、词表参数」。
vi.mock('@/components/admin/VersionDrawer.vue', () => ({
  default: {
    name: 'VersionDrawer',
    props: { modelValue: Boolean, adapter: { type: Object, default: null } },
    emits: ['done'],
    setup(props, { emit }) {
      return () =>
        props.modelValue
          ? h('div', {
              class: 'version-dialog',
              'data-title': props.adapter?.title || '',
              'data-delist-term': props.adapter?.delistTerm || '',
              'data-entity-key': props.adapter?.entityKey || '',
              'data-state': props.adapter?.deriveView?.()?.label || '',
              onDone: () => emit('done')
            }, String(props.adapter?.id ?? ''))
          : null
    }
  }
}))

const ElMessage = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() })
const ElMessageBox = { confirm: vi.fn(), alert: vi.fn(), prompt: vi.fn() }
vi.mock('element-plus', () => ({ ElMessage, ElMessageBox }))
vi.mock('@/assets/connector.css', () => ({}))
vi.mock('@/components/PageHeader.vue', () => ({
  default: {
    props: ['title', 'subtitle'],
    template: '<div class="page-header">{{ title }}<span class="ph-sub">{{ subtitle }}</span><slot name="actions" /></div>'
  }
}))
vi.mock('@/components/StatusTag.vue', () => ({
  default: { name: 'StatusTag', props: ['type'], template: '<span class="status-tag" :data-type="type"><slot /></span>' }
}))

const AdminExperts = (await import('@/views/admin/AdminExperts.vue')).default
// 字段字典（真 mock 数据层，不桩）：静态 import 会先于上方 vi.mock 变量初始化触达 request.js，故动态取
const { getFieldOptionNames } = await import('@/api/fieldDictMock')

// 共享 el-table 桩（renderHeader：时间列自定义表头的排序按钮要能点到）
const { tableStub, tableColStub } = makeElTableStubs({ renderHeader: true })
const elButton = {
  props: { disabled: Boolean, loading: Boolean, type: String, title: String },
  emits: ['click'],
  template:
    '<button class="el-button" :disabled="disabled" :title="title" :data-type="type" @click="!disabled && $emit(\'click\')"><slot /></button>'
}
// 筛选下拉：原生 select 桩，option 渲染 label（供分类 8 项 / 组合筛选断言）
const elSelect = {
  props: { modelValue: { default: '' }, placeholder: String },
  emits: ['update:modelValue', 'change'],
  template:
    '<select class="el-select" :data-placeholder="placeholder" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value); $emit(\'change\', $event.target.value)"><slot /></select>'
}
const elOption = { props: ['label', 'value'], template: '<option :value="value">{{ label }}</option>' }
// 搜索框桩：原生 input + 清空按钮；页面上的 @keyup.enter 作为透传属性落在根 div，input 上的 keyup 冒泡即可触发
const elInput = {
  props: { modelValue: { default: '' }, placeholder: String },
  emits: ['update:modelValue', 'clear'],
  template:
    '<div class="el-input"><input class="el-input__inner" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' +
    '<button class="el-input__clear" @click="$emit(\'update:modelValue\', \'\'); $emit(\'clear\')"></button><slot name="prefix" /></div>'
}

let app, container
async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  app = createApp(AdminExperts)
  for (const t of ['el-pagination', 'el-icon', 'el-tabs', 'el-tab-pane']) {
    app.component(t, passthrough(t))
  }
  app.component('el-input', elInput)
  app.component('el-select', elSelect)
  app.component('el-option', elOption)
  app.component('el-table', tableStub)
  app.component('el-table-column', tableColStub)
  app.component('el-empty', elEmpty)
  app.component('el-button', elButton)
  app.component('el-tag', { template: '<span class="el-tag"><slot /></span>' })
  app.component('el-dialog', { props: ['modelValue', 'title'], template: '<div v-if="modelValue" class="el-dialog" :data-title="title"><slot /><slot name="footer" /></div>' })
  // 悬停说明：已回收标签的 el-tooltip，桩内把 content 落到 data-tip 供断言
  // 停用弹窗（真 DeactivateDialog）用到的 el-dialog / el-checkbox：桩成最简 DOM，el-input 沿用上面的输入框桩（弹窗里的回收原因输入框也取它）
  app.component('el-dialog', {
    props: ['modelValue', 'title'],
    emits: ['update:modelValue'],
    template: '<div v-if="modelValue" class="el-dialog" :data-title="title"><slot /><div class="dlg-footer"><slot name="footer" /></div></div>'
  })
  app.component('el-checkbox', {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<label class="el-checkbox"><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" /><slot /></label>'
  })
  app.component('el-tooltip', { props: ['content'], template: '<span class="el-tooltip" :data-tip="content"><slot /></span>' })
  app.directive('loading', {})
  app.mount(container)
  await flush()
  return container
}
async function flush(n = 4) {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
  }
}
const { rowEls } = makeListProbes(() => container)
const rowBtn = (row, text) => [...row.querySelectorAll('.el-button')].find((b) => b.textContent.trim() === text)

// 三行覆盖三态：已发布 / 未发布（0 技能）/ 审核中。
// 2026-09-04 PRD-20260903 对齐：行带 backgroundColor（mock toRow 归一化出参），头像按其着色；
// 第 3 行故意不带 → 覆盖缺省回落（不写内联背景，走令牌底色）。
const EXPERTS = [
  { id: 201, name: '经营分析专家', intro: '汇总经营数据', avatar: '▤', backgroundColor: '#DCF5E4', category: '投资', skillCount: 2, status: 'published', pendingAction: null, latestVersionLabel: 'v2.3.0', updatedAt: '2026-08-24T14:12:00+08:00' },
  { id: 203, name: '法务审阅专家', intro: '辅助审阅合同', avatar: '§', backgroundColor: '#FAE9DF', category: '法律', skillCount: 0, status: 'draft', pendingAction: null, latestVersionLabel: '', updatedAt: '2026-08-22T10:30:00+08:00' },
  { id: 204, name: '研究报告专家', intro: '行业研究', avatar: '◎', category: '投资', skillCount: 2, status: 'published', pendingAction: 'PUBLISH', latestVersionLabel: 'v1.1.0', updatedAt: '2026-08-24T09:18:00+08:00' }
]

beforeEach(() => {
  routeState.query = {}
  publishDetail.value = null
  editorProps.mockReset()
  listExperts.mockReset().mockResolvedValue({ list: EXPERTS, total: 3 })
  listPositions.mockReset().mockResolvedValue({ list: [{ positionId: 401, name: '经营分析岗' }, { positionId: 402, name: '客户成功岗' }], total: 2 })
  deleteExpert.mockReset()
  unpublishExpert.mockReset()
  withdrawExpert.mockReset()
  listTeamsReferencingExpert.mockReset().mockResolvedValue([])
  ElMessageBox.confirm.mockReset()
  ElMessageBox.alert.mockReset()
  ElMessage.success.mockReset()
  ElMessage.error.mockReset()
  ElMessage.warning.mockReset()
})
afterEach(() => {
  app?.unmount()
  container?.remove()
})

describe('AdminExperts（2026-09-01 PRD 对齐）', () => {
  it('subtitle 用「市场技能」措辞；挂载拉列表（默认按最近更新时间降序）', async () => {
    await mount()
    expect(container.querySelector('.ph-sub').textContent)
      .toBe('平台全部专家 —— 通用专家 / 岗位私有 / 市场专家 统一管理')
    expect(container.textContent).not.toContain('平台技能')
    expect(listExperts).toHaveBeenCalledWith(expect.objectContaining({ sort: 'desc' }))
  })

  // 2026-09-10 E11：版本空值占位由「-」统一为全站长横「—」（utils/tableLayout.NA），断言随行为更新
  it('行渲染：三态状态标签（未发布/审核中/已发布）；分类列；最新版本无版本显「—」（md §二.1 / §二.4）', async () => {
    await mount()
    const rows = rowEls()
    expect(rows).toHaveLength(3)
    // 三态映射：已发布 / 未发布 / 审核中（不再出现「草稿」「发布审核中」旧词）
    expect(rows[0].querySelector('.status-tag').textContent).toBe('已发布')
    expect(rows[1].querySelector('.status-tag').textContent).toBe('未发布')
    expect(rows[2].querySelector('.status-tag').textContent).toBe('审核中')
    expect(container.textContent).not.toContain('草稿')
    // 名称列内含头像 + 名称（状态列位置见下一条「列序」用例，审计 J1）
    expect(rows[0].querySelector('.ex-primary .ex-avatar')).toBeTruthy()
    expect(rows[0].textContent).toContain('投资') // 分类列
    expect(rows[1].textContent).toContain('—') // 无版本占位（E11 全站统一长横）
    // 审核中行不展示待审版本号 v1.2.0，只展示最新已发布版本（md §二.1「不展示待审核版本号」）
    expect(rows[2].textContent).toContain('v1.1.0')
    expect(rows[2].textContent).not.toContain('v1.2.0')
  })

  it('没有分类的专家在分类列显示未分类', async () => {
    listExperts.mockResolvedValueOnce({ list: [{ ...EXPERTS[0], category: '' }], total: 1 })
    await mount()
    expect(rowEls()[0].querySelector('[data-label="分类"]').textContent.trim()).toBe('未分类')
  })

  // 引用情况列（2026-10-20 浦月定）：只展示岗位引用——岗位私有「N个岗位引用」/「暂无引用」，
  // 市场专家与通用专家一律「—」（市场专家原「N个技能」与「技能数」列重复，撤掉）
  it('引用情况列：岗位私有「N个岗位引用」/「暂无引用」，市场专家与通用专家「—」', async () => {
    listExperts.mockResolvedValueOnce({
      list: [
        { ...EXPERTS[0], id: 301, type: 'PLATFORM', skillCount: 2 },
        { ...EXPERTS[1], id: 302, type: 'PLATFORM', skillCount: 0 },
        { ...EXPERTS[0], id: 303, type: 'POSITION', positionCount: 3 },
        { ...EXPERTS[0], id: 304, type: 'SYSTEM_DEFAULT' }
      ],
      total: 4
    })
    await mount()
    const cellText = (i) => rowEls()[i].querySelector('.el-table-column[data-label="引用情况"]').textContent.trim()
    expect([0, 1, 2, 3].map(cellText)).toEqual(['—', '—', '3个岗位引用', '—'])
    expect(container.textContent).not.toContain('应用引用')
  })

  // md prd.专家.md:48「岗位私有点击弹出引用清单（展示岗位名）」（待办 yuepu#56）：引用数是可点的链接按钮，点开弹窗列岗位名
  it('岗位私有专家的「N个岗位引用」可点击，弹窗标题「被岗位引用」并列出岗位名；无引用显「暂无引用」不可点', async () => {
    listExperts.mockResolvedValueOnce({
      list: [
        { ...EXPERTS[0], id: 303, type: 'POSITION', positionIds: [401, 402], positionCount: 2 },
        { ...EXPERTS[1], id: 304, type: 'POSITION', positionIds: [], positionCount: 0 }
      ],
      total: 2
    })
    await mount()
    const cellOf = (i) => rowEls()[i].querySelector('.el-table-column[data-label="引用情况"]')
    expect(cellOf(0).textContent.trim()).toBe('2个岗位引用') // 前提：渲染的就是岗位引用数
    expect(cellOf(1).textContent.trim()).toBe('暂无引用')
    expect(cellOf(1).querySelector('.el-button')).toBeNull()
    expect(container.querySelector('.el-dialog')).toBeNull()
    cellOf(0).querySelector('.el-button').click()
    await flush(6)
    const dlg = container.querySelector('.el-dialog')
    expect(dlg.dataset.title).toBe('被岗位引用')
    expect([...dlg.querySelectorAll('.refs-item')].map((e) => e.textContent.trim())).toEqual(['经营分析岗', '客户成功岗'])
    ;[...dlg.querySelectorAll('.el-button')].find((b) => b.textContent.trim() === '关闭').click()
    await flush()
    expect(container.querySelector('.el-dialog')).toBeNull()
  })

  // openRefs 的两个分支（yuepu#56 补）：岗位列表接口失败 → toast 报错；岗位名查不到（已删/改名未同步）→ 「岗位 #id」兜底
  const openFirstRefs = async () => {
    listExperts.mockResolvedValueOnce({
      list: [{ ...EXPERTS[0], id: 303, type: 'POSITION', positionIds: [401, 999], positionCount: 2 }],
      total: 1
    })
    await mount()
    rowEls()[0].querySelector('.el-table-column[data-label="引用情况"] .el-button').click()
    await flush(6)
  }
  const refItems = () => [...container.querySelectorAll('.el-dialog .refs-item')].map((e) => e.textContent.trim())

  it('引用清单：岗位列表接口失败 → toast 带上失败原因，弹窗里不列岗位名也不卡在加载态', async () => {
    listPositions.mockRejectedValueOnce(new Error('岗位服务不可用'))
    await openFirstRefs()
    expect(ElMessage.error).toHaveBeenCalledWith('岗位服务不可用')
    expect(container.querySelector('.el-dialog')).toBeTruthy()
    expect(refItems()).toEqual([])
    expect(container.querySelector('.el-dialog').textContent).toContain('暂无引用') // loading 已收，落到空态而非一直转圈
  })

  it('引用清单：岗位列表接口失败且无错误信息 → toast 兜底「加载引用清单失败」', async () => {
    listPositions.mockRejectedValueOnce({})
    await openFirstRefs()
    expect(ElMessage.error).toHaveBeenCalledWith('加载引用清单失败')
  })

  it('引用清单：某个岗位已不在岗位列表里 → 该项显示「岗位 #id」兜底，其余岗位照常显示岗位名', async () => {
    await openFirstRefs() // 默认岗位桩只有 401 经营分析岗 / 402 客户成功岗；专家挂的 999 查不到
    expect(refItems()).toEqual(['经营分析岗', '岗位 #999'])
    expect(ElMessage.error).not.toHaveBeenCalled()
  })

  it('引用清单：连点两个专家，先点的响应迟到也不能覆盖后点的清单（请求序号，yuepu#99）', async () => {
    listExperts.mockResolvedValueOnce({
      list: [
        { ...EXPERTS[0], id: 303, type: 'POSITION', positionIds: [401], positionCount: 1 },
        { ...EXPERTS[1], id: 304, type: 'POSITION', positionIds: [402], positionCount: 1 }
      ],
      total: 2
    })
    await mount()
    let releaseSlow
    listPositions.mockReturnValueOnce(new Promise((r) => { releaseSlow = () => r({ list: [{ positionId: 401, name: '经营分析岗' }, { positionId: 402, name: '客户成功岗' }] }) }))
    const btnOf = (i) => rowEls()[i].querySelector('.el-table-column[data-label="引用情况"] .el-button')
    btnOf(0).click() // 第一个：响应被卡住
    await flush(4)
    btnOf(1).click() // 第二个：走默认桩，马上回来
    await flush(6)
    expect(refItems()).toEqual(['客户成功岗'])
    releaseSlow() // 第一个迟到的响应
    await flush(6)
    expect(refItems()).toEqual(['客户成功岗']) // 仍是第二个专家的清单
  })

  // md §二.1 L47「技能数」——列表此前缺这一列（待办 yuepu#25）；2026-11-10 起专家可引用岗位私有 / 市场 / 通用技能，数的是全部已引用技能
  it('「技能数」列：md §二.1 L47 列序（分类 → 技能数 → 引用情况），取该专家引用的技能数（行 skillCount），缺省显 0', async () => {
    listExperts.mockResolvedValueOnce({
      list: [{ ...EXPERTS[0], id: 301, type: 'PLATFORM', skillCount: 3 }, { ...EXPERTS[1], id: 302, skillCount: undefined }],
      total: 2
    })
    await mount()
    const labels = [...rowEls()[0].querySelectorAll('.el-table-column')].map((c) => c.getAttribute('data-label'))
    expect(labels.indexOf('技能数')).toBe(labels.indexOf('分类') + 1)
    expect(labels.indexOf('引用情况')).toBe(labels.indexOf('技能数') + 1)
    const cell = (i) => rowEls()[i].querySelector('.el-table-column[data-label="技能数"]').textContent.trim()
    expect([cell(0), cell(1)]).toEqual(['3', '0'])
  })

  // 2026-09-12 审计 J1 闭环：09-11 拍板（38c3567）按设计图拆出独立状态列，写法照 adminMcp.test.js「列结构」用例
  it('列序：状态为独立列且紧跟「专家名」列之后（09-11 拍板 · 审计 J1）', async () => {
    await mount()
    const labels = [...rowEls()[0].querySelectorAll('.el-table-column')].map((c) => c.getAttribute('data-label'))
    expect(labels).toContain('状态')
    expect(labels.indexOf('状态')).toBe(labels.indexOf('专家名') + 1)
    expect(rowEls()[0].querySelector('.el-table-column[data-label="状态"] .status-tag').textContent).toBe('已发布')
    // 名称格里只有头像 + 名称，不再夹带状态标签
    expect(rowEls()[0].querySelector('.el-table-column[data-label="专家名"] .status-tag')).toBeNull()
  })

  /* ===== 2026-09-12 T55 补缺口：排序 / 组合筛选 / 分类 8 项 / 加载失败重试 ===== */

  it('点「最近更新时间」列头 → 切升序：listExperts 带 sort:asc，箭头翻成 ↑（md §二.2）', async () => {
    await mount()
    expect(container.querySelector('.time-sort-arrow').textContent).toBe('↓')
    container.querySelector('.time-sort').click()
    await flush()
    expect(listExperts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'asc' }))
    expect(container.querySelector('.time-sort-arrow').textContent).toBe('↑')
  })

  it('分类选「法律」+ 状态选「未发布」→ 组合条件透传 listExperts {category:法律, status:draft}（md §一.1 / §一.2）', async () => {
    await mount()
    const [, category, status] = [...container.querySelectorAll('select.el-select')]
    category.value = '法律'
    category.dispatchEvent(new Event('change'))
    await flush()
    status.value = 'draft'
    status.dispatchEvent(new Event('change'))
    await flush()
    expect(listExperts).toHaveBeenLastCalledWith(expect.objectContaining({ category: '法律', status: 'draft' }))
    // 切换即刷新：初始 1 次 + 两次筛选各 1 次
    expect(listExperts).toHaveBeenCalledTimes(3)
  })

  // 2026-11-10 产品优化需求-202611 修改点 15（R11）：字段字典末尾加系统保留选项「其他」，8 项变 9 项
  it('分类下拉 9 项 = 字段字典 expertCategory（md §一.1 列举 + R11 末尾「其他」）', async () => {
    await mount()
    const [, category, status] = [...container.querySelectorAll('select.el-select')]
    const labels = [...category.querySelectorAll('option')].map((o) => o.textContent)
    expect(labels).toEqual(getFieldOptionNames('expertCategory'))
    expect(labels).toEqual(['通用', '法律', '财税', '政务', '供应链', '投资', '审计', '知识产权', '其他'])
    expect([...status.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['未发布', '审核中', '已发布'])
    expect(category.dataset.placeholder).toBe('全部专家分类')
    expect(status.dataset.placeholder).toBe('全部状态')
  })

  it('加载失败 → 「加载失败」+【重试】；点重试按当前条件重拉并渲染出行（md §一.3）', async () => {
    listExperts.mockRejectedValueOnce(new Error('x'))
    await mount()
    const empty = container.querySelector('.el-empty')
    expect(empty.textContent).toContain('加载失败')
    const retry = [...empty.querySelectorAll('.el-button')].find((b) => b.textContent.trim() === '重试')
    expect(retry).toBeTruthy()
    retry.click()
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.el-empty')).toBeNull()
    expect(rowEls()).toHaveLength(3)
  })

  it('头像按行「背景色」着色（2026-09-04 PRD-20260903）；行无背景色 → 不写内联背景（回落令牌底色）', async () => {
    await mount()
    const rows = rowEls()
    // jsdom 把 hex 归一成 rgb() 串，按 rgb 断言（#DCF5E4=rgb(220,245,228)、#FAE9DF=rgb(250,233,223)）
    const avatarBg = (row) => row.querySelector('.ex-primary .ex-avatar').style.backgroundColor
    expect(avatarBg(rows[0])).toBe('rgb(220, 245, 228)')
    expect(avatarBg(rows[1])).toBe('rgb(250, 233, 223)')
    expect(avatarBg(rows[2])).toBe('')
  })

  it('无数据 → 「还没有专家，点击「新建专家」创建第一个」（加载失败态见上方【重试】用例）', async () => {
    listExperts.mockResolvedValueOnce({ list: [], total: 0 })
    await mount()
    // 2026-09-08 原型复刻批次 1 对齐：空态改纯文字（ListStates .ls-empty），不再走 el-empty 插图
    expect(container.querySelector('.ls-empty').textContent).toContain('还没有专家，点击「新建专家」创建第一个')
  })

  it('操作列按状态：已发布=查看/编辑/停用/版本管理；未发布=查看/编辑/发布/删除；审核中=查看/编辑(置灰)/撤回', async () => {
    await mount()
    const [pub, draft, review] = rowEls()
    expect([...pub.querySelectorAll('.el-button')].map((b) => b.textContent.trim()))
      .toEqual(['查看', '编辑', '停用', '版本管理'])
    expect([...draft.querySelectorAll('.el-button')].map((b) => b.textContent.trim()))
      .toEqual(['查看', '编辑', '发布', '删除'])
    expect([...review.querySelectorAll('.el-button')].map((b) => b.textContent.trim()))
      .toEqual(['查看', '编辑', '撤回'])
    // 审核中编辑置灰 + title 提示；删除按钮带二次确认 title
    const reviewEdit = rowBtn(review, '编辑')
    expect(reviewEdit.disabled).toBe(true)
    expect(reviewEdit.title).toBe('审核中不可编辑')
    expect(rowBtn(draft, '删除').title).toBe('删除前需二次确认')
  })

  it('「查看」→ 开只读抽屉；「编辑」/专家名点击 → 开编辑抽屉', async () => {
    await mount()
    rowBtn(rowEls()[0], '查看').click()
    await nextTick()
    let editor = container.querySelector('.expert-editor')
    expect(editor.textContent).toBe('201')
    expect(editor.dataset.readonly).toBe('true')

    rowBtn(rowEls()[0], '编辑').click()
    await nextTick()
    editor = container.querySelector('.expert-editor')
    expect(editor.dataset.readonly).toBe('false')

    // 专家名点击与「编辑」同入口
    app.unmount(); container.remove()
    await mount()
    container.querySelector('.ex-name').click()
    await nextTick()
    expect(container.querySelector('.expert-editor').textContent).toBe('201')
  })

  it('新建：开空抽屉（expertId=null）', async () => {
    await mount()
    const createBtn = [...container.querySelectorAll('.el-button')].find((b) => b.textContent.includes('新建专家'))
    createBtn.click()
    await nextTick()
    expect(container.querySelector('.expert-editor').textContent).toBe('null')
  })

  it('未发布 0 技能点「发布」→ warning 拦下，不开侧栏', async () => {
    await mount()
    rowBtn(rowEls()[1], '发布').click()
    await nextTick()
    expect(ElMessage.warning).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.version-dialog')).toBeNull()
  })

  // 2026-11-10 起专家按类型可引用岗位私有 / 市场 / 通用技能，发布门文案统一为「至少引用 1 个技能才能发布」
  it('未发布 0 技能点「发布」→ 提示「至少引用 1 个技能才能发布」（不再说「市场技能」）', async () => {
    await mount()
    rowBtn(rowEls()[1], '发布').click()
    await nextTick()
    expect(ElMessage.warning).toHaveBeenCalledWith('至少引用 1 个技能才能发布')
  })

  it('已发布点「版本管理」→ 开侧栏，适配器带专家词表（版本管理/禁用/专家名称）', async () => {
    await mount()
    rowBtn(rowEls()[0], '版本管理').click()
    await nextTick()
    const dlg = container.querySelector('.version-dialog')
    expect(dlg.textContent).toBe('201')
    expect(dlg.dataset.title).toBe('版本管理')
    expect(dlg.dataset.delistTerm).toBe('禁用')
    expect(dlg.dataset.entityKey).toBe('专家名称')
    // 发布走独立侧栏，不顺带开编辑抽屉
    expect(container.querySelector('.expert-editor')).toBeNull()
  })

  it('版本动作完成 → 重拉列表并回写抽屉持有的行（发布态不停留在旧值）', async () => {
    await mount()
    rowBtn(rowEls()[0], '版本管理').click()
    await nextTick()
    expect(container.querySelector('.version-dialog').dataset.state).toBe('已发布')

    listExperts.mockResolvedValueOnce({
      list: [{ ...EXPERTS[0], pendingAction: 'PUBLISH' }, EXPERTS[1], EXPERTS[2]],
      total: 3
    })
    container.querySelector('.version-dialog').dispatchEvent(new CustomEvent('done'))
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.version-dialog').dataset.state).toBe('已发布 · 新版审核中')
  })

  it('删除：普通二次确认（N 取行 skillCount，不再调 delete-impact）→ deleteExpert → 「专家已删除」', async () => {
    ElMessageBox.confirm.mockResolvedValueOnce()
    deleteExpert.mockResolvedValueOnce(0)
    await mount()
    rowBtn(rowEls()[1], '删除').click()
    await flush()
    expect(ElMessageBox.confirm).toHaveBeenCalledWith(
      '删除「法务审阅专家」后会解除 0 条技能引用，技能本体不受影响。确认删除？',
      '删除专家',
      expect.objectContaining({ confirmButtonText: '删除', confirmButtonClass: 'el-button--danger' })
    )
    expect(deleteExpert).toHaveBeenCalledWith(203)
    expect(ElMessage.success).toHaveBeenCalledWith('专家已删除')
    expect(listExperts).toHaveBeenCalledTimes(2)
  })

  // 产品优化需求-202611 修改点 2「删除：被岗位引用时不执行删除，提示"该专家被 N 个岗位引用（岗位名），需先从岗位中移除后再删除"」：
  // 此前先弹「确认删除？」，确认后才由数据层拦下
  it('修改点 2 删除被岗位引用的专家 → 直接提示「该专家被 2 个岗位引用（经营分析岗、客户成功岗），需先从岗位中移除后再删除」，不弹确认、不调删除接口', async () => {
    ElMessageBox.alert.mockResolvedValue()
    listExperts.mockResolvedValue({ list: [EXPERTS[0], { ...EXPERTS[1], type: 'POSITION', positionIds: [401, 402], positionCount: 2 }, EXPERTS[2]], total: 3 })
    await mount()
    rowBtn(rowEls()[1], '删除').click()
    await flush()
    expect(ElMessageBox.alert).toHaveBeenCalledWith(
      '该专家被 2 个岗位引用（经营分析岗、客户成功岗），需先从岗位中移除后再删除',
      '删除专家',
      expect.objectContaining({ confirmButtonText: '知道了' })
    )
    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(deleteExpert).not.toHaveBeenCalled()
  })

  it('「专家 | 专家团」视图切换：默认专家视图；?view=team 直达专家团并换页面说明（prd.专家团.md 一）', async () => {
    await mount()
    expect(container.querySelector('.ph-sub').textContent).toBe('平台全部专家 —— 通用专家 / 岗位私有 / 市场专家 统一管理')
    expect(container.querySelector('.team-panel-stub')).toBeNull() // 专家团面板首次切入才挂载
    app.unmount()
    container.remove()
    routeState.query = { view: 'team' }
    await mount()
    expect(container.querySelector('.team-panel-stub')).toBeTruthy()
    expect(container.querySelector('.ph-sub').textContent).toContain('平台全部专家团')
  })

  it('列表撤回：确认文案对齐 md §二.3.4 → withdrawExpert → 「审核申请已撤回」+ 重拉', async () => {
    ElMessageBox.confirm.mockResolvedValueOnce()
    withdrawExpert.mockResolvedValueOnce({})
    await mount()
    rowBtn(rowEls()[2], '撤回').click()
    await flush()
    expect(ElMessageBox.confirm).toHaveBeenCalledWith(
      '「研究报告专家」当前处于审核中。撤回后回到修改前状态。',
      '撤回审核申请',
      expect.objectContaining({ confirmButtonText: '撤回申请' })
    )
    expect(withdrawExpert).toHaveBeenCalledWith(204)
    expect(ElMessage.success).toHaveBeenCalledWith('审核申请已撤回')
    expect(listExperts).toHaveBeenCalledTimes(2)
  })

  it('取消确认 → 不打接口', async () => {
    ElMessageBox.confirm.mockRejectedValueOnce('cancel')
    await mount()
    rowBtn(rowEls()[1], '删除').click()
    await flush()
    expect(deleteExpert).not.toHaveBeenCalled()
  })
})

/* ===== 2026-10-08 /test-audit 补缺口：类型筛选 / 类型列 / 地址栏 keyword / 抽屉【发布】接线 / 搜索框回车与清空 =====
 * 对齐 docs/PRD/数字员工管理端PRD/03能力/专家/prd.专家.md §一.1（专家类型筛选）/ §一.2（回车、切换即刷新）/
 * §二.1（专家类型列）/ §二.3.3 + §三.7（抽屉【发布】→ 版本管理侧栏）；yuepu#22（重复 query 参数不白屏）。 */
describe('AdminExperts 补缺口（2026-10-08）', () => {
  const selects = () => [...container.querySelectorAll('select.el-select')]

  it('专家类型筛选：占位「全部专家类型」，选项依次为 岗位私有 / 市场专家 / 通用专家（md §一.1）', async () => {
    await mount()
    const type = selects()[0]
    expect(type.dataset.placeholder).toBe('全部专家类型')
    expect([...type.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['岗位私有', '市场专家', '通用专家'])
  })

  it('专家类型选「市场专家」→ 立即重拉，listExperts 带 {type: PLATFORM}（md §一.2 切换即刷新）', async () => {
    await mount()
    const type = selects()[0]
    type.value = 'PLATFORM'
    type.dispatchEvent(new Event('change'))
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    expect(listExperts).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'PLATFORM' }))
  })

  it('「专家类型」列按行类型显示 岗位私有 / 市场专家 / 通用专家（md §二.1）', async () => {
    listExperts.mockResolvedValueOnce({
      list: [
        { ...EXPERTS[0], id: 401, type: 'POSITION' },
        { ...EXPERTS[0], id: 402, type: 'PLATFORM' },
        { ...EXPERTS[0], id: 403, type: 'SYSTEM_DEFAULT' }
      ],
      total: 3
    })
    await mount()
    const cell = (i) => rowEls()[i].querySelector('.el-table-column[data-label="专家类型"]').textContent.trim()
    expect([0, 1, 2].map(cell)).toEqual(['岗位私有', '市场专家', '通用专家'])
  })

  it('地址栏带 ?keyword=a 的单值 → 首拉即带 keyword:a，搜索框回显 a', async () => {
    routeState.query = { keyword: 'a' }
    await mount()
    expect(listExperts).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'a' }))
    expect(container.querySelector('.el-input__inner').value).toBe('a')
  })

  it('地址栏 keyword 重复成数组 [a, b] → 取第一个 a 查询，页面照常出行不崩（yuepu#22 防回归）', async () => {
    routeState.query = { keyword: ['a', 'b'] }
    await mount()
    expect(listExperts).toHaveBeenCalledTimes(1)
    expect(listExperts).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'a' }))
    expect(container.querySelector('.el-input__inner').value).toBe('a')
    expect(rowEls()).toHaveLength(3)
  })

  it('抽屉发 publish(detail) → 列表重拉，并打开版本管理侧栏且带该专家 id（md §二.3.3 / §三.7）', async () => {
    publishDetail.value = { ...EXPERTS[1], skillCount: 1 }
    await mount()
    rowBtn(rowEls()[1], '编辑').click()
    await nextTick()
    container.querySelector('.stub-publish').click()
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    const dlg = container.querySelector('.version-dialog')
    expect(dlg).not.toBeNull()
    expect(dlg.textContent).toBe('203')
  })

  it('搜索框输入关键词后按回车 → 按当前条件重拉，listExperts 带该 keyword（md §一.2）', async () => {
    await mount()
    const input = container.querySelector('.el-input__inner')
    input.value = '法务'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    expect(listExperts).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: '法务' }))
  })

  it('搜索框点清空 → 立即重拉，查询不再带 keyword（md §一.2）', async () => {
    routeState.query = { keyword: '法务' }
    await mount()
    expect(listExperts).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: '法务' }))
    container.querySelector('.el-input__clear').click()
    await flush()
    expect(listExperts).toHaveBeenCalledTimes(2)
    expect(listExperts.mock.calls[1][0]).not.toHaveProperty('keyword')
  })
})

describe('AdminExperts 强制回收（prd.专家.md §3.5.1：停用弹窗勾选项，与普通停用同走审核、原因必填、无二次确认）', () => {
  const rowOf = (name) => rowEls().find((el) => el.textContent.includes(name))
  const dlg = () => container.querySelector('.el-dialog')
  const confirmBtn = () => dlg().querySelector('[data-test="dd-confirm"]')
  async function openStopDialog(name = '经营分析专家') {
    rowBtn(rowOf(name), '停用').click()
    await flush()
  }
  async function tickForceRevoke(reason) {
    const cb = dlg().querySelector('input[type="checkbox"]')
    cb.checked = true
    cb.dispatchEvent(new Event('change'))
    await flush()
    if (reason != null) {
      const ta = dlg().querySelector('input.el-input__inner')
      ta.value = reason
      ta.dispatchEvent(new Event('input'))
      await flush()
    }
  }

  it('被专家团引用：普通停用正文追加缺员提示（不拦截）；勾选强制回收后影响范围写「已被 N 个专家团引用」（prd.专家团.md 四）', async () => {
    listTeamsReferencingExpert.mockResolvedValue([{ id: 301, name: '经营研究团', status: 'published' }, { id: 302, name: '知识问答团', status: 'published' }])
    unpublishExpert.mockResolvedValue({})
    await mount()
    await openStopDialog()
    expect(listTeamsReferencingExpert).toHaveBeenCalledWith(201)
    expect(dlg().querySelector('[data-test="dd-plain"]').textContent).toBe('停用「经营分析专家」需提交审核。审核通过前客户端仍可使用。\n该专家被 2 个专家团引用（经营研究团、知识问答团），停用后这些团在客户端将标「缺员」。')
    expect(confirmBtn().disabled).toBe(false)
    await tickForceRevoke()
    expect(dlg().textContent).toContain('当前已被 2 个专家团引用（引用关系保留，标记为「已回收」）')
  })

  it('已发布行不再有独立的【强制回收】按钮（入口并入【停用】弹窗）', async () => {
    await mount()
    expect(rowBtn(rowOf('经营分析专家'), '强制回收')).toBeUndefined()
  })

  it('点【停用】开弹窗：默认是普通停用（正文 + 【提交停用审核】）；确认 → unpublishExpert(id, 非强制) + 「已提交停用审核」', async () => {
    unpublishExpert.mockResolvedValueOnce({})
    await mount()
    await openStopDialog()
    expect(dlg().getAttribute('data-title')).toBe('停用专家')
    expect(dlg().querySelector('[data-test="dd-plain"]').textContent).toBe('停用「经营分析专家」需提交审核。审核通过前客户端仍可使用。')
    expect(confirmBtn().textContent.trim()).toBe('提交停用审核')
    confirmBtn().click()
    await flush()
    expect(unpublishExpert).toHaveBeenCalledWith(201, { forceRevoke: false, reason: '' })
    expect(ElMessage.success).toHaveBeenCalledWith('已提交停用审核')
    expect(dlg()).toBeNull() // 成功后关弹窗
  })

  it('专家被岗位引用（positionCount>0）时停用不拦截：默认弹窗无拦截文案、【提交停用审核】可点；勾选强制回收后同样可提交', async () => {
    const referenced = { ...EXPERTS[0], id: 303, name: '被引用专家', type: 'POSITION', positionCount: 3, status: 'published', pendingAction: null }
    listExperts.mockResolvedValue({ list: [referenced], total: 1 })
    unpublishExpert.mockResolvedValue({})
    await mount()
    await openStopDialog('被引用专家')
    expect(dlg().querySelector('[data-test="dd-blocked"]')).toBeNull()
    expect(confirmBtn().disabled).toBe(false)
    confirmBtn().click()
    await flush()
    expect(unpublishExpert).toHaveBeenLastCalledWith(303, { forceRevoke: false, reason: '' })

    await openStopDialog('被引用专家')
    await tickForceRevoke('引用也要回收')
    expect(dlg().querySelector('[data-test="dd-blocked"]')).toBeNull()
    confirmBtn().click()
    await flush()
    expect(unpublishExpert).toHaveBeenLastCalledWith(303, { forceRevoke: true, reason: '引用也要回收' })
  })

  it('勾选强制回收后出现红色警示：写明审核通过后生效且不可撤销，并点明“已召唤该专家的员工将失去它”；未勾选时没有该警示', async () => {
    await mount()
    await openStopDialog()
    expect(dlg().querySelector('[data-test="dd-danger"]')).toBeNull()
    await tickForceRevoke()
    const danger = dlg().querySelector('[data-test="dd-danger"]')
    expect(danger.textContent).toContain('已召唤该专家的员工将失去它')
    expect(danger.textContent).toContain('审核通过后生效')
  })

  // 待裁决（T5）：AdminExperts.vue 的 :ref-count 写死 0，专家弹窗永不列“已被 N 个岗位引用”；PRD 专家 §3.5.1 弹窗描述里也没有该影响范围句（技能 §3.5.1 有），
  // 判为设计取舍而非缺陷，故不钉 it.fails；如产品要求专家也展示，再把 positionCount 接给 :ref-count 并补用例。
  it('勾选「强制回收」：标题变「强制回收专家」、确认钮变【提交强制回收审核】；专家无影响范围引用清单', async () => {
    await mount()
    await openStopDialog()
    await tickForceRevoke()
    expect(dlg().getAttribute('data-title')).toBe('强制回收专家')
    expect(confirmBtn().textContent.trim()).toBe('提交强制回收审核')
    expect(dlg().textContent).not.toMatch(/当前已被 \d+ 个/) // 无「当前已被 N 个岗位引用」影响范围句
  })

  it('填原因提交 → unpublishExpert(id, { forceRevoke: true, reason }) + 「已提交强制回收审核」+ 关弹窗 + 重新取列表；不弹二次确认', async () => {
    unpublishExpert.mockResolvedValueOnce({})
    await mount()
    const before = listExperts.mock.calls.length
    await openStopDialog()
    await tickForceRevoke('专家知识库被污染')
    confirmBtn().click()
    await flush()
    expect(unpublishExpert).toHaveBeenCalledWith(201, { forceRevoke: true, reason: '专家知识库被污染' })
    expect(ElMessage.success).toHaveBeenCalledWith('已提交强制回收审核')
    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(dlg()).toBeNull()
    expect(listExperts.mock.calls.length).toBe(before + 1)
  })

  it('勾选后原因为空 → 弹窗内就地提示「请输入回收原因」，不调接口、弹窗不关', async () => {
    await mount()
    await openStopDialog()
    await tickForceRevoke()
    confirmBtn().click()
    await flush()
    expect(dlg().querySelector('[data-test="dd-error"]').textContent).toBe('请输入回收原因')
    expect(unpublishExpert).not.toHaveBeenCalled()
  })

  it('取消 → 不调接口、不弹成功提示、不重新取列表', async () => {
    await mount()
    const before = listExperts.mock.calls.length
    await openStopDialog()
    await tickForceRevoke('原因')
    ;[...dlg().querySelectorAll('.el-button')].find((b) => b.textContent.trim() === '取消').click()
    await flush()
    expect(unpublishExpert).not.toHaveBeenCalled()
    expect(ElMessage.success).not.toHaveBeenCalled()
    expect(listExperts.mock.calls.length).toBe(before)
  })

  it('接口失败 → 错误提示取 message 原文，弹窗保持打开便于重试；无 message → 兜底「提交强制回收失败」', async () => {
    unpublishExpert.mockRejectedValueOnce({ message: '该专家已有在途审核，请先撤回' })
    await mount()
    await openStopDialog()
    await tickForceRevoke('原因')
    confirmBtn().click()
    await flush()
    expect(ElMessage.error).toHaveBeenCalledWith('该专家已有在途审核，请先撤回')
    expect(dlg()).not.toBeNull()
    unpublishExpert.mockRejectedValueOnce(new Error(''))
    confirmBtn().click()
    await flush()
    expect(ElMessage.error).toHaveBeenLastCalledWith('提交强制回收失败')
    expect(ElMessage.success).not.toHaveBeenCalled()
  })

  it('未发布且带回收信息的行：状态列「未发布」旁出现「已回收」标签，悬停写明原因 / 操作人 / 时间；已发布行没有', async () => {
    const revoked = { reason: '专家知识库被污染', at: '2026-10-09 09:30', operator: 'admin' }
    listExperts.mockResolvedValue({ list: EXPERTS.map((e) => (e.id === 203 ? { ...e, revoked } : e)), total: 3 })
    await mount()
    const tag = rowOf('法务审阅专家').querySelector('.revoked-tag')
    expect(tag?.textContent).toBe('已回收')
    expect(tag.parentElement.getAttribute('data-tip')).toBe('回收原因：专家知识库被污染（admin · 2026-10-09 09:30）')
    expect(rowOf('经营分析专家').querySelector('.revoked-tag')).toBeNull()
    expect(rowOf('研究报告专家').querySelector('.revoked-tag')).toBeNull()
  })

  it('未发布但从未被回收（无回收信息）→ 不出现「已回收」标签', async () => {
    await mount()
    expect(rowOf('法务审阅专家').querySelector('.revoked-tag')).toBeNull()
  })
})
