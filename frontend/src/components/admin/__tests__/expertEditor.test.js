// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

/**
 * ExpertEditor.vue 单测。
 * 2026-09-12 对齐 docs/PRD/数字员工管理端PRD/03能力/专家/prd.专家.md
 *   §三.1 三态抽屉 / §三.2 基本信息 / §三.3 示例问题 / §三.4 技能引用 / §三.5 知识库 / §三.6 时间信息 / §三.7 保存与关闭。
 * 本文件 el-drawer/el-form 为桩；真实挂载冒烟见 expertEditorSmoke.test.js。
 * 2026-09-01 PRD 对齐改造取代旧口径（原断言基于：先建后挂的 add/removeExpertSkill 弹窗选择器 /
 * 无分类无示例问题 / 编辑态才校验技能），本文件按新契约重写：
 * - 基本信息补「分类」必选；「专家帮你做」固定 3 条 + 【AI 生成】；
 * - 技能引用内嵌卡片勾选（默认收起前 2 + 展开更多；搜索；选择随 create/update 落库）；
 * - footer：新建=取消/创建专家，编辑=取消/发布/保存；【发布】静默保存后 emit publish 并收抽屉；
 * - toast：创建「专家已创建」、保存「专家配置已保存」；
 * - 只读查看态（原型 openExpertViewer）：状态/分类/编号示例问题/技能引用 N 个技能/底部时间条/仅【关闭】。
 *
 * 2026-09-04 PRD-20260903 对齐（基准=新交互原型最终覆写态）按新口径更新：
 * - 【AI 生成】改统一 AI 实况生成机制（源=简介：空禁用+title、生成中… 500ms、本地模板 3 条、
 *   toast「AI 内容已生成，请确认后保存」）；
 * - 基本信息新增「背景色」必填（7 色板单选，默认 #DCF5E4，字段顺序 图标→背景色→简介）；
 * - 示例问题校验收紧（专用 toast + 空框标红 + focus 首个空输入框 + 区标题红星）；
 * - 技能引用区后只读「知识库」区块（既有 listKnowledgeBases 只读接口 + 可见范围过滤 +
 *   默认露 2 行/展开更多（N）/搜索；查看/检索测试跳知识库路由带参）。
 *
 * 2026-11-09 按《产品优化需求-202611》R2 / R13 草案更新：
 * - 「所属岗位」只读：展示引用本专家的岗位名 + 灰字「在岗位详情「专家与专家团」页签维护」，新建不选岗位，payload 不带 positionIds；
 * - 知识库区：岗位私有专家另含所属岗位的岗位知识库，名称旁标「企业 / 专家 / 岗位」。
 *
 * 2026-11-10 专家按类型引用技能：
 * - 区标题「技能引用」；候选按专家类型取（listExpertSkillCandidates({ expertType })）：岗位私有专家 = 岗位私有 + 市场 + 通用技能，
 *   市场 / 通用专家 = 市场 + 通用技能；新建先选类型才有候选（未选显「请先选择专家类型」），编辑 / 查看 / 快照按专家自身类型取；
 * - 新建时切换类型，超出新范围的已选技能被取消并 info 提示；技能卡标类型（岗位私有 / 市场技能 / 通用技能）；
 * - 发布门文案「至少引用 1 个技能才能发布」，汇总「已选择 X 个 · 共 Y 个技能」。
 */

const getExpert = vi.fn()
const createExpert = vi.fn()
const updateExpert = vi.fn()
const listExpertSkillCandidates = vi.fn()
vi.mock('@/api/domainExpert', () => ({
  getExpert: (...a) => getExpert(...a),
  createExpert: (...a) => createExpert(...a),
  updateExpert: (...a) => updateExpert(...a),
  listExpertSkillCandidates: (...a) => listExpertSkillCandidates(...a)
}))

// 只读「知识库」区块数据源（既有只读接口，签名不动）
const listKnowledgeBases = vi.fn()
vi.mock('@/api/knowledgeBase', () => ({
  listKnowledgeBases: (...a) => listKnowledgeBases(...a)
}))

// 「查看/检索测试」跳知识库模块路由。
// createRouter/createWebHistory 补最小桩：ExpertEditor 的间接依赖链会加载真实 src/router/index.js
//（request.js → router），整模块 mock 后需喂它能跑通的工厂函数。
const routerPush = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush }),
  createRouter: () => ({ beforeEach: vi.fn(), afterEach: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  createWebHistory: () => ({})
}))

const ElMessage = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() })
vi.mock('element-plus', () => ({ ElMessage }))

vi.mock('@/components/position/IconPickerPopover.vue', () => ({
  default: {
    name: 'IconPickerPopover',
    props: ['icon', 'positionName'],
    emits: ['pick'],
    template: '<div class="icon-picker" @click="$emit(\'pick\', { icon: \'🧑\' })">{{ icon }}</div>'
  }
}))
vi.mock('@/components/position/SkillMilkdownEditor.vue', () => ({
  default: {
    name: 'SkillMilkdownEditor',
    props: ['modelValue', 'height', 'readonly', 'placeholder'],
    emits: ['update:modelValue'],
    // data-height 供 E2③「编辑器高度 282」断言（真组件同名 height prop）
    template: '<textarea class="soul-mde" :data-height="height" :readonly="readonly" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  }
}))
vi.mock('@/components/StatusTag.vue', () => ({
  default: { name: 'StatusTag', props: ['type'], template: '<span class="status-tag"><slot /></span>' }
}))
// E4（2026-09-09 原型复刻批次 3C）：【检索测试】就地叠弹窗，不再收抽屉跳路由
vi.mock('@/components/admin/KnowledgeSearchDialog.vue', () => ({
  default: {
    name: 'KnowledgeSearchDialog',
    props: ['visible', 'kb'],
    template: '<div class="stub-kb-search" :data-visible="String(visible)" :data-kb="kb?.id || \'\'" />'
  }
}))

const ExpertEditor = (await import('@/components/admin/ExpertEditor.vue')).default

/* ---------- stubs ---------- */
const passthrough = (tag, cls = tag) => ({ name: tag, template: `<div class="${cls}"><slot /></div>` })
const elDrawer = {
  name: 'el-drawer',
  props: ['modelValue', 'title'],
  template: '<div class="el-drawer" v-if="modelValue"><div class="dr-title"><slot name="header">{{ title }}</slot></div><slot /><div class="dr-footer"><slot name="footer" /></div></div>'
  // 注：DrawerEditor 的 #extra 插槽内容（检索测试弹窗）由默认插槽透传，此桩的 <slot /> 已覆盖
}
const elInput = {
  name: 'el-input',
  props: { modelValue: { default: '' }, disabled: Boolean, placeholder: String },
  emits: ['update:modelValue', 'input'],
  // focus 供「示例问题校验失败 focus 首个空输入框」断言（真 el-input 同名公开方法）
  methods: {
    focus() {
      this.$el?.focus?.()
    }
  },
  template: '<input class="el-input" :disabled="disabled" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value); $emit(\'input\', $event.target.value)" />'
}
// 单选：原生 select 的 value；multiple：读全部已选 option，并按 data-num 还原数字值（真 el-select 回吐原始值，
// 而 option 元素上只有字符串），当前选中值同时写到 data-values 供断言回填结果。
const elSelect = {
  name: 'el-select',
  props: { modelValue: { default: '' }, disabled: Boolean, multiple: Boolean },
  emits: ['update:modelValue', 'change'],
  methods: {
    onChange(e) {
      const v = this.multiple
        ? [...e.target.selectedOptions].map((o) => (o.dataset.num ? Number(o.value) : o.value))
        : e.target.value
      this.$emit('update:modelValue', v)
      this.$emit('change', v)
    }
  },
  template:
    '<select class="el-select" :multiple="multiple" :disabled="disabled" :data-values="multiple ? JSON.stringify(modelValue) : undefined"' +
    ' v-bind="multiple ? {} : { value: modelValue }" @change="onChange"><slot /></select>'
}
const elOption = {
  name: 'el-option',
  props: ['label', 'value'],
  template: '<option :value="value" :data-num="typeof value === \'number\' ? \'1\' : undefined">{{ label }}</option>'
}
const elButton = {
  name: 'el-button',
  props: { disabled: Boolean, loading: Boolean, type: String },
  emits: ['click'],
  template: '<button class="el-button" :disabled="disabled" :data-type="type" @click="!disabled && $emit(\'click\')"><slot /></button>'
}
const elFormItem = { name: 'el-form-item', props: ['label', 'error'], template: '<div class="el-form-item"><label>{{ label }}</label><slot /><span class="fi-err">{{ error }}</span></div>' }
// 分段单选（专家类型）：group 用 provide 把选中动作交给按钮；按钮 data-value / 组 data-value / data-disabled 供断言
const elRadioGroup = {
  name: 'el-radio-group',
  props: { modelValue: { default: '' }, disabled: Boolean },
  emits: ['update:modelValue', 'change'],
  provide() {
    return { radioSelect: (v) => { if (this.disabled) return; this.$emit('update:modelValue', v); this.$emit('change', v) } }
  },
  template: `<div class="el-radio-group" :data-value="modelValue" :data-disabled="disabled ? '1' : undefined"><slot /></div>`
}
const elRadioButton = {
  name: 'el-radio-button',
  props: ['value'],
  inject: ['radioSelect'],
  template: '<button type="button" class="el-radio-button" :data-value="value" @click="radioSelect(value)"><slot /></button>'
}
const elAlert = { name: 'el-alert', props: ['title', 'description', 'type'], template: '<div class="el-alert">{{ title }}{{ description }}</div>' }

let app, container, visibleSpy, savedSpy, publishSpy, propsState
async function mount(props = {}) {
  container = document.createElement('div')
  document.body.appendChild(container)
  visibleSpy = vi.fn()
  savedSpy = vi.fn()
  publishSpy = vi.fn()
  // 入参放进 reactive，个别用例要在挂载后改 expertId（模拟列表页编辑器常驻、切换对象）
  propsState = reactive({ visible: true, expertId: null, ...props })
  app = createApp({
    setup() {
      return () =>
        h(ExpertEditor, {
          'onUpdate:visible': visibleSpy,
          onSaved: savedSpy,
          onPublish: publishSpy,
          ...propsState
        })
    }
  })
  app.component('el-drawer', elDrawer)
  app.component('el-input', elInput)
  app.component('el-select', elSelect)
  app.component('el-option', elOption)
  app.component('el-button', elButton)
  app.component('el-form', passthrough('el-form'))
  app.component('el-form-item', elFormItem)
  app.component('el-alert', elAlert)
  app.component('el-radio-group', elRadioGroup)
  app.component('el-radio-button', elRadioButton)
  app.component('el-skeleton', passthrough('el-skeleton'))
  app.component('el-empty', passthrough('el-empty'))
  app.directive('loading', {})
  app.mount(container)
  await flush()
  return container
}
async function flush(n = 6) {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const btn = (text) => [...container.querySelectorAll('.el-button')].find((b) => b.textContent.trim() === text)
const inputs = () => [...container.querySelectorAll('.el-input')]
const errTexts = () => [...container.querySelectorAll('.fi-err, .ee-field-err')].map((e) => e.textContent).join('|')
const skillChecks = () => [...container.querySelectorAll('.ee-skill-check input[type="checkbox"]')]

async function type(el, value) {
  el.value = value
  el.dispatchEvent(new Event('input'))
  await flush(2)
}
async function selectCategory(value) {
  const sel = container.querySelector('select.el-select')
  sel.value = value
  sel.dispatchEvent(new Event('change'))
  await flush(2)
}
// 专家类型是分段单选：点对应按钮
async function selectType(value) {
  container.querySelector(`.el-radio-button[data-value="${value}"]`).click()
  await flush(2)
}
async function checkSkill(index, on = true) {
  const box = skillChecks()[index]
  box.checked = on
  box.dispatchEvent(new Event('change'))
  await flush(2)
}

/** 填满全部必填项（专家名/分类/类型/图标/简介/职责描述/3 条示例问题/≥1 技能）。 */
async function fillRequired(name = '新专家') {
  await type(inputs()[0], name) // 专家名
  await selectType('PLATFORM')
  await selectCategory('通用')
  container.querySelector('.icon-picker').click()
  await flush(2)
  await type(inputs()[1], '一句话简介') // 简介
  const mde = container.querySelector('.soul-mde')
  mde.value = '我是新专家'
  mde.dispatchEvent(new Event('input'))
  await flush(2)
  await type(inputs()[2], '问题一')
  await type(inputs()[3], '问题二')
  await type(inputs()[4], '问题三')
  await checkSkill(0)
}

// 技能候选（形状同 domainExpertMock.skillCandidatesFor）：市场 / 通用专家 = 市场 + 通用技能；岗位私有专家另含岗位私有技能
const CANDIDATES = [
  { id: 302, name: '经营数据分析', description: '读取经营数据并生成趋势分析和异常说明', category: '数据分析', type: 'PLATFORM' },
  { id: 304, name: '合同风险检查', description: '识别合同条款中的风险点并给出说明', category: '办公效率', type: 'PLATFORM' },
  { id: 303, name: '会议纪要整理', description: '提取会议结论、待办事项与责任人', category: '办公效率', type: 'SYSTEM_DEFAULT' }
]
const POSITION_CANDIDATES = [
  { id: 301, name: '日报周报生成', description: '根据工作记录自动整理日报与周报', category: '办公效率', type: 'POSITION' },
  ...CANDIDATES
]
/** 候选桩：同真实接口口径——按 expertType 给范围，没给类型返回空。 */
const candidatesFor = ({ expertType } = {}) =>
  Promise.resolve(expertType === 'POSITION' ? POSITION_CANDIDATES : expertType ? CANDIDATES : [])
/** 带了专家类型的候选请求（只看实参里的 expertType）。 */
const typedCandidateCalls = () => listExpertSkillCandidates.mock.calls.map(([p]) => p?.expertType).filter(Boolean)

// 可见范围过滤用知识库行（vo 形状；kb_pos 为 POSITION 型 → 专家不可见，任何态都不该出现）
const KBS = [
  { id: 'kb_1', name: '产品与解决方案库', description: '公司全线产品的规格书与典型案例', kbType: 'ENTERPRISE', scopeRefIds: [], status: 'PUBLISHED', pendingAction: null, docCount: 128, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }, { sourceType: 'UPLOAD', status: 'ENABLED' }, { sourceType: 'API', status: 'ENABLED' }] },
  { id: 'kb_2', name: '报价政策与折扣权限', description: '', kbType: 'ENTERPRISE', scopeRefIds: [], status: 'PUBLISHED', pendingAction: null, docCount: 46, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }] },
  // R3：可见范围多选、用专家模块真实 id——kb_6 同时给 201（本文件 DETAIL）和 204；kb_ex_other 只给 204，201 看不到
  { id: 'kb_6', name: '2026 产品白皮书库', description: '', kbType: 'EXPERT', scopeRefIds: [201, 204], status: 'DRAFT', pendingAction: null, docCount: 52, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }] },
  { id: 'kb_ex_other', name: '研究报告素材库', description: '', kbType: 'EXPERT', scopeRefIds: [204], status: 'PUBLISHED', pendingAction: null, docCount: 7, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }] },
  { id: 'kb_pos', name: '销售话术与异议处理', description: '', kbType: 'POSITION', scopeRefIds: [402], status: 'PUBLISHED', pendingAction: null, docCount: 312, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }] }
]

const DETAIL = {
  id: 201,
  name: '经营分析专家',
  category: '投资',
  type: 'PLATFORM',
  avatar: '▤',
  backgroundColor: '#DCF5E4',
  intro: '汇总经营数据',
  roleDesc: '你是一名经营分析专家。',
  status: 'published',
  pendingAction: null,
  latestVersionLabel: 'v2.3.0',
  createdAt: '2026-08-12T09:20:00+08:00',
  updatedAt: '2026-08-24T14:12:00+08:00',
  publishedAt: '2026-08-20T16:30:00+08:00',
  exampleQuestions: ['帮我生成一份行业调研报告', '帮我分析本月经营数据中的异常', '帮我整理一份管理层决策建议'],
  skillIds: [302, 304],
  skills: [
    { skillId: 302, name: '经营数据分析', description: '读取经营数据并生成趋势分析和异常说明', category: '数据分析', type: 'PLATFORM' },
    { skillId: 304, name: '合同风险检查', description: '识别合同条款中的风险点并给出说明', category: '办公效率', type: 'PLATFORM' }
  ]
}

beforeEach(() => {
  for (const fn of [getExpert, createExpert, updateExpert, listExpertSkillCandidates,
    listKnowledgeBases, routerPush,
    ElMessage.success, ElMessage.error, ElMessage.warning, ElMessage.info]) fn.mockReset()
  getExpert.mockResolvedValue({ ...DETAIL })
  listExpertSkillCandidates.mockImplementation(candidatesFor)
  listKnowledgeBases.mockResolvedValue({ list: KBS.map((k) => ({ ...k })), total: KBS.length })
})
afterEach(() => {
  vi.useRealTimers() // 2026-10-08：AI 生成用例用 fake timers，失败中断也在此还原，免得串到下一条
  app?.unmount()
  container?.remove()
})

describe('ExpertEditor — 新建', () => {
  it('标题「新建专家」+ 顶部说明条；footer =【取消】【创建专家】；选了专家类型即可勾选技能', async () => {
    await mount({ expertId: null })
    expect(container.querySelector('.dr-title').textContent).toContain('新建专家')
    expect(container.querySelector('.ee-note').textContent)
      .toBe('专家由多个技能组成。技能保持引用关系，技能更新后专家会同步使用最新内容。')
    expect(btn('取消')).toBeTruthy()
    expect(btn('创建专家')).toBeTruthy()
    expect(btn('发布')).toBeUndefined() // 发布仅编辑态
    // 内嵌候选可勾（不再是「先保存再挂技能」）；2026-11-10 起先选专家类型才出候选
    await selectType('PLATFORM')
    expect(skillChecks().length).toBeGreaterThan(0)
    expect(getExpert).not.toHaveBeenCalled()
  })

  it('必填项为空 → 各字段就地报错（含分类/图标/示例问题/技能），不打接口（md §三.7）', async () => {
    await mount({ expertId: null })
    btn('创建专家').click()
    await flush()
    expect(createExpert).not.toHaveBeenCalled()
    const errs = errTexts()
    expect(errs).toContain('请填写专家名')
    expect(errs).toContain('请选择专家分类')
    expect(errs).toContain('请选择专家类型') // 2026-10-08 补：md §三.7「专家类型未选提示"请选择专家类型"」
    expect(errs).toContain('请选择图标')
    expect(errs).toContain('请填写简介')
    expect(errs).toContain('请填写职责描述')
    expect(errs).toContain('请填写 3 条"专家帮你做"示例问题')
    expect(errs).toContain('请至少添加 1 个技能')
  })

  it('分类所有类型的专家都有且必选：不论选哪种专家类型，分类都在，空着创建 → 就地报错', async () => {
    await mount({ expertId: null })
    const labels = () => [...container.querySelectorAll('.el-form-item > label')].map((l) => l.textContent)
    expect(labels()).toContain('分类')
    for (const t of ['POSITION', 'SYSTEM_DEFAULT', 'PLATFORM']) {
      await selectType(t)
      expect(labels()).toContain('分类')
    }
    btn('创建专家').click()
    await flush()
    expect(errTexts()).toContain('请选择专家分类')
    expect(createExpert).not.toHaveBeenCalled()
  })

  // 2026-09-12 T43 · md §三.7「其余未通过时对应区域标红并提示"请先补齐必填项"」——
  // 示例问题已填满时走通用 toast（示例问题缺则走专用 toast，见「示例问题校验收紧」组）
  it('示例问题已填满、仅专家名缺 → toast「请先补齐必填项」+ 专家名就地红字，不打接口（md §三.7）', async () => {
    await mount({ expertId: null })
    await fillRequired('新专家')
    await type(inputs()[0], '') // 清空专家名
    btn('创建专家').click()
    await flush()
    expect(createExpert).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledWith('请先补齐必填项')
    expect(ElMessage.warning).not.toHaveBeenCalledWith('请填写 3 条"专家帮你做"示例问题')
    expect(errTexts()).toContain('请填写专家名')
  })

  // 2026-09-12 T55 · md §三.2「职责描述：必填，最多 2000 字符」（ExpertEditor.vue:375-377 软上限拦截）
  it('职责描述 2001 字 → 就地红字「职责描述最多 2000 个字符」（2026-09-18 待办 yuepu#5⑦文案统一，原「不超过 2000 字」）+ toast，不发 createExpert（md §三.2）', async () => {
    await mount({ expertId: null })
    await fillRequired('新专家')
    const mde = container.querySelector('.soul-mde')
    mde.value = '字'.repeat(2001)
    mde.dispatchEvent(new Event('input'))
    await flush(2)
    expect(container.querySelector('.ee-soul-count').textContent.replace(/\s/g, '')).toBe('2001/2000')
    btn('创建专家').click()
    await flush()
    expect(createExpert).not.toHaveBeenCalled()
    expect(errTexts()).toContain('职责描述最多 2000 个字符，当前 2001 个字符')
    expect(ElMessage.warning).toHaveBeenCalledWith('请先补齐必填项')
    // 恰好 2000 字放行
    mde.value = '字'.repeat(2000)
    mde.dispatchEvent(new Event('input'))
    await flush(2)
    createExpert.mockResolvedValueOnce({ ...DETAIL, id: 206, name: '新专家' })
    btn('创建专家').click()
    await flush()
    expect(createExpert).toHaveBeenCalledWith(expect.objectContaining({ roleDesc: '字'.repeat(2000) }))
  })

  it('填满创建 → createExpert 带分类/背景色/示例问题/skillIds → 「专家已创建」+ emit saved + 收抽屉', async () => {
    createExpert.mockResolvedValueOnce({ ...DETAIL, id: 205, name: '新专家' })
    await mount({ expertId: null })
    await fillRequired('  新专家  ')
    btn('创建专家').click()
    await flush()
    // 不带 positionIds：所属岗位由岗位侧引用维护（产品优化需求-202611 R13）
    expect(createExpert).toHaveBeenCalledWith({
      name: '新专家',
      category: '通用',
      type: 'PLATFORM',
      avatar: '🧑',
      backgroundColor: '#DCF5E4', // 背景色默认色随建落库
      intro: '一句话简介',
      roleDesc: '我是新专家',
      exampleQuestions: ['问题一', '问题二', '问题三'],
      skillIds: [302]
    })
    expect(ElMessage.success).toHaveBeenCalledWith('专家已创建')
    expect(savedSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 205 }))
    expect(visibleSpy).toHaveBeenCalledWith(false)
  })

  // 2026-09-18 已按 PRD 字面松绑「必须绑定」；2026-11-09 产品优化需求-202611 R13：新建时根本不再选岗位
  it('新建岗位私有专家不选岗位 → 创建成功，payload 不带 positionIds（R13）', async () => {
    createExpert.mockResolvedValueOnce({ ...DETAIL, id: 207, name: '新专家' })
    await mount({ expertId: null })
    await type(inputs()[0], '新专家')
    await selectCategory('通用')
    await selectType('POSITION')
    container.querySelector('.icon-picker').click()
    await flush(2)
    await type(inputs()[1], '一句话简介')
    const mde = container.querySelector('.soul-mde')
    mde.value = '我是新专家'
    mde.dispatchEvent(new Event('input'))
    await flush(2)
    await type(inputs()[2], '问题一')
    await type(inputs()[3], '问题二')
    await type(inputs()[4], '问题三')
    await checkSkill(0)
    expect(errTexts()).not.toContain('岗位')
    btn('创建专家').click()
    await flush()
    expect(createExpert).toHaveBeenCalledWith(expect.objectContaining({ type: 'POSITION' }))
    expect(createExpert.mock.calls[0][0]).not.toHaveProperty('positionIds')
    expect(ElMessage.success).toHaveBeenCalledWith('专家已创建')
  })

  // 2026-09-04 PRD-20260903 对齐：统一 AI 实况生成机制（取代旧「固定文案即填」断言）
  it('【AI 生成】实况机制：简介空→禁用+title「请先填写专家简介」；填简介→点击「生成中…」500ms 后按简介模板填 3 条 + toast', async () => {
    vi.useFakeTimers()
    try {
      await mount({ expertId: null })
      let ai = btn('AI 生成')
      expect(ai.disabled).toBe(true)
      expect(ai.getAttribute('title')).toBe('请先填写专家简介')

      await type(inputs()[1], '汇总经营数据') // 简介 = 生成源
      ai = btn('AI 生成')
      expect(ai.disabled).toBe(false)
      expect(ai.getAttribute('title')).toBeFalsy()

      ai.click()
      await flush(2)
      expect(btn('生成中…')).toBeTruthy() // 生成中态按钮文案
      expect(ElMessage.success).not.toHaveBeenCalled()

      vi.advanceTimersByTime(500)
      await flush(2)
      expect([inputs()[2], inputs()[3], inputs()[4]].map((i) => i.value)).toEqual([
        '请围绕"汇总经营数据"给出专业分析',
        '请基于"汇总经营数据"识别关键问题并提出建议',
        '请针对"汇总经营数据"整理一份可执行方案'
      ])
      expect(ElMessage.success).toHaveBeenCalledWith('AI 内容已生成，请确认后保存')
      expect(btn('AI 生成')).toBeTruthy() // 完成后按钮复原
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ExpertEditor — 背景色（md §三.2 L171：指定 7 色）', () => {
  const swatches = () => [...container.querySelectorAll('input[name="expertBackgroundColor"]')]

  it('固定 7 色板单选，默认选中 #DCF5E4；hint 文案；字段顺序 图标→背景色→简介（代码现状；md 列举顺序不约束布局，J11 批复 B）', async () => {
    await mount({ expertId: null })
    const radios = swatches()
    expect(radios.map((r) => r.value)).toEqual([
      '#FAE9DF', '#DCECF7', '#DCF5E4', '#E7E4F7', '#F7E6F2', '#F7EFCD', '#DDF0EF'
    ])
    expect(radios.filter((r) => r.checked).map((r) => r.value)).toEqual(['#DCF5E4'])
    expect(container.textContent).toContain('用于专家图标和客户端卡片背景，固定提供 7 种颜色')
    // 字段顺序：专家类型（分段选择，最前）→ 专家名 → 分类 → 图标 → 背景色 → 简介 → 职责描述
    const labels = [...container.querySelectorAll('.el-form-item > label')].map((l) => l.textContent)
    expect(labels).toEqual(['专家类型', '专家名', '分类', '图标', '背景色', '简介', '职责描述'])
  })

  /* 所属岗位（产品优化需求-202611 R13）：只读展示引用本专家的岗位名，在岗位详情「专家与专家团」页签维护，不再是多选下拉。
   * 岗位名由 loadPositionNames() 挂载即调真实 listPositions 解析（mock 走真实 200ms setTimeout，非微任务），
   * 需要真实等待——轮询而非固定 sleep，机器负载高时固定时长也可能不够，轮询到 3s 上限更稳。 */
  const positionField = () => container.querySelector('[data-testid="expert-positions"]')
  const positionTags = () => [...container.querySelectorAll('.ee-pos-tag')].map((t) => t.textContent.trim())
  async function positionNamesReady() {
    const deadline = Date.now() + 3000
    while (Date.now() < deadline && positionTags().some((t) => t.startsWith('岗位 #'))) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }

  it('专家类型=岗位私有 → 「所属岗位」只读：新建时没有岗位可选，显示「暂无岗位引用」+ 灰字「在岗位详情「专家与专家团」页签维护」', async () => {
    await mount({ expertId: null })
    expect(positionField()).toBeNull() // 未选类型 / 非岗位私有不展示
    await selectType('POSITION')
    const field = positionField()
    expect(field).toBeTruthy()
    expect(field.querySelector('select')).toBeNull() // 不再是下拉，不能增减
    expect(field.textContent).toContain('暂无岗位引用')
    expect(field.textContent).toContain('在岗位详情「专家与专家团」页签维护')
    await selectType('PLATFORM')
    expect(positionField()).toBeNull()
  })

  it('编辑态：岗位私有专家以标签只读展示引用本专家的岗位名；类型置灰不可改；保存 payload 不带 positionIds', async () => {
    getExpert.mockResolvedValue({ ...DETAIL, type: 'POSITION', positionIds: [401, 402] })
    await mount({ expertId: 201 })
    await positionNamesReady()
    expect(container.querySelector('.el-radio-group').dataset.disabled).toBe('1')
    expect(container.textContent).toContain('专家类型建成后不可更改')
    expect(positionTags()).toEqual(['经营分析岗', '客户成功岗'])
    expect(positionField().querySelector('select')).toBeNull()
    expect(positionField().textContent).not.toContain('暂无岗位引用')
    expect(positionField().textContent).toContain('在岗位详情「专家与专家团」页签维护')
    updateExpert.mockResolvedValueOnce({ ...DETAIL })
    btn('保存').click()
    await flush()
    expect(updateExpert).toHaveBeenCalledWith(201, expect.objectContaining({ type: 'POSITION' }))
    expect(updateExpert.mock.calls[0][1]).not.toHaveProperty('positionIds')
  })

  it('查看态（readonly）：同样只读展示岗位名标签；没被岗位引用时显示「暂无岗位引用」', async () => {
    getExpert.mockResolvedValue({ ...DETAIL, type: 'POSITION', positionIds: [401] })
    await mount({ expertId: 201, readonly: true })
    await positionNamesReady()
    expect(positionTags()).toEqual(['经营分析岗'])
    app.unmount()
    container.remove()
    getExpert.mockResolvedValue({ ...DETAIL, type: 'POSITION', positionIds: [] })
    await mount({ expertId: 201, readonly: true })
    expect(positionTags()).toEqual([])
    expect(positionField().textContent).toContain('暂无岗位引用')
  })

  it('选色落表单并随创建提交；图标预览容器 --ee-bg 实时同步', async () => {
    createExpert.mockResolvedValueOnce({ ...DETAIL, id: 205, name: '新专家' })
    await mount({ expertId: null })
    const target = swatches().find((r) => r.value === '#FAE9DF')
    target.checked = true
    target.dispatchEvent(new Event('change'))
    await flush(2)
    expect(swatches().filter((r) => r.checked).map((r) => r.value)).toEqual(['#FAE9DF'])
    expect(container.querySelector('.ee-icon-wrap').getAttribute('style')).toContain('#FAE9DF')
    await fillRequired('新专家')
    btn('创建专家').click()
    await flush()
    expect(createExpert).toHaveBeenCalledWith(expect.objectContaining({ backgroundColor: '#FAE9DF' }))
  })

  it('编辑态回填详情背景色', async () => {
    getExpert.mockResolvedValueOnce({ ...DETAIL, backgroundColor: '#E7E4F7' })
    await mount({ expertId: 201 })
    expect(swatches().filter((r) => r.checked).map((r) => r.value)).toEqual(['#E7E4F7'])
  })
})

describe('ExpertEditor — 抽屉内部形态（md §三.1/§三.2：分区卡片 + 图标行；2026-09-09 批次 3C 落地）', () => {
  it('E1：四个分区平铺改为 .section-card 分区卡，且「专家帮你做」并入基本信息卡内作子分区（不再是独立卡）', async () => {
    await mount({ expertId: 201 })
    // 编辑态卡：基本信息 / 技能引用 / 知识库（「专家帮你做」已并入第一张卡）
    const cards = [...container.querySelectorAll('.section-card')]
    const cardTitles = cards.map((c) => c.querySelector(':scope > .section-title')?.textContent.trim().split(/\s+/)[0])
    expect(cardTitles).toEqual(['基本信息', '技能引用', '知识库'])
    // 「专家帮你做」在基本信息卡内的子分区里，不再自成一卡
    const sub = container.querySelector('.ee-basic-subsection')
    expect(sub).toBeTruthy()
    expect(sub.textContent).toContain('专家帮你做')
    expect(cards[0].contains(sub)).toBe(true)
  })

  it('E1：只读查看态三段同样卡片化（基本信息 / 技能引用 / 知识库，与编辑态一致）', async () => {
    await mount({ expertId: 201, readonly: true })
    const titles = [...container.querySelectorAll('.section-card > .section-title')].map((t) =>
      t.textContent.trim().split(/\s+/)[0]
    )
    expect(titles).toEqual(['基本信息', '技能引用', '知识库'])
  })

  it('E2/C5：图标行是显式双按钮（IconField：预览块 +【从图标库选择】【上传图标】），不再是头像触发式 popover', async () => {
    await mount({ expertId: 201 })
    const row = container.querySelector('.ee-icon-wrap .icon-row')
    expect(row, '图标行应由 components/common/IconField.vue 渲染').toBeTruthy()
    expect(row.querySelector('[data-testid="icon-preview"]')).toBeTruthy()
    const labels = [...row.querySelectorAll('.el-button')].map((b) => b.textContent.trim())
    expect(labels).toEqual(['从图标库选择', '上传图标'])
  })

  it('E2③：职责描述编辑器高度 282px（无 md 条款，视觉守卫：工具栏 52 + 文本域 min-height 230）', async () => {
    await mount({ expertId: 201 })
    expect(container.querySelector('.soul-mde').dataset.height).toBe('282px')
  })
})

describe('ExpertEditor — 示例问题校验收紧（2026-09-04）', () => {
  it('区块标题带必填红星', async () => {
    await mount({ expertId: null })
    // 2026-09-09 原型复刻批次 3C · E1：区标题类名由 .ee-sec-head 换成共享层 .section-title（分区卡片化）
    const heads = [...container.querySelectorAll('.section-title')]
    const qHead = heads.find((h) => h.textContent.includes('专家帮你做'))
    expect(qHead.querySelector('.ee-req')).toBeTruthy()
    expect(qHead.querySelector('.ee-req').textContent).toBe('*')
  })

  it('3 条未全填保存 → 专用 toast『请填写 3 条"专家帮你做"示例问题』+ 空框标红 + focus 首个空输入框', async () => {
    await mount({ expertId: null })
    await fillRequired('新专家')
    await type(inputs()[3], '') // 清空第 2 条
    btn('创建专家').click()
    await flush()
    expect(createExpert).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledWith('请填写 3 条"专家帮你做"示例问题')
    // 仅空的那条标红
    expect(inputs()[3].classList.contains('ee-q-invalid')).toBe(true)
    expect(inputs()[2].classList.contains('ee-q-invalid')).toBe(false)
    // focus 首个空输入框
    expect(document.activeElement).toBe(inputs()[3])
  })
})

describe('ExpertEditor — 只读「知识库」区块（2026-09-04）', () => {
  const kbSec = () => container.querySelector('.ee-kb-sec')
  const kbRows = () => [...container.querySelectorAll('.ee-kb-row')]
  const kbBtn = (text) => [...kbSec().querySelectorAll('.el-button')].find((b) => b.textContent.trim() === text)

  it('技能引用区后渲染；副标题/表头五列（md §三.5）；编辑态按可见范围过滤（企业级 + 本专家专属，岗位级不可见）；默认露 2 行 + 展开更多（N）', async () => {
    await mount({ expertId: 201 })
    const sec = kbSec()
    expect(sec).toBeTruthy()
    // 位置：紧随技能引用区之后
    expect(sec.previousElementSibling.querySelector('.section-title').textContent).toContain('技能引用')
    expect(sec.textContent).toContain('当前专家可见范围内的知识库')
    for (const th of ['知识库名称', '数据源', '文档数量', '状态', '操作']) {
      expect(sec.textContent).toContain(th)
    }
    expect(listKnowledgeBases).toHaveBeenCalled()
    // 可见 3 行（kb_1/kb_2 企业级 + kb_6 可见范围含本专家 201），默认露 2 行
    expect(kbRows()).toHaveLength(2)
    expect(sec.textContent).not.toContain('销售话术与异议处理') // POSITION 型不可见
    const more = kbBtn('展开更多（1）')
    expect(more).toBeTruthy()
    more.click()
    await flush(2)
    expect(kbRows()).toHaveLength(3)
    expect(sec.textContent).toContain('2026 产品白皮书库')
    expect(kbBtn('收起')).toBeTruthy()
  })

  // R3：专家知识库可见范围多选，按「可见范围包含当前专家（真实专家 id）」过滤，不再靠写死的 ex_1 映射
  it('专家知识库按可见范围是否包含当前专家过滤：只给 204 的库 201 看不到；同时给 201、204 的库两人都看得到', async () => {
    await mount({ expertId: 201 })
    kbBtn('展开更多（1）').click()
    await flush(2)
    expect(kbSec().textContent).toContain('2026 产品白皮书库')
    expect(kbSec().textContent).not.toContain('研究报告素材库')
    app.unmount()
    container.remove()
    getExpert.mockResolvedValue({ ...DETAIL, id: 204, name: '研究报告专家' })
    await mount({ expertId: 204 })
    kbBtn('展开更多（2）').click()
    await flush(2)
    expect(kbSec().textContent).toContain('2026 产品白皮书库')
    expect(kbSec().textContent).toContain('研究报告素材库')
  })

  it('行内容：数据源连排 / 文档数量 / 状态；搜索过滤全量匹配并隐藏展开钮；无匹配显「没有匹配的知识库」', async () => {
    await mount({ expertId: 201 })
    const firstRow = kbRows()[0]
    expect(firstRow.textContent).toContain('产品与解决方案库')
    // 数据源连排复用站内 sourcesText 标准件口径（「上传 ×2 / API ×1」；分隔符以该 util 为准，归知识库批次）
    expect(firstRow.textContent).toContain('上传 ×2 / API ×1')
    expect(firstRow.textContent).toContain('128')
    expect(firstRow.textContent).toContain('已发布')
    // 搜索：命中的全量展示（不受默认 2 行限制），展开钮隐藏
    const search = [...container.querySelectorAll('.ee-kb-search .el-input')][0]
    await type(search, '白皮书')
    expect(kbRows()).toHaveLength(1)
    expect(kbRows()[0].textContent).toContain('2026 产品白皮书库')
    expect(kbBtn('展开更多（1）')).toBeUndefined()
    await type(search, '不存在的库')
    expect(kbRows()).toHaveLength(0)
    expect(kbSec().textContent).toContain('没有匹配的知识库')
  })

  it('「查看」→ 收抽屉并跳知识库路由带参（md §三.5；action/kbId 与消费端 KnowledgeBaseList 同键）', async () => {
    await mount({ expertId: 201 })
    const firstRow = kbRows()[0]
    const [view, test] = [...firstRow.querySelectorAll('.el-button')]
    expect(view.textContent.trim()).toBe('查看')
    expect(test.textContent.trim()).toBe('检索测试')
    view.click()
    await flush(2)
    expect(visibleSpy).toHaveBeenCalledWith(false)
    expect(routerPush).toHaveBeenCalledWith({
      name: 'AdminKnowledgeBase',
      query: { tab: 'kb', action: 'view', kbId: 'kb_1' }
    })
  })

  it('「检索测试」不收抽屉、不跳路由——就地在专家抽屉之上叠加检索测试弹窗（md §三.5）', async () => {
    await mount({ expertId: 201 })
    expect(container.querySelector('.stub-kb-search').dataset.visible).toBe('false')
    const [, test] = [...kbRows()[0].querySelectorAll('.el-button')]
    test.click()
    await flush(2)
    // 抽屉不收（不 emit update:visible false）、不发路由跳转
    expect(visibleSpy).not.toHaveBeenCalled()
    expect(routerPush).not.toHaveBeenCalled()
    // 弹窗就地打开并带上该行知识库
    const dlg = container.querySelector('.stub-kb-search')
    expect(dlg.dataset.visible).toBe('true')
    expect(dlg.dataset.kb).toBe('kb_1')
  })

  it('新建态：专家还没有 id，任何专家知识库的可见范围都不含它 → 仅企业级可见（2 行、无展开钮）；只读查看态同样渲染本区块', async () => {
    await mount({ expertId: null })
    expect(kbRows()).toHaveLength(2)
    expect(kbSec().textContent).not.toContain('展开更多')
    app.unmount(); container.remove()

    await mount({ expertId: 201, readonly: true })
    expect(kbSec()).not.toBeNull()
    expect(listKnowledgeBases).toHaveBeenCalledTimes(2) // 新建态 + 只读态各一次
  })

  // 产品优化需求-202611 R2 §3：岗位私有专家另展示可见范围为所属岗位的岗位知识库；名称旁标「企业 / 专家 / 岗位」
  it('岗位私有专家另展示所属岗位的岗位知识库（其它岗位的不展示）；市场专家看不到岗位知识库；名称旁标类型', async () => {
    const KB_401 = { id: 'kb_401', name: '经营分析指标口径库', description: '', kbType: 'POSITION', scopeRefIds: [404, 401], status: 'PUBLISHED', pendingAction: null, docCount: 9, sources: [{ sourceType: 'UPLOAD', status: 'ENABLED' }] }
    listKnowledgeBases.mockResolvedValue({ list: [...KBS, KB_401].map((k) => ({ ...k })), total: KBS.length + 1 })
    const typeOf = (name) => kbRows().find((r) => r.textContent.includes(name))?.querySelector('.ee-kb-type')?.textContent
    // 岗位私有、被 401 引用：企业 2 + 专家 1（kb_6 可见范围含 201）+ 岗位 1（kb_401 可见范围 [404, 401] 含 401）；
    // kb_pos 的可见范围 [402] 不含所属岗位，不展示
    getExpert.mockResolvedValue({ ...DETAIL, type: 'POSITION', positionIds: [401] })
    await mount({ expertId: 201 })
    kbBtn('展开更多（2）').click()
    await flush(2)
    expect(kbRows()).toHaveLength(4)
    expect(typeOf('经营分析指标口径库')).toBe('岗位')
    expect(typeOf('产品与解决方案库')).toBe('企业')
    expect(typeOf('2026 产品白皮书库')).toBe('专家')
    expect(kbSec().textContent).not.toContain('销售话术与异议处理')
    app.unmount()
    container.remove()
    // 市场专家（即使行上带了 positionIds 也不算）：不展示岗位知识库
    getExpert.mockResolvedValue({ ...DETAIL, type: 'PLATFORM', positionIds: [401] })
    await mount({ expertId: 201 })
    kbBtn('展开更多（1）').click()
    await flush(2)
    expect(kbRows()).toHaveLength(3)
    expect(kbSec().textContent).not.toContain('经营分析指标口径库')
  })
})

describe('ExpertEditor — 技能内嵌选择器', () => {
  it('默认收起前 2 个 + 【展开更多（1）】；展开后显 3 个 + 【收起】；汇总行实时', async () => {
    await mount({ expertId: null })
    await selectType('PLATFORM') // 市场专家：3 个候选（市场 + 通用技能）
    expect(skillChecks()).toHaveLength(2)
    expect(container.querySelector('.ee-sk-summary').textContent).toBe('已选择 0 个 · 共 3 个技能')
    const more = btn('展开更多（1）')
    expect(more).toBeTruthy()
    more.click()
    await flush(2)
    expect(skillChecks()).toHaveLength(3)
    expect(btn('收起')).toBeTruthy()
    await checkSkill(2)
    expect(container.querySelector('.ee-sk-summary').textContent).toBe('已选择 1 个 · 共 3 个技能')
  })

  it('搜索按名称/描述/分类过滤；无匹配显「没有匹配的技能」', async () => {
    await mount({ expertId: null })
    await selectType('PLATFORM')
    const search = inputs()[5] // 技能搜索框
    await type(search, '数据分析')
    expect(skillChecks()).toHaveLength(1)
    await type(search, '不存在的技能')
    expect(skillChecks()).toHaveLength(0)
    expect(container.querySelector('.ee-sk-empty').textContent.trim()).toBe('没有匹配的技能')
  })

})

/* ===== 2026-11-10 专家按类型引用技能 =====
 * 候选按专家类型取：岗位私有专家 = 岗位私有 + 市场 + 通用技能；市场专家、通用专家 = 市场 + 通用技能。
 * 新建先选类型再选技能；切换类型时超出新范围的已选技能被取消并提示；编辑 / 查看 / 审核快照按专家自身类型取候选。 */
describe('ExpertEditor — 技能引用按专家类型（2026-11-10）', () => {
  const skillSec = () =>
    [...container.querySelectorAll('.section-card')].find((c) => c.querySelector(':scope > .section-title')?.textContent.includes('技能引用'))
  const sub = () => skillSec().querySelector('.section-sub').textContent.trim()
  const summary = () => container.querySelector('.ee-sk-summary').textContent

  it('新建 · 还没选专家类型：副标题「先选择专家类型，再选择技能」、空态「请先选择专家类型」、无候选卡、搜索禁用；不按类型取候选', async () => {
    await mount({ expertId: null })
    expect(sub()).toBe('先选择专家类型，再选择技能')
    expect(skillSec().querySelector('.ee-sk-empty').textContent.trim()).toBe('请先选择专家类型')
    expect(skillChecks()).toHaveLength(0)
    expect(skillSec().querySelector('.ee-sk-search').disabled).toBe(true)
    expect(summary()).toBe('已选择 0 个 · 共 0 个技能')
    expect(typedCandidateCalls()).toEqual([])
  })

  it('新建 · 选了类型才按类型取候选：市场专家 / 通用专家 → 市场 + 通用技能；岗位私有 → 另含岗位私有技能；副标题随类型说明可引用范围', async () => {
    await mount({ expertId: null })
    await selectType('PLATFORM')
    expect(listExpertSkillCandidates).toHaveBeenLastCalledWith({ expertType: 'PLATFORM' })
    expect(sub()).toBe('可引用市场、通用技能，至少添加 1 个')
    expect(summary()).toBe('已选择 0 个 · 共 3 个技能')
    await selectType('POSITION')
    expect(listExpertSkillCandidates).toHaveBeenLastCalledWith({ expertType: 'POSITION' })
    expect(sub()).toBe('可引用岗位私有、市场、通用技能，至少添加 1 个')
    expect(summary()).toBe('已选择 0 个 · 共 4 个技能')
    await selectType('SYSTEM_DEFAULT')
    expect(listExpertSkillCandidates).toHaveBeenLastCalledWith({ expertType: 'SYSTEM_DEFAULT' })
    expect(sub()).toBe('可引用市场、通用技能，至少添加 1 个')
    expect(skillSec().querySelector('.ee-sk-search').disabled).toBe(false)
  })

  it('新建 · 岗位私有改成市场专家：已选的岗位私有技能被取消并提示「已取消 1 个不在「市场专家」可引用范围内的技能」，范围内的保留', async () => {
    await mount({ expertId: null })
    await selectType('POSITION')
    await checkSkill(0) // 301 日报周报生成（岗位私有）
    await checkSkill(1) // 302 经营数据分析（市场技能）
    expect(summary()).toBe('已选择 2 个 · 共 4 个技能')
    await selectType('PLATFORM')
    expect(ElMessage.info).toHaveBeenCalledWith('已取消 1 个不在「市场专家」可引用范围内的技能')
    expect(summary()).toBe('已选择 1 个 · 共 3 个技能')
    expect(skillChecks()[0].checked).toBe(true) // 302 仍勾选（市场专家候选首位）
    expect(skillSec().textContent).not.toContain('日报周报生成')
  })

  it('新建 · 切换类型时已选技能都在新范围内 → 不取消、不提示', async () => {
    await mount({ expertId: null })
    await selectType('PLATFORM')
    await checkSkill(0) // 302 经营数据分析（市场技能，岗位私有专家同样可引用）
    await selectType('POSITION')
    expect(ElMessage.info).not.toHaveBeenCalled()
    expect(summary()).toBe('已选择 1 个 · 共 4 个技能')
  })

  it('技能卡标技能类型：岗位私有 / 市场技能 / 通用技能', async () => {
    await mount({ expertId: null })
    await selectType('POSITION')
    btn('展开更多（2）').click()
    await flush(2)
    const cards = [...skillSec().querySelectorAll('.ee-skill-check')]
    expect(cards.map((c) => [c.querySelector('strong').textContent, c.querySelector('.ee-skill-type')?.textContent])).toEqual([
      ['日报周报生成', '岗位私有'],
      ['经营数据分析', '市场技能'],
      ['合同风险检查', '市场技能'],
      ['会议纪要整理', '通用技能']
    ])
  })

  it('编辑态：详情回来之后才按专家自身类型取候选（岗位私有专家 → 含岗位私有技能）', async () => {
    let release
    getExpert.mockImplementationOnce(() => new Promise((r) => { release = () => r({ ...DETAIL, type: 'POSITION' }) }))
    await mount({ expertId: 201 })
    expect(listExpertSkillCandidates).not.toHaveBeenCalled() // 类型未知前不取候选
    release()
    await flush()
    expect(typedCandidateCalls()).toEqual(['POSITION'])
    expect(summary()).toBe('已选择 2 个 · 共 4 个技能')
  })

  it('查看态与审核快照：同样按专家自身类型取候选（快照不实时拉详情）', async () => {
    getExpert.mockResolvedValue({ ...DETAIL, type: 'SYSTEM_DEFAULT' })
    await mount({ expertId: 201, readonly: true })
    expect(typedCandidateCalls()).toEqual(['SYSTEM_DEFAULT'])
    app.unmount()
    container.remove()
    listExpertSkillCandidates.mockClear()
    getExpert.mockClear()
    await mount({ expertId: 201, readonly: true, snapshotDetail: { ...DETAIL, type: 'POSITION' } })
    expect(getExpert).not.toHaveBeenCalled()
    expect(typedCandidateCalls()).toEqual(['POSITION'])
  })
})

describe('ExpertEditor — 编辑', () => {
  it('原分类已从字典删除时，必须重新选择分类才可保存', async () => {
    getExpert.mockResolvedValueOnce({ ...DETAIL, category: '已删除分类' })
    await mount({ expertId: 201 })
    expect(container.querySelector('select.el-select').value).toBe('')

    btn('保存').click()
    await flush()
    expect(errTexts()).toContain('请选择专家分类')
    expect(updateExpert).not.toHaveBeenCalled()

    await selectCategory('通用')
    btn('保存').click()
    await flush()
    expect(updateExpert).toHaveBeenCalledWith(201, expect.objectContaining({ category: '通用' }))
  })

  it('挂载拉详情回填（含分类/示例问题/技能勾选）；footer =【取消】【发布】【保存】', async () => {
    await mount({ expertId: 201 })
    expect(getExpert).toHaveBeenCalledWith(201)
    expect(container.querySelector('.dr-title').textContent).toContain('编辑专家')
    expect(inputs()[0].value).toBe('经营分析专家')
    expect(container.querySelector('select.el-select').value).toBe('投资')
    expect(inputs()[2].value).toBe('帮我生成一份行业调研报告')
    // 302 / 304 已勾选（默认收起态恰好展示前 2 个候选）
    expect(skillChecks()[0].checked).toBe(true)
    expect(skillChecks()[1].checked).toBe(true)
    expect(container.querySelector('.ee-sk-summary').textContent).toBe('已选择 2 个 · 共 3 个技能')
    expect(btn('取消')).toBeTruthy()
    expect(btn('发布')).toBeTruthy()
    expect(btn('保存')).toBeTruthy()
  })

  it('底部时间条：创建/最近更新/最近发布/最新版本', async () => {
    await mount({ expertId: 201 })
    const meta = container.querySelector('.ee-meta').textContent
    expect(meta).toContain('创建时间：')
    expect(meta).toContain('最近更新时间：')
    expect(meta).toContain('最近发布时间：')
    expect(meta).toContain('最新版本：v2.3.0')
  })

  it('保存 → updateExpert 全字段 → 「专家配置已保存」+ emit saved + 收抽屉', async () => {
    updateExpert.mockResolvedValueOnce({ ...DETAIL, name: '改名后' })
    await mount({ expertId: 201 })
    await type(inputs()[0], '改名后')
    btn('保存').click()
    await flush()
    expect(updateExpert).toHaveBeenCalledWith(201, {
      name: '改名后',
      category: '投资',
      type: 'PLATFORM',
      avatar: '▤',
      backgroundColor: '#DCF5E4',
      intro: '汇总经营数据',
      roleDesc: '你是一名经营分析专家。',
      exampleQuestions: DETAIL.exampleQuestions,
      skillIds: [302, 304]
    })
    expect(ElMessage.success).toHaveBeenCalledWith('专家配置已保存')
    expect(savedSpy).toHaveBeenCalled()
    expect(visibleSpy).toHaveBeenCalledWith(false)
  })

  it('重名等字段级错误 → 就地红框，不弹 toast', async () => {
    updateExpert.mockRejectedValueOnce({ field: 'name', message: '专家名已存在' })
    await mount({ expertId: 201 })
    btn('保存').click()
    await flush()
    expect(errTexts()).toContain('专家名已存在')
    expect(ElMessage.error).not.toHaveBeenCalled()
  })

  it('【发布】：静默自动保存（不弹保存 toast）→ 收抽屉 → emit publish 带最新详情', async () => {
    updateExpert.mockResolvedValueOnce({ ...DETAIL })
    await mount({ expertId: 201 })
    btn('发布').click()
    await flush()
    expect(updateExpert).toHaveBeenCalledTimes(1)
    expect(ElMessage.success).not.toHaveBeenCalled() // 静默保存
    expect(visibleSpy).toHaveBeenCalledWith(false)
    expect(publishSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 201 }))
  })

  it('【发布】0 技能 → 「至少引用 1 个技能才能发布」拦下 + 技能区就地红字，不保存不转交', async () => {
    getExpert.mockResolvedValueOnce({ ...DETAIL, skillIds: [], skills: [] })
    await mount({ expertId: 201 })
    btn('发布').click()
    await flush()
    expect(ElMessage.warning).toHaveBeenCalledWith('至少引用 1 个技能才能发布')
    expect(errTexts()).toContain('请至少添加 1 个技能')
    expect(updateExpert).not.toHaveBeenCalled()
    expect(publishSpy).not.toHaveBeenCalled()
  })

  // 2026-09-23 待办 yuepu#27：watch 只盯 visible 时，visible 不回落而 expertId 变了（新建保存后就地切编辑态、
  // 审核中心 GovObjectDetail 常驻渲染连看两个专家申请）不会重新 load，detail 残留上一个对象。
  it('抽屉开着时 expertId 变了 → 重新拉新对象并回填，不残留上一个专家的表单与状态', async () => {
    getExpert.mockImplementation((id) =>
      Promise.resolve({ ...DETAIL, id, name: id === 201 ? '经营分析专家' : '法务审阅专家', status: id === 201 ? 'published' : 'draft' })
    )
    await mount({ expertId: 201 })
    // 状态标签只认头部那枚 .status-tag（正文里知识库行也有「已发布」，不能用全文包含判断）
    const tag = () => container.querySelector('.status-tag')?.textContent.trim()
    expect(inputs()[0].value).toBe('经营分析专家')
    expect(tag()).toBe('已发布')
    propsState.expertId = 203
    await flush()
    expect(getExpert).toHaveBeenLastCalledWith(203)
    expect(inputs()[0].value).toBe('法务审阅专家')
    expect(tag()).toBe('未发布') // 状态标签跟着新对象走，不残留上一个的
  })

  it('切换对象后加载失败 → 不残留上一个对象的状态标签（detail 被清空）', async () => {
    await mount({ expertId: 201 })
    expect(container.querySelector('.status-tag')?.textContent.trim()).toBe('已发布')
    getExpert.mockRejectedValueOnce(new Error('炸了'))
    propsState.expertId = 203
    await flush()
    expect(container.textContent).toContain('重试')
    expect(container.querySelector('.status-tag')).toBeNull()
  })

  // yuepu#49①：自写 #footer 不走 DrawerEditor 的 submitBlocked，加载失败 / 加载中【保存】【发布】须自行置灰。
  const footerBtn = (text) =>
    [...container.querySelectorAll('.dr-footer .el-button')].find((b) => b.textContent.trim() === text)

  it('yuepu#49① 加载失败 → 页脚已渲染，且【保存】【发布】置灰（footerBlocked 的 loadError 分支）', async () => {
    getExpert.mockRejectedValueOnce(new Error('炸了'))
    await mount({ expertId: 201 })
    expect(container.textContent).toContain('重试') // 前提：确实处于加载失败态
    // 前提：页脚真渲染了（否则下面的置灰断言会因找不到按钮而空转）
    expect(footerBtn('取消')).toBeTruthy()
    for (const text of ['保存', '发布']) {
      const b = footerBtn(text)
      expect(b, text + ' 按钮应渲染').toBeTruthy()
      expect(b.disabled, text + ' 应置灰').toBe(true)
    }
  })

  it('yuepu#49① 加载中 → 【保存】【发布】置灰（footerBlocked 的 loading 分支），加载完成后恢复可点', async () => {
    let release
    getExpert.mockImplementationOnce(() => new Promise((r) => { release = () => r({ ...DETAIL }) }))
    await mount({ expertId: 201 })
    expect(container.querySelector('.el-skeleton')).toBeTruthy() // 前提：骨架屏 = 加载中
    expect(footerBtn('取消')).toBeTruthy()
    for (const text of ['保存', '发布']) {
      expect(footerBtn(text)?.disabled, text + ' 加载中应置灰').toBe(true)
    }
    release()
    await flush()
    for (const text of ['保存', '发布']) {
      expect(footerBtn(text)?.disabled, text + ' 加载完成应可点').toBe(false)
    }
  })

  it('yuepu#49① 切换对象后加载失败再点【保存】【发布】 → 都不得把上一个专家的表单写进当前专家', async () => {
    await mount({ expertId: 201 })
    expect(inputs()[0].value).toBe('经营分析专家')
    getExpert.mockRejectedValueOnce(new Error('炸了'))
    propsState.expertId = 203
    await flush()
    expect(container.textContent).toContain('重试') // 前提：203 加载失败
    for (const text of ['保存', '发布']) {
      expect(footerBtn(text)?.disabled, text + ' 应置灰').toBe(true)
      footerBtn(text)?.click()
    }
    await flush()
    expect(updateExpert).not.toHaveBeenCalled()
    expect(publishSpy).not.toHaveBeenCalled()
    expect(ElMessage.warning).not.toHaveBeenCalled() // 置灰即无反应，不是「校验不过」才没写
  })

  // resetForm(null) 与 footerBlocked 是两道独立防线：失败态表单区被「重试」空态替换、不可见，
  // 故此条直接读组件内部表单（setupState）确认上一个专家的值已被清空——即便页脚守卫失效也不会写错对象。
  it('yuepu#49① 加载失败 → 表单已被清空（resetForm(null)），不残留上一个专家的值', async () => {
    await mount({ expertId: 201 })
    const state = () => app._instance.subTree.component.setupState
    expect(state().form.name).toBe('经营分析专家') // 前提：201 已回填
    getExpert.mockRejectedValueOnce(new Error('炸了'))
    propsState.expertId = 203
    await flush()
    expect(container.textContent).toContain('重试')
    expect(state().form.name).toBe('')
    expect(state().form.skillIds).toEqual([])
  })

  it('快速连切两个对象：先发出的慢请求后返回也不覆盖最新对象（序号守卫）', async () => {
    let releaseSlow
    getExpert.mockImplementation((id) =>
      id === 201
        ? new Promise((r) => { releaseSlow = () => r({ ...DETAIL, id: 201, name: '慢的旧对象' }) })
        : Promise.resolve({ ...DETAIL, id, name: '最新对象' })
    )
    await mount({ expertId: 201 })
    propsState.expertId = 203
    await flush()
    expect(inputs()[0].value).toBe('最新对象')
    releaseSlow()
    await flush()
    expect(inputs()[0].value).toBe('最新对象')
  })

  it('加载失败 → 空态 + 重试', async () => {
    getExpert.mockRejectedValueOnce(new Error('炸了'))
    await mount({ expertId: 201 })
    expect(container.querySelector('.el-empty')).toBeTruthy()
    expect(container.textContent).toContain('重试')
  })
})

describe('ExpertEditor — 只读查看（md §三.1「查看」：标题「查看专家」、全部只读、底部仅【关闭】）', () => {
  it('标题「查看专家」：展示状态/分类、示例问题、技能引用、时间条；footer 仅【关闭】，所有字段禁用', async () => {
    await mount({ expertId: 201, readonly: true })
    expect(container.querySelector('.dr-title').textContent).toContain('查看专家')
    expect(container.textContent).toContain('已发布')
    expect(container.textContent).toContain('投资')
    // 示例问题回填到输入框（disabled）
    expect(inputs()[2].value).toBe('帮我生成一份行业调研报告')
    expect(inputs()[2].disabled).toBe(true)
    expect(container.textContent).toContain('已选择 2 个 · 共 3 个技能')
    expect(container.textContent).toContain('经营数据分析')
    expect(container.querySelector('.ee-meta').textContent).toContain('最新版本：v2.3.0')
    // 仅关闭：无保存/发布
    expect(btn('关闭')).toBeTruthy()
    expect(btn('保存')).toBeUndefined()
    expect(btn('发布')).toBeUndefined()
    // 所有字段禁用
    expect(inputs()[0].disabled).toBe(true)
  })

  it('无技能引用 → 「已选择 0 个」汇总 + 无技能卡片', async () => {
    getExpert.mockResolvedValueOnce({ ...DETAIL, skillIds: [], skills: [] })
    await mount({ expertId: 201, readonly: true })
    expect(container.textContent).toContain('已选择 0 个 · 共 3 个技能')
  })
})

describe('ExpertEditor — 审核期锁定（兜底）', () => {
  it('审核中 → 锁定提示 + 表单禁用 + footer 无保存/发布', async () => {
    getExpert.mockResolvedValueOnce({ ...DETAIL, pendingAction: 'PUBLISH' })
    await mount({ expertId: 201 })
    expect(container.textContent).toContain('审核中，专家已锁定不可修改')
    expect(inputs()[0].disabled).toBe(true)
    expect(container.querySelector('.soul-mde').readOnly).toBe(true)
    expect(btn('保存')).toBeUndefined()
    expect(btn('发布')).toBeUndefined()
    expect(btn('取消')).toBeTruthy()
  })
})

/* ===== 2026-10-08 /test-audit 补缺口：【AI 生成】中途换对象不回填 =====
 * 对齐 docs/PRD/数字员工管理端PRD/03能力/专家/prd.专家.md §三.3（【AI 生成】）；待办 yuepu#26：
 * 抽屉常驻挂载，500ms「生成中…」内切到另一个专家，A 的生成结果不得写进 B 的表单、不弹成功 toast。 */
describe('ExpertEditor — 【AI 生成】中途换对象（2026-10-08 补缺口 · yuepu#26）', () => {
  it('点【AI 生成】后 500ms 内改 expertId → 到点不回填新专家的示例问题、不弹「AI 内容已生成」', async () => {
    vi.useFakeTimers()
    getExpert.mockImplementation((id) =>
      Promise.resolve(id === 201
        ? { ...DETAIL }
        : { ...DETAIL, id, name: '法务审阅专家', intro: '辅助审阅合同', exampleQuestions: ['问甲', '问乙', '问丙'] })
    )
    await mount({ expertId: 201 })
    btn('AI 生成').click()
    await flush(2)
    expect(btn('生成中…')).toBeTruthy()
    propsState.expertId = 203
    await flush()
    expect(inputs()[0].value).toBe('法务审阅专家')
    vi.advanceTimersByTime(600)
    await flush(2)
    expect([inputs()[2], inputs()[3], inputs()[4]].map((i) => i.value)).toEqual(['问甲', '问乙', '问丙'])
    expect(ElMessage.success).not.toHaveBeenCalledWith('AI 内容已生成，请确认后保存')
  })

  it('点【AI 生成】后不换对象 → 500ms 到点按当前专家名生成 3 条并回填（对照组）', async () => {
    vi.useFakeTimers()
    await mount({ expertId: 201 })
    btn('AI 生成').click()
    await flush(2)
    vi.advanceTimersByTime(500)
    await flush(2)
    expect(inputs()[2].value).toBe('请围绕"经营分析专家"给出专业分析')
    expect(ElMessage.success).toHaveBeenCalledWith('AI 内容已生成，请确认后保存')
  })
})
