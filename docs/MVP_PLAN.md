# LSP Platform MVP v0.1 — 完整产品与技术开发方案

**日期：2027-01-01（美国东部时间）｜状态：提案 / 待确认启动｜交付形式：三组件同版本交付 / 双仓库实施**

> Build new AI capabilities without training new models.
> 无须重新训练模型，即可开发、验证并部署新的 AI 能力。

## 0. 执行摘要与决策

LSP Platform 是一套面向工业界 AI 使用者的通用能力开发平台：用户提出当前模型缺乏或表现不可靠的能力，平台 Agent 在允许访问的冻结模型内部编写、执行、验证潜空间程序，生成可复用的能力资产。用户可在 Studio 测试能力，也能通过 API 或 SDK 集成到生产工作流。

**MVP = 开源 LSP SDK + LSP Agent + LSP Studio。** 三者都必须真实可运行；不是视频编辑器套壳，不是实验报告生成器，也不是只有 Python API 的研究库。核心产物是经过验证并带适用范围的 Capability（能力），而非一次性媒体文件。新能力的开发环节可以使用 LLM，已验证能力的重复调用原则上走确定性的程序执行路径。

| D | 初始决定 | 原因 / 边界 |
|---|---|---|
| D01 | B2B / 专业用户优先 | 用户购买可重复使用的模型能力，不购买原始张量可视化 |
| D02 | Image + Video 两种模态是发布门槛 | 验证共享抽象；不是同时开发两个媒体编辑器 |
| D03 | SDK、CLI、适配协议、本地 Runtime、调用客户端开源，沿用 SDK 仓库 Apache-2.0 | 便于第三方接入；模型、权重、依赖许可证分别遵守 |
| D04 | Studio 仓库沿用现有 GPL-3.0；Agent 编排与 Studio 一起在 Studio 仓库实现；开放接口，允许接入自有 Agent，商业化以托管服务为主 | 不改变两个仓库已有 LICENSE；独立服务的代码授权边界在实现前另行确认，不预设所有 Agent/Studio 源码闭源 |
| D05 | 目标模型冻结，不做训练、微调或权重编辑 | 保留 LSP 定义；实验必须证明真实内部干预 |
| D06 | Cloudflare 控制平面 + 外部按需 GPU | 默认无常驻 GPU，任务期间按需执行；保留本地执行路径 |
| D07 | 模型与 Provider 通过 Adapter 解耦 | MVP 仅支持两个经验证适配器，不宣称自动兼容任意模型 |
| D08 | 四周为 Private Beta 目标，不是承诺 | 第 1 周技术 Gate 决定是否继续搭建产品；失败先定位瓶颈 |

所有指标、成本限额、排期和商业化假设均为此方案提出的目标，**尚未经过实际 GPU 性能测试或客户验证**。不宣称已经复现 CMU 结果或已经实现任何能力。

## 1. 目标用户、需求与产品界线

### 1.1 ICP（Ideal Customer Profile）

| 优先级 | 用户/购买者 | 痛点 | 购买理由 |
|---|---|---|---|
| Primary | AI 应用开发者、小型 AI 产品团队（用户：工程师；购买者：产品/技术负责人） | 现有模型 API 不支持具体约束，重复写模型适配，训练成本高 | API 化、可复现、可稳定调用及成本透明 |
| Primary | 专业内容生产技术团队（用户：技术美术、内容自动化工程师；购买者：业务团队） | 生成结果难以按要求控制，人工返工 | 按约束批量执行，节省返工 |
| Secondary | ML 工程师、研究员、模型开发者 | 手动探索内部状态、方法难复用 | 开源 Runtime、适配器、基准与能力贡献 |
| 非首发 | 泛消费用户、需要完整 NLE 的剪辑师、需要新模型训练的企业 | 已有成熟替代方案 | 不为这些人建设专门产品工作流 |

首轮客户验证：招募 5–10 个已有模型调用或自部署场景的团队，要求提供真实失败样本、目标约束、当前替代方案及真实调用量。以试用中重复调用和付费意向验证需求，不先凭市场想象制定正式价格。

### 1.2 差异化

- 生成式编辑器：交付内容；现成模型推理 API：交付既有模型能力；编排框架：组合已有节点。
- LSP Platform：交付可安装/可运行的潜空间程序及其验证报告，并可将其发布为 API。
- 与普通 Coding Agent 的差异不是能够写 Python，而是具备模型适配协议、受控实验运行环境、可比较的评估体系、能力版本管理和复用机制。若同预算普通 Agent 已同样快速可靠，则没有足够差异化，必须调整方向。
- 可接受的请求并不总需要 LSP。若目标可以由原生 API、现有已验证能力或更简单的后处理可靠完成，Agent 必须解释并优先采用更经济方案，将方法标示为 native / reuse / external / latent。只有 latent 路径可以计入 LSP 技术验收。

### 1.3 不做的事情

不做完整视频/图片编辑器、无限制模型自动导入、三维世界重建、机器人实时控制、音频/生物模型、训练与微调、复杂 Marketplace、完整 IDE/原始张量浏览器、用户自定义任意云运行环境、通用智能手机客户端、企业私有部署和成熟自助计费。可在后续根据实证决定。

## 2. MVP 三件套与用户故事

| 子产品 | P0 必须交付 | 验收输出 |
|---|---|---|
| 开源 LSP SDK | Python package、CLI、ModelAdapter / Intervention / Evaluator / Artifact 协议、局部读取和干预、本地运行、Capability 导入导出与调用客户端 | 公共 Git 仓库、Apache-2.0、安装教程、两个真实模型适配、无云账号可执行示例、版本化格式、测试及许可证清单 |
| Agent | 需求结构化、能力搜索、本地模型分析、候选程序生成、隔离执行、自动评估、迭代/停止、能力打包、可见失败结果 | 对新任务生成并执行实际内部干预，而不仅从模板选项；生成程序可下载；固定程序通过未见样本测试 |
| Studio | 创建任务、样本上传、约束与预算、结果预览与对比、过程/指标、能力测试/管理/发布、API 示例、Usage | 专业用户不读张量、不写代码即可完成一条真实能力创建→验证→重复调用→下载/部署工作流 |

**用户路径 A：创建。** AI 产品开发者描述“让图像模型把指定物体放在目标区域并保持其他物体关系”。上传合法素材或提供测试描述，Agent 将其转化成评估条件、提出方案与预算估计；用户确认后执行实验；成功输出版本化能力，失败则交付最佳结果、证据及原因，并允许修改约束。

**用户路径 B：重复使用。** 已有能力可以通过 Studio 上传新输入并查看结果，也可通过 REST/Python SDK 传入结构化参数；调用固定版本 Runtime，不再次探索代码，除非用户主动要求创建新版本。返回结果、验证状态、耗时、版本。

**用户路径 C：开放开发。** 开发者仅安装 SDK，在合法获得的本地模型上调用真实介入点，运行同样的 Capability 定义；导出程序及模型/环境清单、评估结果。SDK 的本地路径不需要 LSP Cloud 账户、遥测或托管 Agent；本地运行的模型许可证自行遵守。

## 3. Studio 信息架构与交互

默认 Studio 是“能力创建与管理”界面，而非视频编辑软件、IDE 或模型 Debugger。

### 3.1 导航与页面

| 页面 | 核心 UI | P0 行为 |
|---|---|---|
| Create | 目标文本、样本、输入/输出约束、模型 Auto/手动、预算 | 建议已有能力/原生方案或新能力；形成任务规格；明确实际开销估计和执行上限；确认启动 |
| Workspace | 任务计划、阶段、进度、样本预览、Baseline/候选结果、指标、预算、日志摘要 | Cancel、失败解释、调整约束后重试、查看程序与详细证据（折叠）；明确实验成功不等于所有输入成功 |
| Capabilities | 能力卡片、版本、参数、适用模型、已知限制、验证报告、Run form、API 示例 | 运行固定版本、导出、发布、取消发布、冻结/回滚到上一版本；默认按团队私有 |
| Models / Usage | 模型可用性、可介入点、许可证、预计资源等级、运行成本、配额 | 仅列真实通过兼容性验证的模型；显示任务和调用的 GPU/LLM 用量 |

首屏只展示 Create 与已有能力；目标输入之后生成结构化 constraints（必需约束、偏好、评价指标、输入范围、成本上限），让用户检查项目含义，不强迫阅读 Python。Workspace 采用内容预览 + 结果对比 + 状态侧栏；图像用画布，视频用播放器和简单片段导航，共享任务数据协议。高级调试为可折叠的程序、模型版本、日志、有限中间状态预览和下载，不默认展示无法解释的张量。

### 3.2 状态与反馈

任务状态：draft → planned → awaiting_confirmation → queued → running → evaluating ↔ iterating → validated / partial / failed / budget_exhausted / cancelled。能力 Runtime 调用：queued → running → completed / failed / cancelled。取消和终止须后端真实确认，不能只改变前端状态。未通过 holdout 的程序不能被标示为 Verified 或直接发布；可以在开发者预览中运行并明确警告。

空状态要说明如何描述目标、哪些模型/能力目前可用；失败状态提供结构化原因（无可用适配器、用户约束不可测、程序错误、模型局限、预算耗尽、基础设施故障、合规限制）；每次任务显示成本与产物，无伪造生成、假进度或虚假验证。

## 4. 核心技术定义：Capability 是第一类对象

### 4.1 Capability 合约

候选与已发布版本不可混用。Capability 是一个可移植、版本化、独立于 Studio 的资产包（以下为拟议字段，不是已实现格式）：

```yaml
schema: lsp.capability/v1
id: spatial-placement
version: 0.1.0
model:
  id: Qwen/Qwen-Image
  revision: <pinned-model-revision>
  adapter: qwen-image@0.1.0
runtime:
  sdk: <pinned-version>
  environment_digest: <platform-build-digest>
program:
  entrypoint: program:run
  source_digest: <sha256>
  intervention_points: [denoise.post_step]
inputs_schema: schemas/inputs.json
outputs_schema: schemas/outputs.json
evaluators: [evaluators/placement.json]
validation:
  status: pending
  baseline_report: artifacts/baseline.json
  holdout_report: artifacts/holdout.json
limitations: []
license_metadata: licenses.json
```

包中包括代码、声明式配置、参数与输出 schema、模型/Runtime 版本、依赖清单、适用范围、可选合法样例、评价配置、测试证据及哈希；不默认复制第三方权重、客户私有素材、凭证或任意执行历史。每次发布生成版本和不可变 digest；回滚只改变默认版本指针。导入包必须先验证来源、schema、digest、模型许可证与兼容性；外部导入程序不能自动获得生产执行权限。

该设计允许两种能力实现：简单的受约束组合程序（适合大部分早期任务），或经过检查、在隔离环境执行的 Python 潜空间程序（适合真正探索）。Agent 不能自动突破模型/资源权限。公开格式内部可以扩展，但稳定数据契约和真实可执行性比 DSL 的美观重要。

### 4.2 本地 SDK 最小接口（示意，最终签名经真实适配器 spike 后冻结）

```python
from lsp import Runtime, Capability

runtime = Runtime.local(model="Qwen/Qwen-Image", revision=MODEL_REV)
capability = Capability.load("./spatial-placement")

result = runtime.run(
    capability,
    inputs={"prompt": "...", "target_region": [0.2, 0.3, 0.6, 0.8]},
    seed=42,
    budget={"max_inference_steps": 40},
)

print(result.metrics, result.model_revision)
```

```bash
# 计划中的 CLI
lsp models list
lsp models inspect qwen-image
lsp validate ./capability
lsp run ./capability --inputs ./inputs.json
lsp benchmark ./capability --dataset ./holdout
lsp export ./capability --output capability.lsp
```

CLI、Python SDK 与托管 Runner 走相同验证/执行函数，不维护三个行为不一致的实现。不承诺第三方模型自动生成适配器；SDK 明确暴露 capability matrix、模型特定 hook、张量布局、时空坐标转换、scheduler/time semantics、attention 真实性及支持的干预点。没有可用 Hook 时返回 Unsupported，而非伪造操作成功。

## 5. Agent：不是聊天助手，而是带预算的能力开发器

### 5.1 开发循环

1. **Understand**：从文字与样例生成 CapabilitySpec，区分硬约束、软偏好、客观评价指标、输入域、不可实现/不可测项；在必要时提问。
2. **Discover**：先查询现有能力和原生模型功能，检查许可、适配器、成本。若已有能力达标优先复用；返回方案、基线及预算。
3. **Inspect**：仅读取已授权模型结构、版本固定的源码、可用 Hook、tensor 元数据、轻量检查结果。LLM 不获得服务密钥。
4. **Plan**：定义原生基线与候选方案、探索集/未见验证集、预算及停止条件。
5. **Implement**：生成或组合潜空间程序与参数 schema；静态校验、单元测试、能力契约检查、依赖许可检查。
6. **Execute**：在 GPU Runner 内按授权的阶段进行真实状态读取/介入；生成结果、日志、内部介入摘要和用量。
7. **Evaluate**：使用客观指标、冻结的评估器、必要时独立人工盲评。LLM 自评可以辅助但不能替代测试。
8. **Iterate**：仅用开发/探索集调整程序；保持实验记录，最多 N 次且不延长用户预算。
9. **Validate**：固定程序、参数策略、模型版本，在此前未见的 holdout 上运行；不允许再针对该 holdout 修程序后把结果称为盲测。
10. **Package**：验证成功才创建 Verified Capability，输出程序/报告/成本/限制。失败返回 partial/failed，保留证据与最佳候选，不承诺成功。
11. **Publish/Run**：用户确认发布后可调用 API；涉及私有客户资产默认不公开。

### 5.2 Tool contract（P0）

| Tool | 输入 / 返回 | 约束 |
|---|---|---|
| search_capabilities | 任务、模态、模型 → 匹配能力 / 证据 | 不跨租户读取私有技能 |
| inspect_model | 模型 ID、revision → 组件及支持介入点 | 受 allowlist、内存限制 |
| create_candidate | CapabilitySpec、程序/参数 → candidate ID | 版本化、代码/依赖检查、不可直接发布 |
| execute_candidate | candidate、输入、seed、预算 → run ID | 独立 GPU job、限资源、可取消 |
| evaluate_run | run ID、固定 evaluator → 评分和失败证据 | 不允许程序自报其通过 |
| compare_runs | baseline 与 candidate → 排名/质量/成本对比 | 同输入、seed 配对；预算可比 |
| finalize_capability | candidate、验证报告 → 可发布版本 | 独立验证通过、用户确认发布 |

Agent 采用可持久化的任务状态机（而非长期后台对话），LLM Provider Adapter 支持工具调用；首发只要求验证一个实际可用的 Coding LLM 供应商，配置上可替换第二个。Agent 生成代码的运行身份与控制平面不同，不能访问密钥或发布高权限资源。不得以预算为由跳过 holdout，任务失败须如实展示。

既有社区 LSP 复现只作为技术参考与基线候选，先审查数学正确性、许可证和实际 GPU 运行；不可直接采信社区自报指标。

## 6. Runtime 与模型适配

### 6.1 最小能力

- 固定版本模型加载、环境锁定、权重冻结（eval 模式、正常推理无训练；必要的局部 latent 梯度计算不更新权重）。
- 介入点注册：编码后、采样前后指定步、可访问注意力模块、解码前后，仅暴露实际可支持项。
- 张量形状/数据类型/设备/时空布局检查；指定目标区域、时段和锚点的确定性映射；每个模型单独解释采样时标。
- 原语：安全读取/复制、掩码混合、scheduler 对齐的局部重新加噪、特征运输/锚定、受支持的注意力导引、快照、解码预览、撤销干预。
- Scheduler/CFG/attention 路由差异由适配器负责；验证 mask 方向、方差、条件与无条件分支、采样步对齐，不套用未经验证的数学。
- 运行期检查 shape/dtype/device、异常数值、越界、显存预算，优先清晰拒绝不适用操作。
- 每次运行保留 model revision、scheduler、seed、参数、Runtime digest、介入点及摘要、结果文件、评估；只在授权/受控预算内存储小型中间状态。
- 允许不同硬件有数值误差；确定性优先固定 GPU/版本/seed，跨 GPU 用容差和任务指标比较，不承诺 bitwise 一致。
- 证明权重不变：加载后固定初始权重/版本，执行前后对模型参数做校验（真实 GPU Gate 全量或可验证流式哈希）；默认禁优化器和写权重操作，模型权重存储只读，记录可审计证据。

### 6.2 首发模型

| 模态 | 候选模型 | 选择理由 / 约束 |
|---|---|---|
| Image | Qwen/Qwen-Image 原版（Apache-2.0） | Flow/DiT 类生成、较多采样步，适合空间控制与内部干预验证；先量测显存、冷启动与吞吐，不假定某卡必然可运行 |
| Video | Wan-AI/Wan2.1-T2V-1.3B（Apache-2.0）；原生控制对比可使用 Wan2.1-VACE-1.3B | 较轻的视频基础模型及相关控制管线，便于真实 GPU 迭代；轨迹可控性需验证 |
| 备选 | FLUX.1-schnell（Apache-2.0） | 若图像主模型成本不合适可换，但少步采样可能影响迭代干预效果，替换时记录 ADR 并重新跑基线 |
| 暂不支持 | MiniMax-H3、Qwen-Image-2.1 | 前者社区许可存在地域限制；后者模型卡标为 qwen-research，不直接用于商业 MVP，先单独完成授权核查 |

选型默认对每个模型 pin revision/hash，记录源码与模型许可、第三方依赖 license、可分发范围；仅在满足许可与地域限制时启用。两模态发布门槛不变，具体模型可依实测替换。开源 SDK 的许可证不改变模型本身的授权，不包含权重。

使用 Diffusers/PyTorch 已有的管线扩展能力，避免 fork 大量推理代码。对具体 Pipeline 验证 callback 和 attention processor，而非假定所有模型的 callback 接口、tensor 输入和 scheduler 一致；模块化 Pipeline 的 callback 插入方式可能与传统管线不同。训练相关能力不在 MVP 范围。

## 7. 两个示范能力与科学验收

**原则：验证潜空间干预是否真的产生增益，而非拿普通 Prompt、打包后的后处理或原生控制接口冒充 LSP。** 先用可控的简单场景避免观测误差，再用合法、经过授权的业务样本验证跨任务表现。

| 示例 | 目标输入/输出 | 核心指标（越好越优） | 失败时提示 |
|---|---|---|---|
| Spatial Placement | 文本/可选合法参考样本、一个或两个目标对象、归一化 bounding box 或相对关系 → image | 数量匹配率、物体中心位置误差（按画布对角线归一化）、bbox IoU、关系满足率、质量/非目标结构变化 | 对象缺失、目标不可测、关系冲突、其他元素退化 |
| Motion Path Control | 短时视频生成目标、位置序列 (t,x,y)、关键时点及约束 → video | 轨迹误差（归一化）、关键点时间误差、跟踪率、对象一致性、质量/物理可行性审核 | 遮挡、跟踪器不确定、不可行轨迹、对象身份漂移 |

评估不能只使用 Agent 自写的一个代理指标。先冻结 evaluator（检测/分割/跟踪器及版本）；人工抽检检测置信度和真实视觉质量；低置信或无法检测的样本标为不可测或失败并报告，不能静默删掉。对软约束记录质量保真；对要求像素绝对一致的任务，明确 latent 方法不保证，必要时标为不支持或经用户同意采用外部确定性处理并标明方法。

### 7.1 实验设计

- 每类能力至少 30 个未见任务的 holdout；探索/开发/调参数据与 holdout 隔离。预先固定评价阈值、分组、样本、随机 seed（建议每个任务 2–3 个配对 seed，资源不足须提前声明并固定方案）、预算及失败计数。
- 对照 A：原始冻结模型 + 强 Prompt；对照 B：原生控制/外部处理可行时采用其最佳合理方案；对照 C：同一 LLM + GPU 预算的普通 Coding Agent（不使用 LSP 的能力复用/评估编排）；方法 D：LSP Agent + SDK。对照 B 若换模型/管线，应单列并说明成本不可直接等价。
- 按两种视角报告：同模型同种子同采样预算的单次运行；包含 Agent LLM、探索、全部失败重试、GPU 时间和冷启动的端到端预算匹配（或明确不可匹配并提供质量-成本对照）。
- 将候选程序/策略冻结后运行 holdout。输出成败、全部失败计数、95% CI 或适当重采样区间及样本量，注明 MVP 小样本结论不能证明泛化。
- 业务样本建议至少 10 个/模态；不纳入训练集；在客户访谈中确认指标是否反映真实痛点。
- 同时验证复用：同一 capability 版本在至少 10 个新输入上无 Agent 再写代码即可运行。

### 7.2 技术 Go/No-go 门槛（提案）

| Gate | 硬门槛 |
|---|---|
| G0 — 实际运行 | 两个模型基线真实 GPU 运行（含显存、耗时、seed、输出与日志）；至少一个真实 LSP 介入改变模型内部状态，并证明其作用于最终结果；排除无效 Hook/假程序；初始周至少两类候选操作的数学单元测试通过 |
| G1 — 技术价值 | 两种模态分别提交 holdout 报告；每种至少一项预先声明的目标指标较强基线改善 ≥15 个百分点（成功率），或连续误差相对下降 ≥20%；非目标质量指标不得出现不可接受退化（默认目标 ≤5 pp 成功率退化，连续指标单独预注册），同预算成本/成功率必须有合理价值，失败或不可测全量报告 |
| G2 — Agent 自主性 | Agent 对至少两个新任务（非预置完整程序）生成实际介入代码并在隔离 GPU 环境验证；模型/Adapter 不支持时正确拒绝；记录所有尝试及成本 |
| G3 — 复用性 | 两种能力都有冻结版本、可序列化包及独立 holdout；本地和云端重复执行，接受相应数值容差；至少 10 个新输入/能力可复用，发布路径不再调用 LLM 创造程序 |
| G4 — 工程可靠性 | ≥40 个独立任务/调用的真实端到端测试；目标 ≥95% 基础设施执行成功（模型达不到业务约束另计）；幂等/重试、取消确认、超时、预算、隔离、回滚、权限测试全通过，无严重未关闭缺陷 |
| G5 — MVP 交付 | 用户可由 Studio 创建任务、观察、确认、发布并用 API/Python 调用；开源 SDK 在干净环境安装/本地执行/导入导出，技术文档和实际结果证据齐全；闲置 GPU 缩为 0 经观察验证 |

阈值是研发目标而非现有成绩；G1 在两个模态上任何一个不通过时，允许延长实验或更换同许可约束下的模型，不降低门槛后宣称通用发布。若同预算没有实质性优势，对自研 Agent SDK 的差异化进行产品复盘，不先扩大 UI/市场投入。

## 8. 系统与部署架构

### 8.1 控制平面 / 执行平面分离

```mermaid
flowchart TD
  UI[Studio / SDK / REST Client] --> API[Cloudflare Workers API]
  API --> DB[PostgreSQL: task / capability / ledger]
  API --> Q[Cloudflare Queues + DLQ]
  API --> R2[R2: private inputs / artifacts]
  Q --> O[Durable Job State / Orchestrator]
  O --> LLM[LLM Provider Adapter]
  O --> G[GPU Provider Adapter]
  G --> W[On-demand isolated GPU Runner]
  W --> M[Model Adapter + open LSP Runtime]
  W --> EV[Independent Evaluator]
  W --> R2
  EV --> R2
  G --> O
  O --> DB
  API --> UI
```

| 层 | P0 选型 | 设计要求 |
|---|---|---|
| Studio | Next.js / React / TypeScript | 独立于模型；前端状态来自真实 API；Workers 兼容构建方式在早期验证，必要时采用静态前端与独立 API |
| API | Cloudflare Workers + TypeScript / Hono | 鉴权、结构化 schema、租户隔离、预算预约、任务/运行创建、查询 |
| DB | PostgreSQL（托管；Workers 使用受验证连接方式） | 状态/权限/版本/预算/账本唯一事实源；行级约束和事务 |
| Queue | Cloudflare Queues + DLQ | 短任务 dispatch、重试、异步推进；不在 consumer 等 GPU 全程结束 |
| Orchestrator | DB 状态机 + 短生命周期 Workers / 消息任务；必要时引入 Cloudflare Workflows | 可恢复状态、有限重试、取消、阶段 checkpoint；MVP 不维护常驻 Orchestrator |
| GPU | LocalRunner + 一个经实测的按需 GPU Provider Adapter（Runpod Serverless 为候选） | 有明确超时/取消/状态查询、单任务执行隔离；保留替代 provider 接口，不把单一厂商协议 leaking 到 SDK |
| Storage | R2 私有桶 | 短时域/对象限定的预签名 URL，输入/程序/输出/报告分开；签名与授予只由控制平面进行 |
| Secrets | 服务端受管密钥（可接 Infisical），Worker/GPU 凭证分离 | 不向 Agent 代码、浏览器或用户代码传递长期密钥；不记录明文；不进仓库 |
| Telemetry | 结构化事件、trace ID、指标、日志的 provider-neutral 封装 | 观测首字时间、冷启动、GPU 活跃时间、VRAM、推理成本、LLM tokens、成功/失败、队列延时、异常 |
| CI/CD | GitHub Actions | PR → lint/type checks → unit/integration/contract/security → 人工可控 GPU gate → staging/production；默认受保护 main，不直接推主干，不绕过 CI |

Cloudflare 承载业务控制平面，并不是 GPU 计算节点。Runpod Serverless 官方描述支持空闲缩至零，实际是否满足任意生成代码的隔离要求、冷启动成本和取消语义仍要在 P0 验证；若不满足，改用其他隔离的临时 GPU Job 实现。GPU 睡眠/缩容不等于不存在持久存储成本。

### 8.2 异步与幂等机制

Cloudflare Queues 是至少一次投递，因此提交/回调/取消都必须支持重复和乱序事件。数据库以 job ID、stage attempt ID、provider run ID、idempotency key、provider event ID 做唯一约束与状态转换防护，不能仅靠前端禁用按钮。

- 创建事务：校验租户与额度，冻结请求及预算，写 job + outbox；发送后更新记录，漏发由定时恢复任务补偿。
- 调度：consumer 短时间认领 attempt，写 provider 请求标识/执行租约，异步 submit GPU job，按 provider 能力传 idempotency key。若 submit 返回不确定，不盲目重发，优先查 provider 状态并走 reconcile。
- Completion：验证来自 provider 的事件/令牌或仅由受信轮询器推进，按 job/attempt 与版本 compare-and-swap，重复事件只记一次用量。回调不直接触发任意程序。超时/断联进入 timed_out/reconciling，有限 retry、DLQ、人工复核。
- Cancel：记录 cancel_requested，拒绝新 attempt，调用 GPU provider cancel/terminate；确认实际停止后标记 cancelled，最终按已发生用量结算；不能在 UI 先承诺已经停。
- Budget：创建时预算预留，启动每个 attempt 前按可知最坏情况保留余量；达到上限立即停止新运行。GPU 提交最大运行时，外部服务可能有延迟/取整等尾部费用，以成本缓冲和最终对账降低超支；不能虚假承诺第三方账单完全精确。
- 可靠性：恢复任务通过 schedule（例如定期扫描 stale leases）或持久化消息，不依赖服务器常驻。监控积压/重复提交/失败回调/DLQ，可手动重放经过授权的事件。

### 8.3 核心数据实体

所有私有实体携带 org_id/project_id，使用服务端认证上下文过滤；禁止仅凭用户提供的 ID 访问。所有时间 UTC 持久化，UI 按用户时区展示。

| Entity | 关键字段 / 约束 |
|---|---|
| organizations / members | id、role、quota；最小权限：owner、developer、viewer |
| models / adapters | model_id、revision、family、license、provider、hook_matrix、兼容状态 |
| projects / assets | owner、scope、object_key、digest、mime/size、retention |
| task_specs | task_id、版本、goal、hard/soft constraints、schema、budget、evaluator、data splits |
| jobs / attempts | status、revision、stage、provider_job_id、lease、attempt_no、cancel_requested、error_code |
| runs / artifacts | run_id、baseline/candidate 标签、seed、model/runtime revision、output keys、metrics relation、介入摘要 |
| capability_versions | capability_id、semver、digest、schema、candidate/verified/published/revoked、model compatibility、限制、report IDs |
| validation_reports | split_hash、baseline report、holdout metrics、样本数、quality data、失败计数、成本 |
| usage_ledger / budgets | reservation、settled GPU seconds/LLM tokens、cost estimate、event id、currency、额度、对账状态 |
| audit_events / outbox_events | actor、tenant、event、target、created_at、unique event identity、trace_id |

大文件只在 R2，不把媒体/原始权重/大张量塞入 PostgreSQL。Capability 的共享方式与客户样本存储分离，发行包默认为私有。私有样本默认仅当前团队可访问，可设置留存期、删除及导出；不用于模型训练，除非未来获得明确独立许可。

### 8.4 公共 REST 与调用客户端（拟议）

API version v1；任务均异步，响应返回 job ID、status URL，客户端使用带退避轮询/可选事件流，无需保持长请求。所有写操作支持 idempotency key；权限和错误结构稳定。

| Method / Path | 用途 |
|---|---|
| GET /v1/models | 可用模型及介入能力、版本、许可 |
| POST /v1/assets/presign | 校验租户/文件类型/大小并生成受限上传 URL |
| POST /v1/tasks | 创建任务规格（不开始高成本运算） |
| POST /v1/tasks/{id}/plan | 返回候选方案、评估方式、预算预估 |
| POST /v1/tasks/{id}/start | 用户确认预算后启动创建 |
| GET /v1/jobs/{id} | 阶段、进度、成本、产物、结构化失败 |
| POST /v1/jobs/{id}/cancel | 真实取消，返回 cancel_requested |
| GET /v1/capabilities | 本租户能力列表 |
| GET /v1/capabilities/{id}/versions/{version} | 版本、参数、模型、限制、报告 |
| POST /v1/capabilities/{id}/versions/{version}/publish | 验证发布、权限、许可和默认版本指针 |
| POST /v1/capabilities/{id}/versions/{version}/runs | 执行经过批准的固定版本 |
| GET /v1/runs/{id} | 查看调用状态、结果及用量（媒体通过短期 URL） |
| GET /v1/capabilities/{id}/versions/{version}/export | 导出用户拥有/授权的程序包 |
| GET /v1/usage | 查看项目用量、预留、结算 |

```python
# 托管 Capability Client 的拟议用法
from lsp_client import Client

client = Client(api_key=API_KEY)
job = client.capabilities.run(
    capability_id="spatial-placement",
    version="0.1.0",
    inputs={"prompt": "two objects", "target_region": [0.2, 0.2, 0.5, 0.5]},
)
result = client.jobs.wait(job.id, timeout=300)
```

SDK 同时提供本地 Runtime（无账户）与托管调用 Client（须认证），使用相同参数 schema。SDK 对 429/重试、取消、错误和幂等保证给出文档。MCP 在 MVP 优先作为本地/Agent 工具适配的可选入口；远程公开 MCP 服务不作为发布阻塞项，REST 与 Python 客户端 P0 必须完成。企业第三方应用优先绑定明确版本，避免默认版本悄悄改变结果。

## 9. 安全、许可、数据保护与成本边界

平台接受 Agent 生成的程序、模型及用户数据，视所有外部内容为不可信输入。以下是 P0 上线硬门槛，不是后置优化：

- **执行隔离**：控制平面与执行平面不同身份；单任务、短寿命隔离；只读模型权重与依赖镜像; 最小文件挂载、执行目录、内存/显存/CPU/时间/输出限制。Agent 代码不能获得 GPU provider、云储存、LLM、DB 等长效密钥，不能直接调用内部控制接口/其他租户资产。禁用默认外网、动态 pip 安装与任意第三方脚本；安装依赖由可信镜像构建进行，需审阅、pin 和扫描。
- 不能只靠 Python AST/allowlist 或 Prompt 判断完成安全隔离。云端任意代码只有在隔离边界验证通过后才能启用；若 GPU Provider 无可信隔离能力，初期仅运行审核过的声明式原语/受限合规代码，或由本地用户在其自主环境执行。此限制须在产品中明确展示；自主程序执行 G2 未达则不开公开 Beta。
- **密钥与租户**：隔离 identity，短期最小授权对象 URL 或 Broker；跨租户能力、日志、媒体、导出 URL、IDOR、修改发布状态等逐项测试；监控异常用量。存储桶默认私有，删除按保留政策执行。
- **业务与输出**：客户应拥有素材、模型、输出的必要授权；禁非法、侵权、欺诈、未同意的人身肖像滥用等用途，采用内容与任务检查、违规报告/处置；不从未授权素材重构内容。适用规则由发布前合规审阅确立，不依赖模型输出自我声明。
- **模型/依赖许可证**：Passport 清单记录原始模型、模型 revision、对软件/权重/输出的适用限制、商业权利、地域、再分发、归属/NOTICE；首次上线与变更时复核。官方 CMU 实验代码尚未证实公开且许可未知，不复制网站或伪代码当作有授权的源码。可独立实现已公开方法；社区 MIT 代码仅在审计、依赖许可及 NOTICE 合规后吸收。
- **发布安全**：验证报告绑定模型+程序+环境 digest，独立评价器与候选代码不在同一可写信任边界；防止程序自行改写评分。任何参数或依赖改变创建新版本并重验；可撤销、停用、回滚。
- **开源发布**：SDK 沿用仓库现有 Apache-2.0，Studio 沿用仓库现有 GPL-3.0；不改动 LICENSE。提供 NOTICE（如适用）、CONTRIBUTING、SECURITY.md、模型/依赖许可说明、安全报告渠道及供应链审计。独立托管服务的授权边界另行确认；不将密钥或用户资产混入公开镜像/仓库。
- 未取得安全、许可和隐私边界验证前，仅内部受控测试，不公开接受未知用户代码。

## 10. 成本与商业验证

### 10.1 Build / Run 两种价值计量

- **Build**：能力创建任务计量 LLM input/output、全部候选推理次数（包括失败）、GPU 活跃/初始化时间、评估计算、存储及必要带宽。区分开发阶段的一次性探索成本。
- **Run**：运行固定 capability 的 GPU/评估成本，不默认产生 LLM 探索成本。产品显示按输入尺寸与配置的估算值，实际结算后记录。
- 用户确认预算才能开始付费资源工作。MVP 推荐内部测试默认 cap：每个图像 Build 最多 5 次候选执行/45 GPU 分钟，每个视频 Build 最多 5 次/90 GPU 分钟；配总 LLM token 限额、单作业并发 1、最大时长；评估/holdout 单独受控预算预约，不能因默认预算消耗完跳过发布门槛。数字仅是启动保护参数，依据 G0 实际耗时重新设定，不代表已经证明可运行。
- 云 GPU 当没有请求时缩至 0；保留 weight cache 与短时同租户热复用是否省成本，视冷启动、隔离与保留费用决定。正式定价前测量 GPU provider 当前费率、冷启动、模型下载、缓存资源成本、重试和 LLM 费率。
- 不提前承诺具体收费金额/订阅包或无限量。在 Private Beta 记录按真实使用估算的成本账本和受控额度；先验证客户愿意重复用并付费，支付系统可用试点订单/账单，正式自助计费后续决定。

### 10.2 成功指标（目标，不是预测）

| 分类 | 指标/访谈证据 |
|---|---|
| Activation | 提交目标并至少一次运行真实能力，对输入/能力边界可理解 |
| Time to value | 首次可用能力耗时、失败次数、成本；与客户现有替代方案对比 |
| Reuse | 至少 3 个初期团队对同一能力在新任务中重复调用；区分演示与实际业务 |
| Business | 至少 2 个团队明确表示愿意付费试点、提供可核验需求或实际试点订单（非虚报），收集价格敏感点 |
| Unit economics | Build/Run 单独统计实测成本，按 p50/p95 输入档位展示；毛利预测须基于真实账单 |
| Product kill criteria | 同预算 LSP 不能提升质量/成本，能力不能复用，或客户只想要一次性生成、不愿为定制能力买单时，回到立项假设而不是扩张功能 |

开源开发者作为获客/适配生态，同时跟踪安装成功率、第三方适配贡献、社区 issue 质量和本地运行成功率，不把 GitHub stars 等同付费需求。

## 11. 工程目录与发布管理

已经创建两个公开仓库，采用双仓库开发而非 Monorepo；不额外创建 Agent 仓库。以 Studio 仓库的 docs/MVP_PLAN.md 为完整方案的主文档，SDK 同路径保持同步，以同一协议版本协同发布。

| 仓库 | 权属 / 职责 | 当前 LICENSE |
|---|---|---|
| [LSP-SDK](https://github.com/alexj11324/LSP-SDK) | Runtime、Ops、Adapter、CLI、Capability Client、Schema、可复现基准、SDK 测试与文档 | Apache-2.0 |
| [LSP-Studio](https://github.com/alexj11324/LSP-Studio) | Studio、API、Agent 编排、GPU 托管 Runner、独立评估服务、注册中心、计量、安全、部署及集成测试 | GPL-3.0 |

```text
LSP-SDK/
  packages/
    lsp-core/                   # model adapter contracts/runtime
    lsp-ops/                    # checked primitives
    lsp-adapters/               # Qwen, Wan
    lsp-cli/                    # local CLI
    lsp-client/                 # hosted API client
    schemas/                    # capability/spec/evaluation data contracts
  benchmarks/                  # manifests, evaluators, controls
  tests/                       # unit/contract/local GPU
  docs/

LSP-Studio/
  apps/
    studio/                     # React/TypeScript
    api/                        # Cloudflare Worker API
  services/
    agent/                      # Task planner/LLM tools/state machine
    gpu-runner/                 # Isolated execution of version-pinned SDK
    evaluator/                  # trusted evaluation service
  infra/                       # cloudflare/gpu/migrations
  tests/                       # integration/e2e/security/GPU
  docs/
```

SDK 仓库是 CapabilitySpec、Adapter、Runtime 和 Python API 契约的事实源。Studio/Agent 通过固定版本 SDK 依赖使用同一个 Runner，不把 SDK 源码复制一份形成双实现；跨仓库协议变更先在 SDK 完成兼容性审查、测试和版本发布，Studio 再升级依赖。公共仓库与托管服务不包含用户私有资产、密钥或未授权权重；Agent 代码所在仓库遵守已有 LICENSE，独立服务授权另行确认。CI 扫描依赖许可、Secrets 与供应链风险，权重和数据不进 Git，正式 PyPI 名称另行核查。SDK 提供 CPU smoke fixture（明确测试支架不能计真实 LSP 验收）和至少两个真实 GPU 示例。

协议优先，尽早 freeze v1 preview 合约和同源 schema；前端、服务端和 Python 共享 JSON Schema/OpenAPI 的契约测试。所有破坏性改动明确新版本迁移路径。生产部署遵循受保护 main、PR + CI，合入满足审核和测试条件的变更后自动部署，不绕过 CI；发布独立版本和回滚线。

## 12. 开发里程碑、任务分解、关键路径

以四周目标周期为规划，不假定团队人数、预算或 GPU 可立即取得。SDK、Agent、Studio 是三条产品线，但依赖一套核心协议和同一 Runtime。不先铺完整 UI，再回头实现模型能力。

| 阶段 | 目标 | Gate |
|---|---|---|
| W1 — 技术可行性 | 建立两模态 baseline；真实 GPU 介入；确定能调的状态和模型/显存成本；冻结 initial spec 与 evaluator | G0；技术效果无迹象时暂停投入 Studio，定位或换同许可模型 |
| W2 — Runtime + Agent 闭环 | 开源 SDK 本地路径、two adapters、隔离 GPU runner、Agent 自主候选-执行-评估-迭代、持久化 capability，初步复用 | G1/G2/G3 的阶段验证；开发集透明，未过 holdout 不发布 |
| W3 — Studio 与托管集成 | Workflow、登录权限、Create/Workspace/Capabilities/Models/Usage、API/Client、Queue/R2/DB、预算 | 真实端到端部署 staging；G3/G4 |
| W4 — Private Beta Gate | 完整 holdout 对照、复用与客户试用、SDK 开源 release、文档、版本回滚、计量/安全/按需缩容验证 | G1–G5 全部通过才发布 Private Beta |
| Contingency | 若硬件排队/许可证/隔离/基准失败，则延长 1–2 周或替换模型、缩小仍具真实价值的能力范围 | 不虚构通过；不为了按期移除两模态验证或自主 Agent |

### 12.1 可直接转为 issue 的 P0 Backlog

| ID | Owner workstream | Deliverable | 依赖 / 验收 |
|---|---|---|---|
| BASE-01 | Runtime | 选定并 pin 两模型、合法依赖、GPU baseline | 实际生成与耗时/VRAM/输出 |
| BASE-02 | Eval | 固定任务 spec、探索/holdout manifest、指标、人工抽检规则 | 不依赖 Agent 候选的自评 |
| SDK-01 | SDK | Python core、ModelAdapter、Capability schema、预算与错误规范 | BASE-01；CPU fixture、契约测试 |
| SDK-02 | SDK | 去噪后真实 hook、读取/干预、掩码与 scheduler、快照 | SDK-01；数学单元测试、真实干预 |
| SDK-03 | SDK | Qwen Image adapter | SDK-02；真实 GPU 输出差异与权重校验 |
| SDK-04 | SDK | Wan video adapter | SDK-02；带时间维度的实际操作 |
| SDK-05 | SDK | CLI、本地运行、导入导出、GPU 示例、开源 license/NOTICE | SDK-03/04；干净环境安装 |
| GPU-01 | Platform | LocalRunner 与按需 Provider adapter、镜像锁定、状态/取消 | BASE-01；真实 cold start / cancel / idle zero |
| SEC-01 | Platform | 隔离执行、身份和密钥边界、最小网络与对象授权、限资源 | GPU-01；安全测试通过方可跑未信任生成代码 |
| EVAL-01 | Eval | Baseline/candidate 真正评分，holdout 审核、成本匹配与报告 | BASE-02、SDK-03/04 |
| AGT-01 | Agent | CapabilitySpec 生成、可用模型/已有能力检索、预算确认 | SDK-01；真实接口、失败可用 |
| AGT-02 | Agent | LLM tool loop、候选程序检查与生成、运行/迭代 | SEC-01、SDK-03/04、EVAL-01；新任务产生代码 |
| AGT-03 | Agent | 固定程序 holdout gate、版本、artifact/manifest、可审计输出 | AGT-02、EVAL-01；候选不得冒充已验证 |
| CTRL-01 | Platform | REST auth/tenant/rate limit、DB migrations、任务状态机 | SDK-01；API + contract |
| CTRL-02 | Platform | Queues、Outbox、幂等、重试、DLQ、reconcile、取消 | GPU-01、CTRL-01；重复/乱序/超时 |
| CTRL-03 | Platform | R2 私有对象、配额与事件账本、用量/预算/审计 | CTRL-01；授权、回滚和成本测试 |
| STU-01 | Studio | Create（目标、样本、spec、预算、真实启动） | CTRL-01、AGT-01 |
| STU-02 | Studio | Workspace（实时状态、媒体预览、对照、日志、取消） | CTRL-02、AGT-02 |
| STU-03 | Studio | Capabilities/Models/Usage、测试/发布/版本与限制 | CTRL-03、AGT-03 |
| API-01 | SDK/Platform | 版本化调用 REST、Python Client、示例与重试幂等 | AGT-03、CTRL-02；调用不用探索 LLM |
| REL-01 | QA/Release | 两模态 holdout、普通 Agent 对照、40 条运行、权限与冷缩容 | 全部；G1–G5 |
| REL-02 | Release | 公共 SDK repo/package preview、文档、Studio private beta、回滚/runbook | REL-01；不宣称未测功能 |

可并行进行 UI 基础布局、schema、实际用户访谈、权限/Queue 骨架，但关键路径为 baseline → model adapter → 安全运行 → Agent 闭环 → 验证/能力发布 → Studio 端到端。每个 workstream 需要一个独立验收人或盲审流程；不以代码行数作为功能完成证据。

### 12.2 Definition of Done

- 合约、错误状态、单元/集成测试、真正 GPU 集成测试及输出证据与源代码一致；夹具仅作单测。
- 实验记录包括 seed、输入、输出、代码、模型与 Runtime 版本、GPU/费用和评分，失败尝试不隐藏。
- PR 不跳过 CI，license/privacy/spend/security gates 通过，关键 API 有契约测试，重大缺陷修复验证。
- Studio 不存在死按钮、假数据、静态假进度或编造评分；完整用户流和本地 SDK 路径由非作者复核。
- 发布记录关联 exact digest/revision；停止服务、撤销能力、回滚版本、关闭 GPU、恢复任务等操作有 runbook。
- 跨模态、自动探索、开源、本地执行、按需 GPU、API 自动复用缺一不可；MVP Beta 尚不等于规模化 SLA。

## 13. 风险清单与立项决策

| 风险 | 影响 | 缓解/停止条件 |
|---|---|---|
| 优于 Prompt/原生控制但不能优于普通同预算 Agent | SDK 只是包装，商业差异弱 | 独立对照、复用成本、稳定性和任务成功率；Gate 不过则调整定位 |
| 潜空间语义非通用 | 广泛适配不切实际 | 明确能力矩阵、声明式参数与模型 adapter 责任；先两模型 |
| 自动评价器被噪声/失败检测污染 | 评分虚高 | 冻结 evaluator、人工抽检、失败计入、评价器独立运行 |
| GPU 与 LLM 探索成本过高 | Build 边际亏损、等待长 | 较小模型/有限尝试、复用优先、预算卡点，记录质量成本前沿 |
| 生成程序执行风险 | 泄露私有样本或密钥、跨租户问题 | 物理/过程隔离、权限、无默认网络、资源限制，未验证则不公开 |
| 授权变化 | 商用不可用 | 模型/代码/数据许可分离、锁定版本、审阅与可撤销 |
| 官方方法未公开完整实现 | 研究不能轻易复现 | 独立实现，标记实验假设；官方源码公开后另审查是否兼容/引用 |
| 用户需要现成视频编辑而非能力开发 | 产品定位漂移 | 按实际 AI workflow/重复需求招募客户；UI 不扩展成 NLE |
| 过早自助收费 / marketplace | 分散研发 | 先定向试点和用量账本，确保每条能力可复用后再建设生态 |

**立项优先决策：**先实现真实两模态 baseline、一个真实受控潜空间介入并对照原始模型，同时进行 5–10 个目标团队的需求访谈；G0 后才批准完整云端开发路径。正式品牌/域名、模型商用授权、付费 GPU 资源、独立托管服务授权或采购前，分别决策并记录。两个仓库已创建且保留现有 LICENSE；此文不代表已经启动 GPU、采购资源或发布产品。

## 14. 一手技术依据（2027-01-01 核查或此前会话已核查）

本节仅支持基础设施可行性、公开状态及授权标签；不为本方案的目标指标/时间/成本背书。

1. CMU LSP 项目主页：<https://latent-space-programming.github.io/>。研究展示冻结模型内部状态干预；截至核查时完整论文与独立实验源码未确认公开。
2. CMU 官网仓库（非独立实验 SDK）：<https://github.com/latent-space-programming/latent-space-programming.github.io>
3. Diffusers callback 官方指南（不同 pipeline 接口差异）：<https://huggingface.co/docs/diffusers/en/using-diffusers/callback>
4. Diffusers Wan 管线官方文档：<https://huggingface.co/docs/diffusers/api/pipelines/wan>
5. 原版 Qwen-Image（Apache-2.0）：<https://huggingface.co/Qwen/Qwen-Image>
6. Qwen-Image-2.1（模型卡标示 qwen-research）：<https://huggingface.co/Qwen/Qwen-Image-2.1>
7. Wan 2.1 T2V 1.3B（Apache-2.0）：<https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B>
8. Wan 2.1 VACE 1.3B（Apache-2.0）：<https://huggingface.co/Wan-AI/Wan2.1-VACE-1.3B>
9. FLUX.1-schnell（Apache-2.0）：<https://huggingface.co/black-forest-labs/FLUX.1-schnell>
10. MiniMax H3 社区许可证：<https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE>
11. Cloudflare Queues delivery guarantees（at least once）：<https://developers.cloudflare.com/queues/reference/delivery-guarantees/>
12. Cloudflare Queues retries / DLQ：<https://developers.cloudflare.com/queues/configuration/batching-retries/>
13. Cloudflare R2 预签名 URL：<https://developers.cloudflare.com/r2/api/s3/presigned-urls/>
14. Runpod Serverless 官方 Overview（scale to zero）：<https://docs.runpod.io/serverless/overview>
15. 社区复现（仅作审计参考；不代表 CMU 官方）：<https://github.com/FranprzDev/lsp-lab>，<https://github.com/chenelex5-gif/whitebox-latent-space-programming>

---

**立项结论：**开源 SDK 建立可移植的执行与能力协议；Agent 将用户意图转化为经过验证的潜空间程序；Studio 将这种能力以专业用户可理解、可调用、可购买的形式交付。三者必须构成同一个真实的闭环，才能证明这是一个通用模型能力开发平台，而非特定模态的生成应用。
