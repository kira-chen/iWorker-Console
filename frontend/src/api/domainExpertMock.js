/**
 * 专家模块内存 mock（demo 数据层，模式同 apiConnectorMock.js / positionMock.js；开关见 domainExpert.js）。
 *
 * 【覆盖范围（2026-09-01 PRD 对齐改造）】AdminExperts.vue 列表页 + ExpertEditor.vue 编辑/查看抽屉
 * 所调接口（含版本管理侧栏 versionAdapter 所调的 publish/withdraw/next-label/publications/delist/relist）。
 *
 * 种子数据照交互原型 v2 覆写态（expertRows L277-282 + expertSeeds L1039 分类/示例问题 +
 * expertMetaSeeds L692 创建/发布时间 + seededSelections L671 技能勾选）：
 * 专家 4 条 —— 经营分析专家 v2.3.0 已发布 / 企业知识助手 v1.6.0 已发布 /
 * 法务审阅专家 未发布无版本 / 研究报告专家 已发布 v1.1.0 + 新版审核中。
 *
 * 【技能候选】2026-11-10 起按专家类型给（见 skillCandidatesFor）：岗位私有专家可引用已发布的岗位私有 / 市场 / 通用技能，
 * 市场专家、通用专家可引用已发布的市场 / 通用技能。候选不在本文件另存种子，实时读 unifiedSkillMock（待办 yuepu#10③、#19①）。
 * 【所属岗位】R13 起由岗位侧「专家与专家团」页签引用维护（bindExpertToPosition / unbindExpertFromPosition），
 * createExpert / updateExpert 不再接收 positionIds，专家编辑页只读展示。
 * 专家分类选项不在本文件重复定义——同源取 fieldDictMock 的 expertCategory（字段字典单一真相源）。
 *
 * 状态口径（与岗位 positionMock 同构，展示层三态映射在页面做）：
 * - 本体 status: draft | published；pendingAction: PUBLISH | DELIST | null。
 * - 列表 status 筛选参数：'' | draft(未发布) | review(审核中) | published(已发布)（原型 expertStatus 下拉）。
 * - 版本历史「同一时间只能启用一个版本」：relist 启用某版本时其余 ACTIVE 自动转 DELISTED；
 *   最后一个启用版本不可禁用（原型 toggleHistory 护栏，页面按钮同步置灰）。
 * - 专家的版本禁用/启用按 **publicationId** 定位（与岗位按 version、技能按 version+通道 都不同，
 *   沿用 domainExpert.js 既有端点口径）。
 */
import { ApiError } from './request'
import { BIZ_QUESTION_MAX } from '@/utils/defValidate'
import { attachPersist } from './mockPersist'
import { getFieldOptionNames } from './fieldDictMock'
// 2026-09-09 收编：本地 nowIso（带 +08:00 本地 ISO）复制品改引 utils/datetime 单一真相
import { nowIsoLocal as nowIso } from '@/utils/datetime'
import { nextSnapshotKey, archiveSnapshot, findSnapshot } from './reviewSnapshotArchive'
// 2026-09-18 R1：提交发布 / 停用 → 审核中心 + 我的申请落行；撤回 → 摘行；审核落地前核对申请类型（见 reviewEnroll.js）
import { enrollReview, unenrollReview, publishActionOf, reviewActionMatches } from './reviewEnroll'
// 2026-09-20 待办 yuepu#6②：专家类型 / 所属岗位落数据层（口径同连接器三件套 mcpConnectorMock 等）
import { EXPERT_TYPE } from './expertTypes'
// 2026-09-23 待办 yuepu#10③（专家→技能方向）：技能候选/已引用技能详情改实时读 unifiedSkillMock，
// 不再是与技能模块脱钩的静态 SKILL_CANDIDATES；引用变化回写技能 expertRefNames（口径同
// positionMock.addSkillRefName/removeSkillRefNameIfUnused）。listSkillsSync 用同步导出——
// 本文件 toDetail 会被 seedReviewSnapshots 在模块初始化阶段同步调用，用不了 async。
// 2026-09-30 强制回收：回收原因校验 / 回收信息构造（共享底座）+ 落访问审计「管理端操作」
import { makeRevokedInfo, validateRevokeReason } from '@/utils/forceRevoke'
import { appendOpsRecord } from './accessAuditMock'
import { currentDemoUsername } from '@/utils/demoIdentity'
import { listSkillsSync, _getRaw as getRawSkill, _reset as resetSkillRaw } from './unifiedSkillMock'

const delay = (ms = 200) => new Promise((r) => setTimeout(r, ms))
const err = (message, field = null, code = 40000) => new ApiError({ code, message, field })

let expertSeq = 206

/* ---------------- 背景色（2026-09-04 PRD-20260903 新增字段，原型 expert-background-color 覆写） ----------------
 * 固定 7 色板；safeBackground 归一化（非法/缺失一律回落默认 #DCF5E4——旧持久化快照无此字段时
 * 读路径 toRow/toDetail 兜底补齐，写路径 create/update 落库前归一）。 */
export const EXPERT_BACKGROUND_COLORS = ['#FAE9DF', '#DCECF7', '#DCF5E4', '#E7E4F7', '#F7E6F2', '#F7EFCD', '#DDF0EF']
export const EXPERT_BACKGROUND_FALLBACK = '#DCF5E4'
const safeBackground = (v) =>
  /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toUpperCase() : EXPERT_BACKGROUND_FALLBACK

/* ---------------- 技能候选（2026-11-10 起按专家类型给；2026-09-23 待办 yuepu#10③ 起实时读技能模块） ---------------- */
// e.skillIds 历史上是数字（沿用旧 SKILL_CANDIDATES 的 id 口径）；unifiedSkillMock 真实 id 为
// 'sk_302' 形式，两侧靠 sk_ 前缀换算——本模块新建技能 id 均为 sk_${数字}（idSeq 起 400），换算安全。
const skillNumId = (rawId) => Number(String(rawId).replace(/^sk_/, ''))
const skillRawId = (numId) => `sk_${numId}`

/**
 * 各专家类型可引用的技能类型。面向全员的市场专家、通用专家不引用岗位私有技能——否则等于把只给某些岗位用的技能开放给所有员工。
 * 岗位私有专家能引用全部已发布的岗位私有技能，不限所属岗位引用的那些（岗位引用技能与专家引用技能是两套独立的引用关系）。
 */
const SKILL_TYPES_BY_EXPERT = {
  [EXPERT_TYPE.POSITION]: ['POSITION', 'PLATFORM', 'SYSTEM_DEFAULT'],
  [EXPERT_TYPE.PLATFORM]: ['PLATFORM', 'SYSTEM_DEFAULT'],
  [EXPERT_TYPE.SYSTEM_DEFAULT]: ['PLATFORM', 'SYSTEM_DEFAULT']
}

/** 技能候选：该专家类型可引用的已发布技能，实时读 unifiedSkillMock。没给专家类型（新建还没选）返回空。 */
function skillCandidatesFor(expertType) {
  const allowed = SKILL_TYPES_BY_EXPERT[expertType] || []
  return listSkillsSync()
    .filter((s) => allowed.includes(s.type) && s.status === 'published')
    .map((s) => ({ id: skillNumId(s.id), name: s.name, description: s.description, category: s.displayCategoryName || '', type: s.type }))
}

/** 引用变化后把专家名同步进技能 expertRefNames（unifiedSkillMock 单一真相，不复制本体）。 */
function addSkillRefName(skillId, expertName) {
  const raw = getRawSkill(skillRawId(skillId))
  if (raw && !(raw.expertRefNames || []).includes(expertName)) {
    resetSkillRaw(skillRawId(skillId), { expertRefNames: [...(raw.expertRefNames || []), expertName] })
  }
}
/** 本专家已不再引用该技能时，把专家名从技能 expertRefNames 摘掉。 */
function removeSkillRefNameIfUnused(e, skillId, stillUsed) {
  if (stillUsed) return
  const raw = getRawSkill(skillRawId(skillId))
  if (raw && (raw.expertRefNames || []).includes(e.name)) {
    resetSkillRaw(skillRawId(skillId), { expertRefNames: raw.expertRefNames.filter((n) => n !== e.name) })
  }
}
/** 整批同步：把 e.skillIds 从 from 改为 to，新增的补 expertRefNames、去掉的摘 expertRefNames。 */
function syncSkillRefNames(e, fromIds, toIds) {
  const from = new Set((fromIds || []).map(Number))
  const to = new Set((toIds || []).map(Number))
  for (const id of to) if (!from.has(id)) addSkillRefName(id, e.name)
  for (const id of from) if (!to.has(id)) removeSkillRefNameIfUnused(e, id, false)
}

/* ---------------- 专家种子（照原型 expertRows + expertSeeds + expertMetaSeeds） ---------------- */
function seedExperts() {
  return [
    {
      id: 201,
      name: '经营分析专家',
      intro: '汇总经营数据，识别异常并形成管理建议',
      avatar: '▤',
      backgroundColor: '#DCF5E4', // 2026-09-04 新增：原型种子无值，归一化结果=默认色
      type: EXPERT_TYPE.PLATFORM, // 2026-09-20 yuepu#6②：市场专家（被应用引用）
      positionIds: [],
      category: '投资',
      roleDesc: '你是一名经营分析专家。围绕收入、成本、效率和风险提供可追溯的分析结论。',
      exampleQuestions: ['帮我生成一份行业调研报告', '帮我分析本月经营数据中的异常', '帮我整理一份管理层决策建议'],
      skillIds: [302, 304],
      status: 'published',
      pendingAction: null,
      latestVersionLabel: 'v2.3.0',
      createdAt: '2026-08-12T09:20:00+08:00',
      updatedAt: '2026-08-24T14:12:00+08:00',
      publishedAt: '2026-08-20T16:30:00+08:00'
    },
    {
      id: 202,
      name: '企业知识助手',
      intro: '帮助员工检索制度、流程和业务知识',
      avatar: '⌕',
      backgroundColor: '#DCF5E4', // 2026-09-04 新增：原型种子无值，归一化结果=默认色
      type: EXPERT_TYPE.SYSTEM_DEFAULT, // 通用专家：引用情况列显「—」
      positionIds: [],
      category: '通用',
      roleDesc: '你负责准确回答企业知识问题，引用知识来源，并在信息不足时说明限制。',
      exampleQuestions: ['帮我查一下公司的差旅报销制度', '帮我解释这个业务流程', '帮我整理相关制度依据'],
      skillIds: [302, 303], // 303 会议纪要整理是通用技能（2026-11-10 起通用专家可引用市场 + 通用技能）
      status: 'published',
      pendingAction: null,
      latestVersionLabel: 'v1.6.0',
      createdAt: '2026-08-14T10:15:00+08:00',
      updatedAt: '2026-08-23T17:45:00+08:00',
      publishedAt: '2026-08-21T11:10:00+08:00'
    },
    {
      id: 203,
      name: '法务审阅专家',
      intro: '辅助审阅合同条款并提示风险',
      avatar: '§',
      backgroundColor: '#DCF5E4', // 2026-09-04 新增：原型种子无值，归一化结果=默认色
      type: EXPERT_TYPE.POSITION, // 岗位私有：可多选绑定岗位，这里同时绑 401 经营分析岗 + 402 客户成功岗（positionMock 已发布种子）
      positionIds: [401, 402],
      category: '法律',
      roleDesc: '你是一名严谨的合同审阅专家，按风险等级说明问题并给出修改建议。',
      exampleQuestions: ['帮我审阅这份合同的风险条款', '帮我生成一份合同修改建议', '帮我解释这条违约责任'],
      skillIds: [304],
      // 本条是全套种子里唯一的「草稿 + 无版本 + 无在途」样本，多处用例依赖它验证
      // 「草稿不可停用」「专家无版本」等分支，勿改状态。
      status: 'draft',
      pendingAction: null,
      latestVersionLabel: '',
      createdAt: '2026-08-22T10:30:00+08:00',
      updatedAt: '2026-08-22T10:30:00+08:00',
      publishedAt: null
    },
    {
      id: 204,
      name: '研究报告专家',
      intro: '从公开资料生成行业研究与竞品报告',
      avatar: '◎',
      backgroundColor: '#DCF5E4', // 2026-09-04 新增：原型种子无值，归一化结果=默认色
      type: EXPERT_TYPE.PLATFORM,
      positionIds: [],
      category: '投资',
      roleDesc: '你负责完成结构化研究，区分事实、推断和待验证信息。',
      exampleQuestions: ['帮我生成一份行业调研报告', '帮我对比三家主要竞品', '帮我整理一份投资研究摘要'],
      skillIds: [302, 307],
      status: 'published',
      pendingAction: 'PUBLISH',
      pendingVersion: 'v1.2.0',
      pendingReleaseNotes: '补充竞品对比维度',
      latestVersionLabel: 'v1.1.0',
      createdAt: '2026-08-18T14:05:00+08:00',
      updatedAt: '2026-08-24T09:18:00+08:00',
      publishedAt: '2026-08-22T17:20:00+08:00'
    },
    {
      // 产品优化需求-202611 R13：岗位「专家与专家团」页签需要一个「已发布」的岗位私有专家样本
      // （203 是草稿样本、不能改状态），绑定 401 经营分析岗，也是岗位私有团 304 的主理人
      id: 205,
      name: '经营数据核查专家',
      intro: '核对经营数据口径，定位指标异常的来源',
      avatar: '◇',
      backgroundColor: '#DCECF7',
      type: EXPERT_TYPE.POSITION,
      positionIds: [401],
      category: '审计',
      roleDesc: '你负责核对经营数据的取数口径与计算过程，指出异常指标的来源，并说明需要业务确认的地方。',
      exampleQuestions: ['帮我核对本月营收的取数口径', '这个毛利异常是哪里来的', '列出需要业务确认的数据问题'],
      skillIds: [302, 301], // 301 日报周报生成是岗位私有技能（2026-11-10 起岗位私有专家可引用岗位私有技能）
      status: 'published',
      pendingAction: null,
      latestVersionLabel: 'v1.0.0',
      createdAt: '2026-09-15T10:00:00+08:00',
      updatedAt: '2026-09-18T16:20:00+08:00',
      publishedAt: '2026-09-18T16:20:00+08:00'
    }
  ]
}

/* ---------------- 版本历史种子（照原型 seededHistory：当前版 + 上一版；8.4KB/8.1KB 示意值） ---------------- */
function seedPublications() {
  return {
    201: [
      { id: 811, version: 2, versionLabel: 'v2.3.0', status: 'ACTIVE', sizeBytes: 8602, publishedBy: '管理员', publishedAt: '2026-08-24T14:12:00+08:00', delistedAt: null, releaseNotes: '当前线上版本' },
      { id: 810, version: 1, versionLabel: 'v2.2.0', status: 'DELISTED', sizeBytes: 8294, publishedBy: '管理员', publishedAt: '2026-08-20T16:30:00+08:00', delistedAt: '2026-08-23T10:15:00+08:00', releaseNotes: '历史稳定版本' }
    ],
    202: [
      { id: 821, version: 2, versionLabel: 'v1.6.0', status: 'ACTIVE', sizeBytes: 8602, publishedBy: '管理员', publishedAt: '2026-08-23T17:45:00+08:00', delistedAt: null, releaseNotes: '当前线上版本' },
      { id: 820, version: 1, versionLabel: 'v1.5.0', status: 'DELISTED', sizeBytes: 8294, publishedBy: '管理员', publishedAt: '2026-08-21T11:10:00+08:00', delistedAt: '2026-08-23T10:15:00+08:00', releaseNotes: '历史稳定版本' }
    ],
    203: [],
    // 研究报告专家：v1.1.0 在线 + v1.0.0 已禁用；v1.2.0 为在审的 pendingVersion（尚无快照）
    204: [
      { id: 841, version: 2, versionLabel: 'v1.1.0', status: 'ACTIVE', sizeBytes: 8602, publishedBy: '管理员', publishedAt: '2026-08-22T17:20:00+08:00', delistedAt: null, releaseNotes: '当前线上版本' },
      { id: 840, version: 1, versionLabel: 'v1.0.0', status: 'DELISTED', sizeBytes: 8294, publishedBy: '管理员', publishedAt: '2026-08-18T15:00:00+08:00', delistedAt: '2026-08-22T17:20:00+08:00', releaseNotes: '首个版本' }
    ],
    205: [
      { id: 851, version: 1, versionLabel: 'v1.0.0', status: 'ACTIVE', sizeBytes: 6120, publishedBy: '管理员', publishedAt: '2026-09-18T16:20:00+08:00', delistedAt: null, releaseNotes: '首个版本' }
    ]
  }
}

let experts = seedExperts()
let publications = seedPublications()
// A5 审核版本快照表（expertId → 快照）；实现说明见下方「审核版本快照」区块。
// 声明必须在 attachPersist 之前：restore 回调在 attachPersist 内同步执行，晚声明会撞 TDZ。
let reviewSnapshots = {}
// 历史归档（yuepu#76）：审核有结论 / 撤回时在审快照移入这里，「我的申请」回看已处理申请按 snapshotKey 取回提交时的配置
let snapshotArchive = {}

// 【持久化】（2026-09-02）状态镜像到 localStorage；写点=下方所有 persist() 调用处。
// restore 做最小形状校验，快照不合法即抛错 → mockPersist 兜底回种子（发包安全铁律）。
// version 2（2026-09-09 PRD 复核 G3G6 · A5）：新增 reviewSnapshots（审核版本快照，提交模块自持）；
// 旧快照无该键 → 兜底 {} 并对种子在审专家补播，避免既有在审行「快照缺失」误拦。
const persist = attachPersist('domainExpert', {
  // v3（2026-09-09 发布前收口）：bump 以丢弃旧快照重播种子——种子本身未改（203 仍是全套唯一的草稿样本，
  // 204 是唯一在审专家 · PUBLISH v1.2.0）；配套改动在 reviewsMock（审核中心种子 6 由 203 改指 204，
  // 见其 version 5 注释），这里 bump 是为了让 seedReviewSnapshots 对 204 补播审核快照、点【查看】不再空。
  // （2026-09-12 审计 K25：原注释描述的「203 改 published+DELIST 并补 v2.0.0」从未落地，改为与种子一致。）
  // v4（2026-09-20 待办 yuepu#6②）：行新增 type / positionId，bump 丢弃旧快照重播种子；读路径 toRow 仍兜底
  // `type || PLATFORM`，与连接器 mock 的处理一致。
  // v5：所属岗位由单选 positionId 改为多选 positionIds（一个专家可绑定多个岗位），旧快照丢弃重播种子。
  // v7（2026-10-12）：行新增 pendingRevokeReason（停用时勾选强制回收的在审原因），旧快照丢弃重播种子。
  // v8（2026-10-19 待办 yuepu#76）：新增 snapshotArchive（审核快照历史归档）与快照 key，旧快照丢弃重播种子。
  // v9（2026-11-09 产品优化需求-202611 R13）：新增已发布的岗位私有专家种子 205（绑定 401），旧快照丢弃重播种子。
  // v10（2026-11-10 专家按类型引用技能）：202 补引通用技能 303、205 补引岗位私有技能 301，旧快照丢弃重播种子。
  version: 10,
  snapshot: () => ({ expertSeq, experts, publications, reviewSnapshots, snapshotArchive }),
  restore: (d) => {
    if (!d || !Number.isFinite(d.expertSeq) || !Array.isArray(d.experts) || typeof d.publications !== 'object' || d.publications === null) {
      throw new Error('domainExpert 快照形状不合法')
    }
    expertSeq = d.expertSeq
    experts = d.experts
    publications = d.publications
    reviewSnapshots = d.reviewSnapshots && typeof d.reviewSnapshots === 'object' ? d.reviewSnapshots : {}
    snapshotArchive = d.snapshotArchive && typeof d.snapshotArchive === 'object' ? d.snapshotArchive : {}
    seedReviewSnapshots()
  }
})

function findExpert(id) {
  return experts.find((e) => String(e.id) === String(id))
}

/** 展示态标签（原型 expertView 同口径）：审核中 > 已发布 > 未发布 */
function viewLabelOf(e) {
  if (e.pendingAction) return 'review'
  if (e.status === 'published') return 'published'
  return 'draft'
}

function parseVersion(label) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(label || '').trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

const normQuestions = (qs) => [0, 1, 2].map((i) => String((qs || [])[i] || ''))

/** 示例问题每条 ≤300 字符（一览表「专家帮你做」固定 3 条、每条最多 300；待办 yuepu#57⑤）。create / update 带了该字段时校验。 */
function assertExpertQuestions(qs) {
  if (normQuestions(qs).some((q) => q.trim().length > BIZ_QUESTION_MAX)) {
    throw err(`示例问题每条最多 ${BIZ_QUESTION_MAX} 个字符`, 'exampleQuestions')
  }
}

/**
 * 整批 skillIds 须在该专家类型的候选内（待办 yuepu#57⑤）：此前只有 addExpertSkill 逐个校验，整批写入可塞入未发布 / 不存在的技能。
 * keep = 该专家当前已引用的 id——存量引用即使技能后来被停用 / 强制回收也保留（md 专家 §3.5.1「专家自身对技能的引用不受影响」），
 * 不因保存其它字段而被拒；只有「新增」的引用必须在候选内。
 */
function assertSkillIdsInCandidates(skillIds, expertType, keep = []) {
  const ok = new Set([...skillCandidatesFor(expertType).map((c) => String(c.id)), ...keep.map(String)])
  const bad = skillIds.filter((id) => !ok.has(String(id)))
  if (bad.length) throw err('只能引用本专家类型可引用的已发布技能，请刷新候选后重试', 'skillIds')
}

/** 所属岗位 id 列表归一：非数组当空、去掉空值、去重（多选下拉理论上不会重复，兜底防脏数据）。 */
const normPositionIds = (ids) => (Array.isArray(ids) ? [...new Set(ids.filter((id) => id != null))] : [])

function currentExpertCategory(category) {
  return getFieldOptionNames('expertCategory').includes(category) ? category : ''
}

function requireExpertCategory(value) {
  const category = currentExpertCategory(String(value ?? '').trim())
  if (!category) throw err('请选择专家分类', 'category')
  return category
}

// 字典保存时解除分类引用，之后新增同名选项也不会自动恢复旧引用。
export function clearRemovedExpertCategories(retained) {
  let changed = false
  for (const expert of experts) {
    if (expert.category && !retained.has(expert.category)) {
      expert.category = ''
      changed = true
    }
  }
  if (changed) persist()
}

/** 出参行（浅拷贝防组件误改内存种子） */
function toRow(e) {
  return {
    id: e.id,
    name: e.name,
    intro: e.intro,
    avatar: e.avatar,
    backgroundColor: safeBackground(e.backgroundColor), // 读路径归一化（旧快照无此字段 → 默认色）
    // 专家类型 / 所属岗位：类型创建后不可改；所属岗位仅岗位私有有值，可多个（一个专家可被多个岗位引用），
    // 由岗位侧引用维护（R13），专家编辑页只读。列表「引用情况」按 type 分支——岗位私有显 positionCount（引用它的岗位数，未被引用 0）、
    // 市场专家显 skillCount、通用专家显「—」
    type: e.type || EXPERT_TYPE.PLATFORM,
    positionIds: e.type === EXPERT_TYPE.POSITION ? normPositionIds(e.positionIds) : [],
    positionCount: e.type === EXPERT_TYPE.POSITION ? normPositionIds(e.positionIds).length : 0,
    category: currentExpertCategory(e.category),
    skillIds: [...e.skillIds],
    skillCount: e.skillIds.length,
    status: e.status,
    pendingAction: e.pendingAction,
    pendingVersion: e.pendingVersion || null,
    latestVersionLabel: e.latestVersionLabel || '',
    revoked: e.revoked ? { ...e.revoked } : null, // 强制回收标记（旧快照无此键 → null）
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    publishedAt: e.publishedAt || null
  }
}

/** 同步取全量专家行：供专家团模块解析成员，不走 delay、不暴露内存引用。 */
export function listExpertsSync() {
  return experts.map((e) => toRow(e))
}

/** 详情出参：行 + 职责描述 + 示例问题 + 已引用技能明细（实时按候选表解析——引用非复制） */
function toDetail(e) {
  return {
    ...toRow(e),
    roleDesc: e.roleDesc,
    exampleQuestions: normQuestions(e.exampleQuestions),
    skills: e.skillIds
      .map((id) => getRawSkill(skillRawId(id)))
      .filter(Boolean)
      .map((s) => ({ skillId: skillNumId(s.id), name: s.name, description: s.description, category: s.category || '', type: s.type }))
  }
}

/* ============================ 列表 / 详情 / CRUD ============================ */

// params: { page, size, keyword, type(''|POSITION|PLATFORM|SYSTEM_DEFAULT), category, status(''|draft|review|published), sort(asc|desc，按 updatedAt) }
export async function listExperts(params = {}) {
  await delay()
  const kw = String(params.keyword || '').trim().toLowerCase()
  const type = String(params.type || '')
  const category = String(params.category || '')
  const status = String(params.status || '')
  const sort = params.sort === 'asc' ? 'asc' : 'desc'
  let list = experts.filter((e) => {
    const currentCategory = currentExpertCategory(e.category)
    return (
        (!kw || [e.name, e.intro, currentCategory || '未分类'].some((v) => String(v || '').toLowerCase().includes(kw))) &&
        (!type || (e.type || EXPERT_TYPE.PLATFORM) === type) &&
        (!category || currentCategory === category) &&
        (!status || viewLabelOf(e) === status)
    )
  })
  list = [...list].sort((a, b) =>
    sort === 'desc'
      ? String(b.updatedAt).localeCompare(String(a.updatedAt))
      : String(a.updatedAt).localeCompare(String(b.updatedAt))
  )
  const total = list.length
  const page = Number(params.page) > 0 ? Number(params.page) : 1
  const size = Number(params.size) > 0 ? Number(params.size) : 20
  return { list: list.slice((page - 1) * size, page * size).map(toRow), total }
}

export async function getExpert(id) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  return toDetail(e)
}

// 新建（payload: { name, type, category, avatar, intro, roleDesc, exampleQuestions[3], skillIds[] }）。初始 draft。
export async function createExpert(payload = {}) {
  await delay()
  const name = String(payload.name || '').trim()
  if (!name) throw err('请填写专家名', 'name')
  if (name.length > 64) throw err('专家名最多 64 个字符', 'name')
  if (experts.some((e) => e.name === name)) throw err('专家名已存在', 'name', 1005)
  // 专家类型（md 专家 §三 L167 必选，由表单把关；mock 与连接器三件套同口径——缺省回落市场专家，
  // 传了非法值才按字段级报错）。类型创建后不可更改，只在这里从 payload 落一次，updateExpert 不碰。
  // 所属岗位：产品优化需求-202611 R13 起新建时不再选岗位，payload.positionIds 带了也忽略——
  // 发布后到岗位详情「专家与专家团」页签引用（bindExpertToPosition）。
  const type = payload.type ? String(payload.type) : EXPERT_TYPE.PLATFORM
  if (!Object.values(EXPERT_TYPE).includes(type)) throw err('请选择专家类型', 'type')
  if (payload.exampleQuestions !== undefined) assertExpertQuestions(payload.exampleQuestions)
  if (Array.isArray(payload.skillIds)) assertSkillIdsInCandidates(payload.skillIds, type)
  const category = payload.category === undefined ? '' : requireExpertCategory(payload.category)
  const now = nowIso()
  const e = {
    id: expertSeq++,
    name,
    type,
    positionIds: [],
    intro: String(payload.intro || '').trim(),
    avatar: String(payload.avatar || '').trim(),
    backgroundColor: safeBackground(payload.backgroundColor),
    category,
    roleDesc: String(payload.roleDesc || ''),
    exampleQuestions: normQuestions(payload.exampleQuestions),
    skillIds: Array.isArray(payload.skillIds) ? [...payload.skillIds] : [],
    status: 'draft',
    pendingAction: null,
    latestVersionLabel: '',
    createdAt: now,
    updatedAt: now,
    publishedAt: null
  }
  experts.unshift(e)
  publications[e.id] = []
  e.skillIds.forEach((id) => addSkillRefName(id, e.name)) // 新建即带勾选时同步技能 expertRefNames（yuepu#10③）
  persist()
  return toDetail(e)
}

// 编辑（部分更新：只传的字段才改；type 创建后不可改，payload 里带了也忽略；positionIds 由岗位侧维护
// （R13），payload 里带了也忽略）。审核中锁定（审核对象=提交那刻的快照）。
export async function updateExpert(id, payload = {}) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (e.pendingAction) throw err('审核中，专家已锁定不可修改', null, 409)
  const category = payload.category === undefined ? e.category : requireExpertCategory(payload.category)
  if (payload.exampleQuestions !== undefined) assertExpertQuestions(payload.exampleQuestions)
  if (Array.isArray(payload.skillIds)) assertSkillIdsInCandidates(payload.skillIds, e.type, e.skillIds)
  if (payload.name !== undefined) {
    const name = String(payload.name || '').trim()
    if (!name) throw err('请填写专家名', 'name')
    if (experts.some((x) => x !== e && x.name === name)) throw err('专家名已存在', 'name', 1005)
    // 改名同步：已引用技能的 expertRefNames 里把旧名换成新名（2026-09-23 待办 yuepu#10③，
    // 口径同 positionMock 改岗位名时对 refNames 的同步；2026-11-10 起专家引用名单独存 expertRefNames）
    if (name !== e.name) {
      e.skillIds.forEach((id) => {
        const raw = getRawSkill(skillRawId(id))
        if (raw && (raw.expertRefNames || []).includes(e.name)) {
          resetSkillRaw(skillRawId(id), { expertRefNames: raw.expertRefNames.map((n) => (n === e.name ? name : n)) })
        }
      })
      e.name = name
    }
  }
  if (payload.intro !== undefined) e.intro = String(payload.intro || '').trim()
  if (payload.avatar !== undefined) e.avatar = String(payload.avatar || '').trim()
  if (payload.backgroundColor !== undefined) e.backgroundColor = safeBackground(payload.backgroundColor)
  e.category = category
  if (payload.roleDesc !== undefined) e.roleDesc = String(payload.roleDesc || '')
  if (payload.exampleQuestions !== undefined) e.exampleQuestions = normQuestions(payload.exampleQuestions)
  if (payload.skillIds !== undefined) {
    const nextIds = Array.isArray(payload.skillIds) ? [...payload.skillIds] : []
    syncSkillRefNames(e, e.skillIds, nextIds) // 整批增删同步技能 expertRefNames（yuepu#10③）
    e.skillIds = nextIds
  }
  e.updatedAt = nowIso()
  persist()
  return toDetail(e)
}

// 删除前影响面（接口保留；2026-09-01 起页面删除确认的 N 直接取行数据 skillCount，不再前置调用本接口）
export async function getExpertDeleteImpact(id) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  return {
    name: e.name,
    skillRefCount: e.skillIds.length,
    publicationCount: (publications[e.id] || []).length,
    published: e.status === 'published'
  }
}

// 删除（解除技能引用，技能本体不受影响）。返回被解除的引用数。confirmName 兼容旧签名，不再校验。
// 2026-09-12 对齐 md 专家 §二.3.7（审计 K27）：【删除】仅在「未发布且无审核中操作」时可用——
// 已发布需先完成停用审核、审核中按钮隐藏；mock 侧同样守卫，UI 藏按钮之外不留后门。
export async function deleteExpert(id) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (e.pendingAction) throw err('审核中的专家不可删除，请先撤回或等待审核完成', null, 409)
  if (e.status !== 'draft') throw err('已发布的专家不可删除，需先完成停用审核', null, 409)
  // 被专家团引用时拦截（prd.专家团.md §四）；动态 import 避免与 expertTeamMock 成环
  const { listTeamsReferencingExpert } = await import('./expertTeamMock')
  const refTeams = listTeamsReferencingExpert(e.id)
  if (refTeams.length) throw err(`该专家被 ${refTeams.length} 个专家团引用（${refTeams.map((t) => t.name).join('、')}），需先从团中移除后再删除`, null, 409)
  // 被岗位引用时拦截（产品优化需求-202611 R13 §5，与技能被引用时同口径）；动态 import 同上，避免与 positionMock 成环
  const boundIds = normPositionIds(e.positionIds)
  if (boundIds.length) {
    const { getPositionNameById } = await import('./positionMock')
    const names = boundIds.map((pid) => getPositionNameById(pid) || `岗位 #${pid}`)
    throw err(`该专家被 ${names.length} 个岗位引用（${names.join('、')}），需先从岗位中移除后再删除`, null, 409)
  }
  const removed = e.skillIds.length
  // 删专家级联：把本专家名从所引用技能的 expertRefNames 摘掉，避免删专家后 sk_304 之类的引用清单
  // 仍显示该专家（2026-09-23 待办 yuepu#10③）
  e.skillIds.forEach((id) => removeSkillRefNameIfUnused(e, id, false))
  // 从专家知识库的可见范围里摘掉本专家（R3：删除后从所有知识库的可见范围中移除）；动态 import 避免与 knowledgeBaseMock 成环
  const { clearExpertScope } = await import('./knowledgeBaseMock')
  clearExpertScope(e.id)
  experts = experts.filter((x) => x !== e)
  appendOpsRecord({ operator: currentDemoUsername(), module: '专家', action: '删除', target: e.name, version: e.latestVersionLabel })
  delete publications[e.id]
  persist()
  return removed
}

/* ============================ 技能候选 / 引用 ============================ */

// 技能候选（编辑抽屉内嵌选择器）。params: { expertType（必给，按它定候选范围）, keyword?（按名称/描述/分类过滤） }
export async function listExpertSkillCandidates(params = {}) {
  await delay(120)
  const kw = String(params.keyword || '').trim().toLowerCase()
  return skillCandidatesFor(params.expertType).filter(
    (s) => !kw || [s.name, s.description, s.category].some((v) => String(v).toLowerCase().includes(kw))
  )
}

// 引用一个技能（幂等；须在该专家类型的候选内）。返回更新后的详情。
export async function addExpertSkill(id, skillId) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (!skillCandidatesFor(e.type).some((s) => String(s.id) === String(skillId))) throw err('技能不存在或不在本专家可引用的范围内', null, 404)
  if (!e.skillIds.some((x) => String(x) === String(skillId))) {
    e.skillIds.push(Number(skillId))
    addSkillRefName(skillId, e.name)
  }
  e.updatedAt = nowIso()
  persist()
  return toDetail(e)
}

// 解除引用（幂等）。技能本体不动，仅摘专家名。
export async function removeExpertSkill(id, skillId) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  e.skillIds = e.skillIds.filter((x) => String(x) !== String(skillId))
  removeSkillRefNameIfUnused(e, skillId, false)
  e.updatedAt = nowIso()
  persist()
  return toDetail(e)
}

// 批量重排技能顺序（能力保留：Z7 拍板 reorder 不删；当前无 UI 调用方）
export async function reorderExpertSkills(id, skillIds) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  const wanted = (Array.isArray(skillIds) ? skillIds : []).map(Number)
  e.skillIds = [...wanted.filter((x) => e.skillIds.includes(x)), ...e.skillIds.filter((x) => !wanted.includes(x))]
  e.updatedAt = nowIso()
  persist()
  return toDetail(e)
}

/* ============================ 发布 / 撤回 / 停用 ============================ */

// 建议的下一个展示版本号：最新历史版 patch+1；无历史 → v1.0.0（首发固定，抽屉按发布态判首发）
export async function getExpertNextVersionLabel(id) {
  await delay(120)
  const rows = publications[String(findExpert(id)?.id)] || []
  const latest = parseVersion(rows[0]?.versionLabel)
  if (!latest) return 'v1.0.0'
  return `v${latest[0]}.${latest[1]}.${latest[2] + 1}`
}

/* ==================== 审核版本快照（2026-09-09 PRD 复核 A5） ====================
 * 负责人批注：「要不要快照是由提交模块决定的，而不在审核中心/我的申请做存储处理。
 * 例如：技能/专家/岗位单独存储了审核版本的快照」。md `prd.审核中心.md` §四 L48
 * 「岗位、专家、技能三类业务对象由所属业务模块在提交审核时生成版本快照，审核详情读取该快照」。
 *
 * 存储位置：本模块的 reviewSnapshots（expertId → 快照），随 domainExpert 的 localStorage 持久化。
 * 写入时机：提交发布（publishExpert）/ 提交停用（unpublishExpert）；清除时机：撤回（withdrawExpert）。
 * 快照内容：toDetail(e) 的完整只读配置 + 提交元信息（submittedAt / requestAction / version）。
 * 缺失时：治理侧按 md §七 阻止审核并提示联系提交人重新提交。
 * （表本体 reviewSnapshots 声明在文件上方 attachPersist 之前，见该处注释。）
 */
function writeReviewSnapshot(e, requestAction, submittedAt) {
  const snap = {
    key: nextSnapshotKey(reviewSnapshots, snapshotArchive, e.id),
    kind: 'EXPERT',
    refId: e.id,
    requestAction,
    version: e.pendingVersion || '',
    submittedAt: submittedAt || nowIso(), // 种子补播传对象自身时间（09-18 审查）
    detail: JSON.parse(JSON.stringify(toDetail(e)))
  }
  reviewSnapshots[String(e.id)] = snap
  return snap
}

/** 读取专家提交审核时的版本快照；无快照返回 null（治理侧据此阻止审核）。不传 key 只看在审快照，传 key 连历史归档一起查（yuepu#76）。 */
export function getExpertReviewSnapshot(id, key) {
  return findSnapshot(reviewSnapshots, snapshotArchive, id, key)
}

/** 种子在审专家若无快照则补播一份（demo 打开即有内容）。 */
function seedReviewSnapshots() {
  for (const e of experts) {
    if (!e.pendingAction || reviewSnapshots[String(e.id)]) continue
    writeReviewSnapshot(e, e.pendingAction === 'DELIST' ? 'DELIST' : (publications[e.id] || []).length ? 'VERSION_PUBLISH' : 'FIRST_PUBLISH', e.updatedAt)
  }
}
seedReviewSnapshots()

// 提交发布 → 进入审核（pendingAction=PUBLISH）。payload: { bump, releaseNotes }。
export async function publishExpert(id, payload = {}) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (e.pendingAction) throw err('该专家已有在途审核，请先撤回')
  if (!e.skillIds.length) throw err('至少引用 1 个技能才能发布')
  // md §二.3.1 L230「升级说明：必填」；此前只在 VersionDrawer.vue 前端拦，数据层不拦
  // （2026-09-18 待办 yuepu#13·专家 E4，口径同 unifiedSkillMock.publishSkill）
  if (!String(payload.releaseNotes || '').trim()) throw err('升级说明必填，简述本次更新项', 'releaseNotes')
  const rows = publications[e.id] || []
  const latest = parseVersion(rows[0]?.versionLabel)
  let label = 'v1.0.0'
  if (latest) {
    const bump = payload.bump || 'NONE'
    if (bump === 'MAJOR') label = `v${latest[0] + 1}.0.0`
    else if (bump === 'MINOR') label = `v${latest[0]}.${latest[1] + 1}.0`
    else label = `v${latest[0]}.${latest[1]}.${latest[2] + 1}`
  }
  e.pendingAction = 'PUBLISH'
  e.pendingVersion = label
  e.pendingReleaseNotes = String(payload.releaseNotes || '').trim()
  e.updatedAt = nowIso()
  // A5：提交审核即存版本快照（md §四 L48）
  const requestAction = publishActionOf(rows.length > 0)
  const snap = writeReviewSnapshot(e, requestAction)
  enrollReview({ businessType: 'EXPERT', snapshotKey: snap.key, refId: e.id, name: e.name, description: e.intro || e.description || '', requestAction, version: label, versionNotes: e.pendingReleaseNotes })
  persist()
  return {}
}

// 撤回在途审核（发布/停用同口径）：清 pendingAction/pendingVersion/pendingReleaseNotes，回到修改前状态
export async function withdrawExpert(id) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (!e.pendingAction) throw err('该专家没有在途审核')
  e.pendingAction = null
  delete e.pendingRevokeReason // 撤回强制回收申请：不留任何回收后果
  delete e.pendingRevokeBy
  delete e.pendingVersion
  delete e.pendingReleaseNotes
  e.updatedAt = nowIso()
  archiveSnapshot(reviewSnapshots, snapshotArchive, e.id) // 撤回：在审快照入归档（yuepu#76），我的申请仍可回看
  unenrollReview('EXPERT', e.id)
  persist()
  return {}
}

// 停用（整专家下架）→ 提交停用审核（pendingAction=DELIST）。审核通过前客户端仍可使用。
// 强制回收（PRD 专家 §3.5.1）是停用弹窗里的勾选项：入参 { forceRevoke, reason }，与普通停用走同一条审核链路，
// 提交后对象状态完全一致（审核中、仍已发布、仍对客户端可用）；仅多记一个 pendingRevokeReason，
// 审核通过才由 applyExpertReviewResult 写 revoked 并落审计，驳回 / 撤回无任何回收后果。
export async function unpublishExpert(id, { forceRevoke = false, reason = '' } = {}) {
  await delay()
  const e = findExpert(id)
  if (!e) throw err('专家不存在', null, 404)
  if (e.status !== 'published') throw err('仅已发布专家可停用')
  if (e.pendingAction) throw err('该专家已有在途审核，请先撤回')
  let revokeReason = ''
  if (forceRevoke) {
    const msg = validateRevokeReason(reason)
    if (msg) throw err(msg, 'reason', 40001)
    revokeReason = String(reason).trim()
  }
  e.pendingAction = 'DELIST'
  if (revokeReason) {
    e.pendingRevokeReason = revokeReason
    e.pendingRevokeBy = currentDemoUsername() // 操作人 = 提交申请的管理员（访问审计 §6.2），不是审核人
  }
  // 2026-09-09 PRD-20260908 复核批次 0 · A20/Q199：**停用不刷新最近更新时间**。
  // md `prd.专家.md` §二.2 只列「保存配置、提交审核或撤回提交后」三种刷新场景，停用不在其内；
  // 与 `prd-模型.md` §二.2「停用时不改变最近更新时间」口径一致。原 e.updatedAt = nowIso() 已删。
  const snap = writeReviewSnapshot(e, 'DELIST') // A5：停用申请同样存快照（md §四不区分申请类型）
  enrollReview({
    businessType: 'EXPERT', snapshotKey: snap.key, refId: e.id, name: e.name, description: e.intro || e.description || '',
    requestAction: 'DELIST', version: e.latestVersionLabel || '—',
    versionNotes: revokeReason ? `申请强制回收该专家：${revokeReason}` : '申请停止该专家对外提供',
    ...(revokeReason ? { forceRevokeReason: revokeReason } : {})
  })
  persist()
  return {}
}

/* ==================== 审核结果落地（2026-09-12 负责人决策 5（审计 J12）） ====================
 * 由 reviewsMock.applyReviewResult 分发到此；审核中心不直接改本模块内部数组。
 *
 * md 依据（`prd.专家.md`）：
 * - §L86「审核通过后状态变为"已发布"并生成 v1.0.0 版本快照；被拒绝或撤回后回到"未发布"」；
 * - §L102「审核通过后专家变为"未发布"……被拒绝或撤回后恢复"已发布"」；
 * - §L229「审核通过时才生成不可变专家配置快照、写入版本历史、更新最新版本号，并将新版本设为
 *   唯一启用版本；原启用版本自动禁用」。
 */
export function applyExpertReviewResult(refId, requestAction, approved) {
  const e = findExpert(refId)
  if (!e || !e.pendingAction) return false
  // 2026-09-18 R1：审核行申请类型须与对象在途事项同向，否则拒绝落地
  if (requestAction && !reviewActionMatches(requestAction, e.pendingAction)) return false
  const isDelist = e.pendingAction === 'DELIST'
  if (approved) {
    if (isDelist) {
      e.status = 'draft' // 停用通过 → 未发布（md L102）；版本历史保留
      if (e.pendingRevokeReason) {
        // 强制回收（PRD 专家 §3.5.1）：审核通过才生效——打「已回收」标记并落访问审计
        const revokeBy = e.pendingRevokeBy || currentDemoUsername() // 旧快照缺该键时兜底当前用户
        e.revoked = makeRevokedInfo(e.pendingRevokeReason, revokeBy)
        appendOpsRecord({ operator: revokeBy, module: '专家', action: '强制回收', target: e.name, detail: e.pendingRevokeReason, version: e.latestVersionLabel })
      }
    } else {
      const label = e.pendingVersion || 'v1.0.0'
      const rows = publications[e.id] || (publications[e.id] = [])
      rows.forEach((r) => {
        if (r.status === 'ACTIVE') {
          r.status = 'DELISTED'
          r.delistedAt = nowIso()
        }
      })
      rows.unshift({
        id: (rows[0]?.id || 800) + 1,
        version: (rows[0]?.version || 0) + 1,
        versionLabel: label,
        status: 'ACTIVE',
        sizeBytes: 8602,
        publishedBy: '管理员',
        publishedAt: nowIso(),
        delistedAt: null,
        releaseNotes: e.pendingReleaseNotes || ''
      })
      e.status = 'published'
      e.latestVersionLabel = label
      delete e.revoked // 重新发布审核通过 → 「已回收」标记清除（PRD 专家 §3.5.1 恢复）；驳回 / 撤回不清
    }
  } else {
    // 驳回 = 恢复提交前状态（md §四.1 L235「审核拒绝…新版本发布回到原"已发布"版本」）。提交时 status 没动，
    // 这里不改——原 `isDelist ? 'published' : 'draft'` 会把已发布专家的迭代驳回打成未发布（09-18 审查 E2）。
  }
  e.pendingAction = null
  delete e.pendingRevokeReason // 通过已落地 / 驳回丢弃：回收原因随在途事项一并清掉
  delete e.pendingRevokeBy
  delete e.pendingVersion
  delete e.pendingReleaseNotes
  e.updatedAt = nowIso()
  archiveSnapshot(reviewSnapshots, snapshotArchive, e.id) // 审核已结论：在审快照入归档（yuepu#76 保留历史快照）
  persist()
  return true
}

/* ============================ 版本历史 + 禁用/启用（互斥） ============================ */

export async function listExpertPublications(id) {
  await delay()
  const e = findExpert(id)
  const rows = (e && publications[e.id]) || []
  return rows.map((r) => ({ ...r }))
}

// 禁用某版本（按 publicationId 定位——专家端点口径）。最后一个启用版本不可禁用。
export async function delistExpertPublication(expertId, publicationId) {
  await delay()
  const e = findExpert(expertId)
  const rows = (e && publications[e.id]) || []
  const row = rows.find((r) => String(r.id) === String(publicationId))
  if (!row) throw err('版本不存在', null, 404)
  if (row.status !== 'ACTIVE') throw err('该版本已是禁用状态', null, 409)
  if (rows.filter((r) => r.status === 'ACTIVE').length <= 1) {
    throw err('当前版本是该专家最后一个启用版本。如需停止对外提供，请先整体下架专家。', null, 409)
  }
  row.status = 'DELISTED'
  row.delistedAt = nowIso()
  persist()
  return { ...row }
}

// 启用某版本：同一时间只能启用一个版本 —— 其余 ACTIVE 自动转禁用（互斥）。
export async function relistExpertPublication(expertId, publicationId) {
  await delay()
  const e = findExpert(expertId)
  const rows = (e && publications[e.id]) || []
  const row = rows.find((r) => String(r.id) === String(publicationId))
  if (!row) throw err('版本不存在', null, 404)
  if (row.status !== 'DELISTED') throw err('该版本已是启用状态', null, 409)
  rows.forEach((r) => {
    if (r !== row && r.status === 'ACTIVE') {
      r.status = 'DELISTED'
      r.delistedAt = nowIso()
    }
  })
  row.status = 'ACTIVE'
  row.delistedAt = null
  // 「最新版本」= 最近一次审核通过并正式发布的版本号（md §二.1 L49），只在审核通过时更新
  // （applyExpertReviewResult），版本历史区启用/禁用某个历史版本不应改写它
  // （2026-09-18 待办 yuepu#13·专家 E2：此前启用旧版会把 latestVersionLabel 覆写成该旧版本号）。
  persist()
  return { ...row }
}

/** 绑定了某岗位的岗位私有专家（岗位删除确认文案用）。 */
export function listExpertsBoundToPosition(positionId) {
  return experts
    .filter((e) => e.type === EXPERT_TYPE.POSITION && Array.isArray(e.positionIds) && e.positionIds.some((id) => String(id) === String(positionId)))
    .map((e) => ({ id: e.id, name: e.name }))
}

/**
 * 岗位「专家与专家团」页签（产品优化需求-202611 R13）：岗位侧引用 / 解除岗位私有专家。
 * 改的就是专家的 positionIds——同一份绑定关系只存一处，专家编辑页的「所属岗位」改为只读展示。
 * 候选口径（已发布、未回收、不在审核中）由 positionMock 把关，这里只做类型兜底。
 */
export function bindExpertToPosition(expertId, positionId) {
  const e = findExpert(expertId)
  if (!e) throw err('专家不存在或已被删除', null, 404)
  if (e.type !== EXPERT_TYPE.POSITION) throw err('岗位只能引用岗位私有专家')
  const ids = normPositionIds(e.positionIds)
  if (ids.some((id) => String(id) === String(positionId))) return toRow(e)
  e.positionIds = [...ids, Number(positionId)]
  persist()
  return toRow(e)
}

export function unbindExpertFromPosition(expertId, positionId) {
  const e = findExpert(expertId)
  if (!e) return
  e.positionIds = normPositionIds(e.positionIds).filter((id) => String(id) !== String(positionId))
  persist()
}

/**
 * 岗位被删后把它从岗位私有专家的 positionIds 摘掉（2026-09-23 待办 yuepu#23⑤，positionMock.deletePosition 调用）：
 * 否则专家列表「N 个岗位引用」虚高，引用的还是已不存在的岗位。专家本体不删，摘空后即「暂无引用」。
 */
export function removePositionFromExperts(positionId) {
  let changed = false
  experts.forEach((e) => {
    if (!Array.isArray(e.positionIds) || !e.positionIds.some((id) => String(id) === String(positionId))) return
    e.positionIds = e.positionIds.filter((id) => String(id) !== String(positionId))
    changed = true
  })
  if (changed) persist()
}

/** 测试辅助：重置种子（vitest 模块级单例，跨用例复位）。 */
export function __resetExpertMock() {
  expertSeq = 206
  experts = seedExperts()
  publications = seedPublications()
  // 审核快照表一并回种子（2026-09-12 测试审计 T23）：此前不清，前一用例提交/撤回留下的快照会跨用例残留
  reviewSnapshots = {}
  snapshotArchive = {}
  seedReviewSnapshots()
  persist()
}
