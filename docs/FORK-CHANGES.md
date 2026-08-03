# 本 fork 相对上游的改动

上游：`h675786161-prog/world-backstage`（remote 名 `origin`）
本 fork：`Hao19911125/world-backstage`（remote 名 `fork`）

这个文件单独记录 fork 独有的改动，**不要写进 README.md** —— README 上游每个版本都会大改，写在那里等于每次升级都手工解一次冲突。

## 基线

`1.0.4`（上游 commit `3c5a588`）。

上游已合并的 fork 改动（不需要再维护）：

- `fix/deepseek-v4-proxy-reasoning-effort`（PR #4）
- `fix/mobile-clock-form-draft`（PR #5）
- `feat/tag-filter`（PR #6）

## 自动跟随正文日期（`autoNarrativeClockSync`）

### 解决什么

世界钟模式下，模型经常把时间跳跃写进正文或世界文案（「九年过去……主世界历2042年春」），却仍然返回 `elapsed_minutes: 0` 且不申报 `clock_anchor`。结果是人物、暗流都按「九年后」更新了，顶栏世界历还停在旧日期，只能手动点「与正文校准」。

上游 1.0.4 已有的 `extractNarrativeTimeAnchor` 只挂在**手动**按钮上，不会每轮自动跑；而且它要求年月日俱全，匹配不了「2042年春」这种只给到季节的写法。

### 怎么做的

刻意做成**合成一个 `clock_anchor` 后交给上游既有的重新校准路径**，不另开时间推进通路 —— 这样能自动继承上游对审计、事件结算、精度的全部处理，日后升级的冲突面也最小。

`core.js`：

- `extractNarrativeCalendarDates(text)` — 在上游 `extractExplicitCalendarDate` 只认年月日的基础上，补 `YYYY年X季` 与裸 `YYYY年` 两种写法。高精度匹配会先占位，`2042年3月1日` 不会被裸年份规则重复收走；裸年份要求四位，`第3年` / `5年后` 不会被误当成公元纪年。
- `pickNarrativeClockJump(baseState, { narrativeText, worldCopy })` — 只返回**严格晚于**当前世界钟的日期，因此永远不会回拨；跨度超过 120 年视为解析错误丢弃；聊天正文优先于推演文案。
- `applySimulationResult` 中新增兜底：仅在「开关打开 + 时钟已锚定 + `timePolicy === 'world'` + 模型没有给出高置信 `calibrate` 锚点」时触发，合成 `date` 精度的 calibrate 锚点。
- 兜底生效时，模型的 `elapsed_minutes` 被限制在 24 小时内，避免「九年」被日期跳转和耗时估算各算一遍。

`index.js`：新增设置项 `autoNarrativeClockSync`（默认开），`settingsVersion` 提到 18，并传入 `applySimulationResult`。

`ui.js`：设置页「上下文与时间」里加开关。

测试：`tests/auto-narrative-clock-sync.test.mjs`（14 项）。

### 与被放弃方案的关系

fork 分支 `feat/follow-text-time` 曾把这做成第四档时间策略 `follow_text`，自带一整套 `extractNarrativeClockCandidates` / `pickFollowTextClockTarget` 解析器。上游 1.0.4 加入世界钟后与那套逻辑大面积重叠（`core.js` 有两处上千行的冲突区），因此改为现在这个复用上游解析路径的小改动。原分支保留未合并，仅作参考。

## 升级到上游新版本的做法

```bash
git fetch origin
git checkout main && git reset --hard origin/main   # main 只作上游镜像，不放自己的提交
git checkout feat/auto-narrative-clock-sync
git rebase main
```

注意上游 1.0.1 起把全仓库行尾从 CRLF 换成了 LF。若某次升级又出现「整个文件都冲突」，先确认是不是行尾变化，用 `git diff --ignore-cr-at-eol` 看真实改动量。
