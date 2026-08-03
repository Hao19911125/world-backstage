import test from 'node:test';
import assert from 'node:assert/strict';

import {
    addManualEvent,
    applySimulationResult,
    createInitialState,
    extractNarrativeCalendarDates,
    formatWorldCalendar,
    pickNarrativeClockJump,
    setWorldCalendar,
} from '../core.js';

// 已锚定在 2033年5月20日 09:00 的世界钟。
function anchoredState() {
    return setWorldCalendar(createInitialState({ worldName: '测试世界' }), {
        calendarName: '主世界历',
        year: 2033,
        month: 5,
        day: 20,
        hour: 9,
        minute: 0,
        reason: '测试锚点',
    });
}

function simulate(state, payload, options = {}) {
    return applySimulationResult(state, payload, {
        timePolicy: 'world',
        narrativeText: '',
        ...options,
    });
}

test('日期解析支持年月日、ISO、年+季节与裸年份', () => {
    assert.deepEqual(
        extractNarrativeCalendarDates('2042年3月1日，港口重新开放。')
            .map(item => [item.year, item.month, item.day, item.precision]),
        [[2042, 3, 1, 'date']],
    );
    assert.deepEqual(
        extractNarrativeCalendarDates('2042/3/1 的记录')
            .map(item => [item.year, item.month, item.day, item.precision]),
        [[2042, 3, 1, 'date']],
    );
    assert.deepEqual(
        extractNarrativeCalendarDates('主世界历2042年春。九年过去了。')
            .map(item => [item.year, item.month, item.day, item.precision]),
        [[2042, 3, 1, 'season']],
    );
    assert.deepEqual(
        extractNarrativeCalendarDates('2042年，旧港已经改名。')
            .map(item => [item.year, item.month, item.day, item.precision]),
        [[2042, 1, 1, 'year']],
    );
});

test('高精度写法会占位，同一段文字不会被裸年份规则重复收走', () => {
    const found = extractNarrativeCalendarDates('2042年3月1日');
    assert.equal(found.length, 1);
    assert.equal(found[0].precision, 'date');

    const seasonOnly = extractNarrativeCalendarDates('2042年春');
    assert.equal(seasonOnly.length, 1);
    assert.equal(seasonOnly[0].precision, 'season');
});

test('“第3年”“5年后”这类相对写法不会被当成公元纪年', () => {
    assert.deepEqual(extractNarrativeCalendarDates('第3年的冬天，又过了5年。'), []);
});

test('只接受严格更晚的日期，永远不回拨时钟', () => {
    const state = anchoredState();
    assert.equal(pickNarrativeClockJump(state, { narrativeText: '2030年1月1日' }), null);
    assert.equal(pickNarrativeClockJump(state, { narrativeText: '2033年5月20日' }), null);
    assert.equal(pickNarrativeClockJump(state, { narrativeText: '今天没有日期。' }), null);

    const jump = pickNarrativeClockJump(state, { narrativeText: '2033年5月21日' });
    assert.equal(jump.year, 2033);
    assert.equal(jump.day, 21);
});

test('聊天正文优先于推演文案', () => {
    const jump = pickNarrativeClockJump(anchoredState(), {
        narrativeText: '2035年1月1日，他回到旧港。',
        worldCopy: '主世界历2042年春。',
    });
    assert.equal(jump.source, 'chat');
    assert.equal(jump.year, 2035);
});

test('模型写出跨年文案却填 elapsed_minutes: 0 时，世界钟自动跟上', () => {
    const next = simulate(anchoredState(), {
        elapsed_minutes: 0,
        world: { title: '主世界历2042年春', detail: '九年过去，港口早已改名。' },
    });

    const clock = formatWorldCalendar(next);
    assert.equal(clock.year, 2042);
    assert.equal(clock.month, 3);
    assert.equal(clock.dayOfMonth, 1);
    // 未解析到钟点时沿用当前时分，不会跳到午夜。
    assert.equal(clock.hour, 9);
    assert.equal(clock.minute, 0);
});

test('自动跟随会留下重新校准的审计记录', () => {
    const next = simulate(anchoredState(), {
        elapsed_minutes: 0,
        world: { title: '2042年春', detail: '' },
    });
    const entry = next.audit.find(item => item.type === 'clock_anchor_recalibrated');
    assert.ok(entry, '应当写入 clock_anchor_recalibrated 审计');
    assert.match(entry.reason, /2042年春/);
});

test('关闭开关后不再自动跟随正文日期', () => {
    const next = simulate(anchoredState(), {
        elapsed_minutes: 0,
        world: { title: '主世界历2042年春', detail: '' },
    }, { autoNarrativeClockSync: false });

    assert.equal(formatWorldCalendar(next).year, 2033);
});

test('只在世界钟模式生效，其余三档不受影响', () => {
    for (const timePolicy of ['explicit', 'cautious', 'open']) {
        const next = simulate(anchoredState(), {
            elapsed_minutes: 0,
            world: { title: '主世界历2042年春', detail: '' },
        }, { timePolicy });
        assert.equal(formatWorldCalendar(next).year, 2033, `${timePolicy} 档不应自动跳转`);
    }
});

test('模型自己给出高置信 calibrate 锚点时，不被正文兜底覆盖', () => {
    const next = simulate(anchoredState(), {
        elapsed_minutes: 0,
        world: { title: '主世界历2042年春', detail: '' },
        clock_anchor: {
            mode: 'calibrate',
            year: 2036,
            month: 8,
            day: 9,
            hour: 14,
            minute: 30,
            precision: 'minute',
            confidence: 'high',
        },
    });

    const clock = formatWorldCalendar(next);
    assert.equal(clock.year, 2036);
    assert.equal(clock.month, 8);
    assert.equal(clock.dayOfMonth, 9);
});

test('跨度超过 120 年的解析结果会被丢弃', () => {
    const state = anchoredState();
    assert.equal(pickNarrativeClockJump(state, { narrativeText: '9999年1月1日' }), null);

    const next = simulate(state, {
        elapsed_minutes: 0,
        world: { title: '9999年1月1日', detail: '' },
    });
    assert.equal(formatWorldCalendar(next).year, 2033);
});

test('时钟尚未锚定时走原有的首次锚定路径，不走正文兜底', () => {
    const next = simulate(createInitialState({ worldName: '测试世界' }), {
        elapsed_minutes: 0,
        world: { title: '主世界历2042年春', detail: '' },
    });

    // 首次锚定只认年月日；只有季节写法时应保持“等待校准”，不被兜底逻辑提前锚定。
    assert.equal(next.clock.anchored, false);
});

test('日期已跳转时，模型的巨额 elapsed_minutes 不会被重复叠加', () => {
    const next = simulate(anchoredState(), {
        // 模型同时写了“2042年春”并估了九年的分钟数：只应跳一次。
        elapsed_minutes: 9 * 365 * 24 * 60,
        world: { title: '主世界历2042年春', detail: '' },
    });

    const clock = formatWorldCalendar(next);
    assert.equal(clock.year, 2042);
    assert.equal(clock.month, 3);
    // 最多再多推进一天。
    assert.ok(clock.dayOfMonth <= 2, `不应超出 3月2日，实际 ${clock.date}`);
});

test('自动跟随后事件按跳过的时长结算', () => {
    const base = addManualEvent(anchoredState(), {
        id: 'harbor',
        title: '港口重建',
        clock_mode: 'duration',
        duration_minutes: 30 * 24 * 60,
        visibility: 'known',
    });
    assert.equal(base.events.find(event => event.id === 'harbor').status, 'active');

    const next = simulate(base, {
        elapsed_minutes: 0,
        world: { title: '主世界历2042年春', detail: '' },
    });

    // 跳过九年，一个三十天的事件必须已经结算，而不是停在 active。
    assert.notEqual(next.events.find(event => event.id === 'harbor')?.status, 'active');
});
