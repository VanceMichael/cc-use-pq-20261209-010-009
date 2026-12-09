# 商品图档证据核查台

同一商品既可有平铺参照和实拍细节，也可有标注来源的场景渲染。值班人员收到的是自有格式的图档，先核对字节、身份、商品版次与参照，再从指定像素区域判断是否需要退回。商品显示计划须分别满足原图、细节、场景和披露条件。项目使用合成像素，不联网，不推断真实照片是不是 AI 生成。来源以受信任操作员登记的声明为准。

## 入门

使用 Node.js 22.15 或较新 22.x，在安装锁定依赖后运行 `npm test`。执行 `npm run build && npm run acceptance` 可看两件合成商品的完整办理流程；`npm run board` 演示换参照后的清单保留、位级撤回与确认替换。命令通过 `npm start -- --help` 查看。

- `pack EDITABLE IMAGE` 转换合成编辑图到二进制。`inspect` 查看身份，`layout` 回查头、元数据、图块和摘要。`preview` 可输出完整或指定区域的 PPM，`sample` 查询明确坐标，`patch` 输出两份同款同版图档的绝对色差图。
- `archive CATALOGUE NOTICES EVIDENCE [IMAGE ...]` 核对身份并制作完整可重放的证据档。相同字节仅保存一份。损坏图档或归属冲突不会替换原来的档案。
- `audit EVIDENCE REPORT` 写出商品、图档和比对区域的结论。用 `verify` 核对报告与同一档案，差异退出码为 2。`compare` 可对照两次办理。`product`、`area`、`trace` 追查当前结果的独立依据。`issues`、`actions` 和 `summary` 分别列出问题、待办和总体状态。
- `display` 仅列出已通过的商品。`shelf EVIDENCE CHANNEL` 按声明的渠道要求选择有效主图和细节图；追加 `LIST` 路径时把该渠道在当前证据时点的实际陈列位写成带密封的展示清单（同 `save-list`）。`issue` 为已通过商品写出带摘要的发布清单，`recheck` 独立复算。这里的发布为本地文件，摘要用于发现变动，不是公钥认证。

## 陈列清单、两个时点与撤回治理

门店可把每个渠道的陈列结果保存为密封展示清单（`shelf EVIDENCE CHANNEL LIST` 或 `save-list EVIDENCE CHANNEL LIST`）。清单记录渠道规则、证据摘要、每个实际陈列位所用图片的 id、字节摘要、来源/用途、披露状态和各比较区域结论，密封后不可静默改写。

某款的平铺参照更新后，用新证据档逐位复算旧清单：

- `verify-list EVIDENCE LIST` 用同一证据档重放清单（原清单应 `ok:true,mode:'reconstructed'`）；对不相干证据会返回 `ok:false` 且退出码 2。`show-list LIST` 查看清单原文。
- `check-list CURRENT LIST [OLD]` 输出每位 `kept`/`withdrawn` 判定与证据：参照摘要是否变化、失败区域的 `outcome/misses/peak/maxDelta/maxMisses`、超差像素样例与原因码。传入旧证据档时附带 `prior` 对照。
- `withdraw CURRENT LIST STATE [OLD]` 写出密封的当前撤回台账 `STATE`：只有当前材料自身不合格的陈列位进入 `withdrawals`，同清单中仍合格的位、其他渠道的清单和未换参照的商品（如 scarf）照常保留。台账读取已存在的同名状态时会保留已登记的说明与替换记录。
- `board STATE`（别名 `status`/`current`）汇总有效陈列：`continued`、`withdrawn`、`replaced` 与未解决撤回数。

撤回是位级的：例如旧主图只在袖边区域对新参照超差时，仅使用该旧主图的渠道位被撤；只使用另一张仍合格实拍的渠道不受影响。差异原因可直接追到区域像素结论与新旧参照摘要。

后到材料一律不得自动恢复陈列位：

- `note LIST NOTE [RECORD]`（别名 `statement`/`explain`/`add-note`）解析书面说明并判定指向：只引用清单所钉旧参照摘要的为 `stale-pinned-reference`（或 `stale-reference-identity`），引用当前参照的为 `points-to-current-reference`，均 `restores:false`。JSON 截断、UTF-8 损坏或字段非法直接以 `format`/`input` 失败，不写任何记录。
- `revision LIST RECORD [OUT]`（别名 `revision-record`）登记版次记录；损坏记录同样失败，合法记录只有 `recorded-no-evidentiary-effect` 效力。
- `intake STATE statement|revision DOC` 把上述材料连同原始字节摘要追加进撤回台账（重算密封），撤回位保持开放。
- 备用图片必须先经 `archive`/`audit` 进入证据档并独立通过比对与披露；`check-list` 对旧清单仍判旧位撤回。只有显式 `replace CURRENT LIST STATE IMAGE [NEW-LIST]`（别名 `restore`/`confirm-replacement`）确认该备用图对对应撤回位合格（`card.state==='valid'`、渠道来源策略、角色一致、非同一图片、未重复确认），才追加 `confirmed-replacement` 记录并签发 `generation+1`、`supersedes` 旧清单密封的新版清单；旧清单文件字节不变，仍可用原时点证据 `verify-list` 核对。

完整合成流程见 `npm run board`（`examples/board-flow.ts`，场景夹具在 `examples/board-stock.ts`）；端到端命令与治理规则由 `tests/board.test.ts`、`tests/board-cli.test.ts` 守护。

## 输入契约

商品册包含 `collection` 和 `variants`。每款填写 `id`、`revision`、`title`、`reference`、`requireDetail`、获准人员数组 `contributors` 和比较区域 `areas`。每条比较区域填写 `id`、`box`、通道允许差 `maxDelta` 和区域允许的超差像素数 `maxMisses`。比较使用同一坐标与各通道最大绝对差，超过允许值的像素才记为超差。比较范围缺失会保留待定。披露资料是 `image`、`origin` 与 `label` 的列表。渠道文件填写 `outlet`、`permitsRender`、`needsDetail`、`heroLimit`、`products`。选中列表为空时核对全册。

编辑图提供 `id`、`product`、`revision`、`author`、`origin`（`photograph` 或 `render`）、`purpose`（`reference`、`detail` 或 `hero`）、`source`（原图留空）、`width`、`height`、`background` 和 `rectangles`。色值为六位 RGB，区域采用整数左上坐标 `x`、`y` 以及 `width`、`height`，不包含右下端点。图档最大为 256×256 像素，图块为 16×16，靠边图块可短。文件支持直接 RGB 和定长计数色段，用相同外层摘要核对所有内部边界。示例见 `examples/stock.ts`。
