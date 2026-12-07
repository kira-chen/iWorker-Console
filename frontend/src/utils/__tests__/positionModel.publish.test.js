// 2026-09-12 测试审计 T35：自 positionModel.test.js 拆出「发布」主题（对齐 md 岗位 §3.7 版本号 / §9.1 阻断校验 /
// §9.2 发布前检查弹窗）：版本号校验 / 发布告警归一 / computePublishCheck / computeCompletenessMissing / skillsRefOk。条目原样迁移，断言不改。
// 2026-09-21 负责人拍板：领用页文案必填（至少 1 条）、岗位图标必填、采集字段必填（至少 1 个），阻断项由六项扩为九项，夹具与断言随之补齐。
// 2026-11-12 产品优化需求-202611 修改点 1（R1）：取消 Agent，岗位直接引用技能。阻断项第 8 条由「Agent 与技能：至少配置 1 个 Agent，
// 且该 Agent 至少引用 1 个技能」改为「技能：至少引用 1 个技能」，校验失败不再定位到「技能」页签（该句已删）；发布前检查弹窗「Agent 与技能：存在 X 个
// 工具未验证」改为「技能：存在 X 个工具未验证」。夹具 agents[].skills[] 改为 skills[]；「多 Agent 有一个带技能即通过」随 Agent 取消删除。
import { describe, it, expect } from 'vitest'
import {
  validateVersionLabel,
  computePublishCheck,
  computeCompletenessMissing,
  claimNotesComplete,
  intakeFieldCount,
  skillsRefOk,
  normalizePublishWarnings,
  positionExpertIssues
} from '@/utils/positionModel'

describe('展示版本号（2026-09-02 起语义化 vX.Y.Z，取代旧 v001~v999 口径）', () => {
  it('合法 vX.Y.Z 通过；非法给样例报错', () => {
    expect(validateVersionLabel('v1.2.0')).toBeNull()
    expect(validateVersionLabel('v0.0.1')).toBeNull()
    expect(validateVersionLabel('v10.20.30')).toBeNull()
    // 空 / 旧三位数字格式 / 残段 / 无 v 前缀 均被拦，且报错含正确样例
    for (const bad of ['', 'v013', 'v1', 'v1.2', '1.2.0', 'vabc', 'v1.2.x']) {
      const err = validateVersionLabel(bad)
      expect(err).toBeTruthy()
      expect(err).toContain('v1.2.0')
    }
  })
})

describe('normalizePublishWarnings（发布告警归一，契约 §1.6.1）', () => {
  it('归一并单列 unhealthy_tool 类', () => {
    const w = normalizePublishWarnings([
      { type: 'unhealthy_tool', message: 'CRM 查询当前异常', detail: 'crm_query' },
      { type: 'intake_placeholder', message: '第 1 处 {{intake.xx}} 无对应采集字段' }
    ])
    expect(w.count).toBe(2)
    expect(w.unhealthy).toHaveLength(1)
    expect(w.unhealthy[0].label).toBe('引用了异常工具')
    expect(w.items[1].label).toBe('占位符无对应采集字段')
  })
  it('未知 type → 通用「提示」标签', () => {
    const w = normalizePublishWarnings([{ type: 'weird', message: 'x' }])
    expect(w.items[0].label).toBe('提示')
    expect(w.unhealthy).toHaveLength(0)
  })
  it('空 / 非数组安全返回', () => {
    expect(normalizePublishWarnings()).toEqual({ items: [], unhealthy: [], count: 0 })
    expect(normalizePublishWarnings(null).count).toBe(0)
    expect(normalizePublishWarnings('x').count).toBe(0)
  })
})

describe('computePublishCheck（发布前检查）', () => {
  // 2026-09-09 PRD 复核·G1（A1 / Q11 负责人新决策）：阻断项由 4 项扩到 md §9.1 六项——
  // 岗位名称 / 岗位描述 / 示例问题 3 条 / 岗位 SOP / 技能（≥1 个；原「Agent 与技能」，产品优化需求-202611 R1 改）/
  // 自动化任务（≥1 条）。此前「技能仅警告不阻断」的口径已被推翻。
  // 2026-09-21 负责人拍板再追加岗位图标（已选择）、领用页文案（≥1 条）、采集字段（≥1 个）→ 九项。
  const FULL = {
    name: '销售',
    icon: '▤',
    description: '负责销售',
    claimDescriptions: ['自动汇总经营数据'],
    positionSop: '1. 先看数据',
    intakeSchema: [{ label: '负责区域', key: 'region', type: 'text', required: true, options: [] }],
    exampleQuestions: ['q1', 'q2', 'q3'],
    skills: [{ skillId: 1 }],
    sampleTaskCount: 1
  }
  it('九项全满足 → blockingPassed=true；清单八行标签与文案（第 7 行为「技能」，产品优化需求-202611 修改点 1）', () => {
    const c = computePublishCheck({ ...FULL })
    expect(c.blockingPassed).toBe(true)
    expect(c.doneRatio).toBe(1)
    expect(c.items.map((i) => i.label)).toEqual(['岗位名称', '岗位图标', '领用页文案', '示例问题', '岗位 SOP', '采集字段', '技能', '自动化任务'])
    // 「技能」行通过态文案 PRD 未逐字规定（§9.2 只写了告警态），按代码现状「已引用技能」守住，防止回退成旧的「已配置 Agent 与技能」
    expect(c.items.map((i) => i.detail)).toEqual([
      '已填写"销售"', '已选择', '已填写', '3 个引导问题已填写', '岗位能力综述已填写', '已配置 1 个', '已引用技能', '已配置 1 条自动化任务'
    ])
    expect(c.warnings).toEqual([]) // 无未验证工具 → 不出「存在告警项」提示行
    expect(c.items.every((i) => i.blocking)).toBe(true) // 八行全为阻断项
  })
  it('采集字段缺（空数组 / 未传 / 只有无字段名的行）→ 硬阻断（2026-09-21 负责人拍板：必填至少 1 个，原不参与发布阻断）', () => {
    for (const intakeSchema of [[], undefined, [{ label: '', key: 'x', type: 'text' }, { label: '   ', type: 'text' }]]) {
      const c = computePublishCheck({ ...FULL, intakeSchema })
      const item = c.items.find((i) => i.key === 'intakeSchema')
      expect(item.blocking).toBe(true)
      expect(item.ok).toBe(false)
      expect(item.detail).toBe('至少配置 1 个采集字段')
      expect(c.blockingPassed).toBe(false)
    }
  })
  it('引用了已回收的技能 / 连接器（岗位 PRD §6.4 / §8）：每个对象一行硬阻断，文案「引用的「XX」已被回收，请移除后再发布」；无回收对象时清单不变', () => {
    const c = computePublishCheck({
      ...FULL,
      skills: [{ skillId: 1, name: '日报生成', revoked: { reason: 'r', at: 't', operator: 'o' } }, { skillId: 2, name: '正常技能', revoked: null }],
      revokedConnectors: ['报销系统 MCP', 'CRM 系统']
    })
    const rows = c.items.filter((i) => i.key.startsWith('revokedRef_'))
    expect(rows.map((r) => r.detail)).toEqual([
      '引用的「日报生成」已被回收，请移除后再发布',
      '引用的「报销系统 MCP」已被回收，请移除后再发布',
      '引用的「CRM 系统」已被回收，请移除后再发布'
    ])
    expect(rows.every((r) => r.blocking && !r.ok)).toBe(true)
    expect(c.blockingPassed).toBe(false)
    expect(computePublishCheck({ ...FULL }).items).toHaveLength(8) // 无回收对象：不多出行
  })
  it('采集字段只要有 1 个有效字段即通过（不要求填满 10 个），detail 报个数', () => {
    const c = computePublishCheck({ ...FULL, intakeSchema: [{ label: '区域', type: 'text' }, { label: '业务线', type: 'text' }, { label: '', type: 'text' }] })
    const item = c.items.find((i) => i.key === 'intakeSchema')
    expect(item.ok).toBe(true)
    expect(item.detail).toBe('已配置 2 个') // 无字段名的行不计
    expect(c.blockingPassed).toBe(true)
  })
  it('岗位图标缺（空串 / 未传 / 纯空白）→ 硬阻断（2026-09-21 负责人拍板：图标必填）', () => {
    for (const icon of ['', undefined, '   ']) {
      const c = computePublishCheck({ ...FULL, icon })
      const item = c.items.find((i) => i.key === 'icon')
      expect(item.blocking).toBe(true)
      expect(item.ok).toBe(false)
      expect(item.detail).toBe('请先选择岗位图标')
      expect(c.blockingPassed).toBe(false)
    }
  })
  it('领用页文案缺（空数组 / 未传 / 只有空白条）→ 硬阻断（2026-09-21 负责人拍板：必填至少 1 条）', () => {
    for (const claimDescriptions of [[], undefined, ['', '   ']]) {
      const c = computePublishCheck({ ...FULL, claimDescriptions })
      const item = c.items.find((i) => i.key === 'claimDescriptions')
      expect(item.blocking).toBe(true)
      expect(item.ok).toBe(false)
      expect(item.detail).toBe('请先填写领用页文案（至少 1 条）')
      expect(c.blockingPassed).toBe(false)
    }
  })
  it('领用页文案只要有 1 条非空即通过（不要求填满 6 条）', () => {
    const c = computePublishCheck({ ...FULL, claimDescriptions: ['', '第二条有内容'] })
    expect(c.items.find((i) => i.key === 'claimDescriptions').ok).toBe(true)
    expect(c.blockingPassed).toBe(true)
  })
  it('示例问题半填（少 1 条）→ 硬阻断', () => {
    const c = computePublishCheck({ ...FULL, exampleQuestions: ['q1', 'q2', ''] })
    const item = c.items.find((i) => i.key === 'exampleQuestions')
    expect(item.blocking).toBe(true)
    expect(item.ok).toBe(false)
    expect(c.blockingPassed).toBe(false)
  })
  it('示例问题缺字段（未传）→ 硬阻断', () => {
    const c = computePublishCheck({ ...FULL, exampleQuestions: undefined })
    expect(c.items.find((i) => i.key === 'exampleQuestions').ok).toBe(false)
    expect(c.blockingPassed).toBe(false)
  })
  it('示例问题 3 条全填 → 该项通过', () => {
    const c = computePublishCheck({ ...FULL, exampleQuestions: ['帮我查', '帮我生成', '最近'] })
    expect(c.items.find((i) => i.key === 'exampleQuestions').ok).toBe(true)
  })
  it('缺岗位名 / 缺描述 → 「岗位名称」行阻断并点名缺项', () => {
    let c = computePublishCheck({ ...FULL, name: '' })
    expect(c.blockingPassed).toBe(false)
    expect(c.items.find((i) => i.key === 'name').ok).toBe(false)
    expect(c.items.find((i) => i.key === 'name').detail).toBe('请先填写：岗位名称')
    c = computePublishCheck({ ...FULL, description: '' })
    expect(c.items.find((i) => i.key === 'name').detail).toBe('请先填写：岗位描述')
  })
  it('缺岗位 SOP → 阻断', () => {
    const c = computePublishCheck({ ...FULL, positionSop: '  ' })
    expect(c.items.find((i) => i.key === 'sop').ok).toBe(false)
    expect(c.blockingPassed).toBe(false)
  })
  it('未引用技能（空数组 / 未传）→ 「技能」行阻断，文案「至少引用 1 个技能」（产品优化需求-202611 修改点 1：阻断项第 8 条改为「技能：至少引用 1 个技能」）', () => {
    for (const skills of [[], undefined]) {
      const c = computePublishCheck({ ...FULL, skills })
      expect(c.blockingPassed).toBe(false)
      const item = c.items.find((i) => i.key === 'skills')
      expect(item.label).toBe('技能')
      expect(item.blocking).toBe(true)
      expect(item.ok).toBe(false)
      expect(item.detail).toBe('至少引用 1 个技能')
    }
  })
  it('自动化任务 0 条 → 阻断（md §7.9 / §9.1 第 9 条）', () => {
    for (const sampleTaskCount of [0, undefined]) {
      const c = computePublishCheck({ ...FULL, sampleTaskCount })
      expect(c.blockingPassed).toBe(false)
      const item = c.items.find((i) => i.key === 'sampleTasks')
      expect(item.blocking).toBe(true)
      expect(item.ok).toBe(false)
      expect(item.detail).toBe('至少配置 1 条自动化任务')
    }
  })
  it('单/多选无选项 → 不是独立的发布清单项（选项校验在抽屉保存时另拦；发布只看「至少 1 个采集字段」）', () => {
    const c = computePublishCheck({ ...FULL, intakeSchema: [{ type: 'single_select', label: '区域', options: [] }] })
    expect(c.items.find((i) => i.key === 'intake')).toBeUndefined()
    expect(c.blockingPassed).toBe(true)
  })
  it('异常工具 → 「技能」行附注「存在 X 个工具未验证，不阻断发布」并计入 warnings（工具异常本身不阻断；产品优化需求-202611 修改点 1 由「Agent 与技能」行改为「技能」行）', () => {
    const c = computePublishCheck({ ...FULL, unhealthyTools: ['crm'] })
    expect(c.blockingPassed).toBe(true) // 已引用技能 → 阻断项通过；未验证工具只是告警
    expect(c.warnings.length).toBe(1)
    expect(c.warnings[0]).toMatchObject({ key: 'skills', label: '技能', detail: '存在 1 个工具未验证，不阻断发布' })
  })
})

describe('computeCompletenessMissing（md §9.1 九项完整性校验 · 保存与发布共用）', () => {
  // 2026-09-09 PRD 复核·G1（A1 / Q11）：【发布岗位】按此数组硬阻断并定位页签；【保存】按同一数组出提示条不阻断。
  // 2026-09-21 负责人拍板：追加岗位图标（第 2 项）、领用页文案（第 4 项，均在人格页签）、采集字段（第 7 项，采集字段页签）。
  const FULL = {
    name: '销售', icon: '▤', description: '负责销售', claimDescriptions: ['自动汇总经营数据'], positionSop: '1. 先看数据',
    intakeSchema: [{ label: '负责区域', key: 'region', type: 'text' }],
    exampleQuestions: ['q1', 'q2', 'q3'],
    skills: [{ skillId: 1 }],
    sampleTaskCount: 2
  }
  it('九项齐备 → 空数组', () => {
    expect(computeCompletenessMissing(FULL)).toEqual([])
  })
  it('全空 → 九项按 md 列举顺序全部返回，且各带所在页签（第 8 项「技能」不带页签 tab=null，产品优化需求-202611 修改点 1）', () => {
    const miss = computeCompletenessMissing({})
    expect(miss.map((i) => i.label)).toEqual(['岗位名称', '岗位图标', '岗位描述', '领用页文案', '3 条示例问题', '岗位 SOP', '采集字段', '技能', '自动化任务'])
    expect(miss.map((i) => i.tab)).toEqual(['persona', 'persona', 'persona', 'persona', 'persona', 'persona', 'intake', null, 'tasks'])
  })
  it('逐项缺失只报该项', () => {
    expect(computeCompletenessMissing({ ...FULL, name: '  ' }).map((i) => i.key)).toEqual(['name'])
    expect(computeCompletenessMissing({ ...FULL, icon: '' }).map((i) => i.key)).toEqual(['icon'])
    expect(computeCompletenessMissing({ ...FULL, icon: '  ' }).map((i) => i.key)).toEqual(['icon'])
    expect(computeCompletenessMissing({ ...FULL, description: '' }).map((i) => i.key)).toEqual(['description'])
    expect(computeCompletenessMissing({ ...FULL, intakeSchema: [] }).map((i) => i.key)).toEqual(['intakeSchema'])
    expect(computeCompletenessMissing({ ...FULL, intakeSchema: [{ label: '  ' }] }).map((i) => i.key)).toEqual(['intakeSchema'])
    expect(computeCompletenessMissing({ ...FULL, claimDescriptions: [] }).map((i) => i.key)).toEqual(['claimDescriptions'])
    expect(computeCompletenessMissing({ ...FULL, claimDescriptions: ['  '] }).map((i) => i.key)).toEqual(['claimDescriptions'])
    expect(computeCompletenessMissing({ ...FULL, exampleQuestions: ['q1', '', 'q3'] }).map((i) => i.key)).toEqual(['exampleQuestions'])
    expect(computeCompletenessMissing({ ...FULL, positionSop: '' }).map((i) => i.key)).toEqual(['positionSop'])
    expect(computeCompletenessMissing({ ...FULL, skills: [] }).map((i) => i.key)).toEqual(['skills'])
    expect(computeCompletenessMissing({ ...FULL, sampleTaskCount: 0 }).map((i) => i.key)).toEqual(['sampleTasks'])
  })
  it('与 computePublishCheck 口径一致：missing 为空 ⇔ blockingPassed', () => {
    expect(computePublishCheck(FULL).blockingPassed).toBe(computeCompletenessMissing(FULL).length === 0)
    const partial = { ...FULL, sampleTaskCount: 0 }
    expect(computePublishCheck(partial).blockingPassed).toBe(computeCompletenessMissing(partial).length === 0)
  })
})

describe('claimNotesComplete（领用页文案必填：至少 1 条非空）', () => {
  it('空 / 非数组 / 全空白 → false；任一条有内容 → true', () => {
    expect(claimNotesComplete()).toBe(false)
    expect(claimNotesComplete(null)).toBe(false)
    expect(claimNotesComplete([])).toBe(false)
    expect(claimNotesComplete(['', '  ', null])).toBe(false)
    expect(claimNotesComplete(['', '有内容'])).toBe(true)
  })
})

describe('intakeFieldCount（采集字段必填：至少 1 个有字段名的字段）', () => {
  it('非数组 / 空数组 / 无字段名行 → 0；只数有字段名的行', () => {
    expect(intakeFieldCount()).toBe(0)
    expect(intakeFieldCount(null)).toBe(0)
    expect(intakeFieldCount([])).toBe(0)
    expect(intakeFieldCount([{ label: '' }, { label: '  ' }, {}, null])).toBe(0)
    expect(intakeFieldCount([{ label: '区域' }, { label: '' }, { label: '业务线' }])).toBe(2)
  })
})

describe('skillsRefOk（md §9.1 第 8 条，产品优化需求-202611 修改点 1 改为「技能：至少引用 1 个技能」）', () => {
  it('未传 / 非数组 / 空数组 → false；引用了 1 个技能 → true', () => {
    expect(skillsRefOk()).toBe(false)
    expect(skillsRefOk(null)).toBe(false)
    expect(skillsRefOk([])).toBe(false)
    expect(skillsRefOk([{ skillId: 1 }])).toBe(true)
  })
  it('悬空引用（技能本体已被删除，VO 标 deleted）不算数：只剩悬空引用 → false，另有一个有效引用 → true（待办 yuepu#9⑤）', () => {
    expect(skillsRefOk([{ skillId: 9, deleted: true }])).toBe(false)
    expect(skillsRefOk([{ skillId: 9, deleted: true }, { skillId: 1, deleted: false }])).toBe(true)
  })
})

describe('positionExpertIssues：自动化任务执行对象不可用的动态阻断行（md §9.1 末段，R13-6 去掉「没设主理人」）', () => {
  it('执行对象不可用 → 一行「自动化任务「任务名」的执行对象「名称」已不可用（停用、回收或缺员），请重新选择」，不再写「没设主理人」', () => {
    const rows = positionExpertIssues([], [], [{ taskName: '周度复盘', targetName: '经营复盘团' }])
    expect(rows).toHaveLength(1)
    expect(rows[0].detail).toBe('自动化任务「周度复盘」的执行对象「经营复盘团」已不可用（停用、回收或缺员），请重新选择')
    expect(rows[0].detail).not.toContain('主理人')
  })
})
