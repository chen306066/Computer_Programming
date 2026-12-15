/*
 * stats_panel.js
 * 常見事故統計分析：顯示模組（把 accident_stats.js 算好的結果畫成數字卡片＋圖表）
 *
 * 需要先載入 Chart.js：
 *   <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
 *
 * 用法：
 *   StatsPanel.mount(document.getElementById('statsPanel'));
 *
 * mount 之後會自動接收熱點地圖送出的統計結果：
 *   - 地圖在同一頁：監聽 window 的 'accident-stats' 事件
 *   - 地圖放在 iframe：監聽 postMessage（type: 'accident-stats'）
 * 也可以自己呼叫 StatsPanel.render(stats)。
 */
(function (global) { 
    'use strict';

    var COLOR_BAR = '#257de0';
    var COLOR_BAR_WEAK = '#a9c8f0';   // 件數太少、比例不穩定的項目
    var COLOR_GRID = '#e6e6e6';
    var COLOR_TEXT = '#666666';

    var root = null;
    var LABELS_VEH = ['機車', '小客車', '大客／貨車', '慢車／自行車', '行人', '其他／未知'];
    var LABELS_PER = ['清晨 (04-06時)', '上午通勤 (07-11時)', '下午 (12-16時)', '傍晚尖峰 (17-19時)', '夜間深夜 (20-03時)'];
    var charts = {};

    var CSS = [
        '.sp-root{font-family:"Microsoft JhengHei",Arial,sans-serif;color:#191919;}',
        '.sp-empty{padding:28px;text-align:center;color:#777;background:#fafafa;border:1px dashed #ccc;border-radius:10px;}',
        '.sp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px;}',
        '.sp-kpi{background:#fff;border:1px solid #e3e3e3;border-radius:10px;padding:12px 14px;}',
        '.sp-kpi .k-label{font-size:13px;color:#666;}',
        '.sp-kpi .k-value{font-size:26px;font-weight:bold;margin-top:4px;font-variant-numeric:tabular-nums;}',
        '.sp-kpi .k-sub{font-size:12px;color:#777;margin-top:2px;}',
        '.sp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;}',
        '.sp-card{background:#fff;border:1px solid #e3e3e3;border-radius:10px;padding:12px 14px;}',
        '.sp-card h4{margin:0 0 2px 0;font-size:15px;}',
        '.sp-card .c-note{font-size:12px;color:#777;margin:0 0 6px 0;min-height:1em;}',
        '.sp-canvas{position:relative;height:260px;}',
        '.sp-card.tall .sp-canvas{height:340px;}',
        '.sp-card details{margin-top:6px;font-size:12px;}',
        '.sp-card summary{cursor:pointer;color:#0275d8;}',
        '.sp-card table{width:100%;border-collapse:collapse;margin-top:6px;}',
        '.sp-card th,.sp-card td{padding:3px 6px;border-bottom:1px solid #eee;text-align:right;font-variant-numeric:tabular-nums;}',
        '.sp-card th:first-child,.sp-card td:first-child{text-align:left;}',
        '.sp-nodata{display:flex;align-items:center;justify-content:center;height:100%;color:#888;font-size:13px;}',
        '.sp-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;margin:0 0 6px 0;font-size:13px;color:#555;}',
        '.sp-metric{border:1px solid #c9d6ea;background:#fff;color:#1f3b5c;border-radius:999px;padding:5px 14px;font-size:13px;cursor:pointer;font-family:inherit;}',
        '.sp-metric.active{background:#257de0;border-color:#257de0;color:#fff;}',
        '.sp-metric:disabled{opacity:.45;cursor:not-allowed;}',
        '.sp-metric-hint{font-size:12px;color:#777;text-align:right;margin:0 0 12px 0;}',
        '.sp-rank{position:relative;background:#fff;border:1px solid #e3e3e3;border-radius:10px;padding:12px 14px;margin:6px 0 16px 0;}',
        '.sp-rank li[data-i]{cursor:pointer;border-radius:6px;}',
        '.sp-rank li[data-i]:hover{background:#f6f9ff;}',
        '.sp-rank li.active{background:#eef3ff;}',
        '.sp-pop{position:absolute;z-index:50;background:#fff;border:1px solid #c9d6ea;border-radius:10px;box-shadow:0 8px 24px rgba(15,30,60,.18);padding:12px 14px;font-size:13px;line-height:1.6;color:#222;box-sizing:border-box;}',
        '.sp-pop .pop-close{position:absolute;top:6px;right:8px;border:none;background:none;font-size:20px;line-height:1;cursor:pointer;color:#888;padding:2px 6px;}',
        '.sp-pop .pop-title{font-weight:bold;font-size:15px;padding-right:24px;}',
        '.sp-pop .pop-sub{font-size:12px;color:#666;margin-bottom:6px;}',
        '.sp-pop .pop-sec{margin-top:8px;}',
        '.sp-rank .sp-pop ol,.sp-rank .sp-pop ul{margin:2px 0 0 0;padding-left:20px;}',
        '.sp-rank .sp-pop ol{list-style:decimal;}',
        '.sp-rank .sp-pop ul{list-style:disc;}',
        '.sp-rank .sp-pop li{display:list-item;padding:1px 0;border:none;cursor:auto;}',
        '.sp-pop .pop-note{margin-top:10px;font-size:11px;color:#888;}',
        '.sp-rank h4{margin:0 0 2px 0;font-size:15px;}',
        '.sp-rank .c-note{font-size:12px;color:#777;margin:0 0 10px 0;}',
        '.sp-rank-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:16px;}',
        '.sp-rank h5{margin:0 0 6px 0;font-size:13px;color:#1f3b5c;}',
        '.sp-rank ol{list-style:none;margin:0;padding:0;}',
        '.sp-rank li{display:flex;align-items:center;gap:10px;padding:7px 4px;border-bottom:1px solid #f0f0f0;}',
        '.sp-rank li:last-child{border-bottom:none;}',
        '.sp-rank .r-no{flex:0 0 24px;height:24px;border-radius:50%;background:#eef3fa;color:#1f3b5c;font-weight:bold;font-size:12px;display:flex;align-items:center;justify-content:center;}',
        '.sp-rank li:first-child .r-no{background:#257de0;color:#fff;}',
        '.sp-rank .r-main{flex:1;min-width:0;}',
        '.sp-rank .r-name{font-size:14px;font-weight:bold;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.sp-rank .r-meta{font-size:12px;color:#666;margin-top:2px;font-variant-numeric:tabular-nums;}',
        '.sp-rank .r-go{flex:0 0 auto;border:1px solid #c9d6ea;background:#fff;color:#1f52d6;border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;font-family:inherit;}',
        '.sp-rank .r-go:hover{background:#eef3ff;}',
        '.sp-rank .r-empty{font-size:13px;color:#888;padding:6px 4px;}',
        '.sp-hidden{display:none;}'
    ].join('\n');

    // 圖表設定：id、標題、取資料的方式、是否橫向
    var CHARTS = [
        { id: 'trend',      title: '年度事故趨勢',          type: 'line' },
        { id: 'vehicle',    title: '交通工具大類（第一當事人）' },
        { id: 'period',     title: '發生時段' },
        { id: 'weather',    title: '天候狀況' },
        { id: 'district',   title: '行政區事故件數排名',    horizontal: true, tall: true },
        { id: 'road',       title: '道路型態',              horizontal: true, tall: true },
        { id: 'cause',      title: '前十大肇因',            horizontal: true, tall: true }
    ];

    function isSet(v) { return v !== undefined && v !== null && v !== '' && v !== 'ALL'; }
    function fmt(n) { return (n || 0).toLocaleString('zh-TW'); }
    function pct(a, b, digits) {
        if (!b) return '—';
        return (a / b * 100).toFixed(digits === undefined ? 1 : digits) + '%';
    }
    function el(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined) e.innerHTML = html;
        return e;
    }
    function shortLabel(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; }

    function injectCss() {
        if (document.getElementById('sp-style')) return;
        var st = el('style'); st.id = 'sp-style'; st.textContent = CSS;
        document.head.appendChild(st);
    }

    function buildSkeleton() {
        root.innerHTML = '';
        root.classList.add('sp-root');
        var empty = el('div', 'sp-empty', '請在熱點地圖選擇條件並點擊「套用篩選」，統計資料會在這裡同步更新。');
        empty.id = 'sp-empty';
        root.appendChild(empty);

        var body = el('div', 'sp-hidden'); body.id = 'sp-body';
        var kpis = el('div', 'sp-kpis'); kpis.id = 'sp-kpis';
        body.appendChild(kpis);
        var bar = el('div', 'sp-toolbar', '<span>圖表顯示：</span>' +
            Object.keys(METRICS).map(function (m) {
                return '<button type="button" class="sp-metric" data-metric="' + m + '">' + METRICS[m].label + '</button>';
            }).join(''));
        body.appendChild(bar);
        var hint = el('p', 'sp-metric-hint', ''); hint.id = 'sp-metric-hint';
        body.appendChild(hint);
        bar.addEventListener('click', function (e) {
            var btn = e.target.closest('.sp-metric');
            if (btn && !btn.disabled) setMetric(btn.getAttribute('data-metric'));
        });
        var grid = el('div', 'sp-grid');
        CHARTS.forEach(function (c) {
            var card = el('div', 'sp-card' + (c.tall ? ' tall' : ''));
            card.id = 'sp-card-' + c.id;
            card.appendChild(el('h4', null, c.title));
            card.appendChild(el('p', 'c-note', ''));
            var box = el('div', 'sp-canvas');
            box.appendChild(el('canvas'));
            box.appendChild(el('div', 'sp-nodata sp-hidden', ''));
            card.appendChild(box);
            card.appendChild(el('details', null, '<summary>查看表格</summary><div class="c-table"></div>'));
            grid.appendChild(card);
        });
        body.appendChild(grid);
        root.appendChild(body);
    }

    function renderKpis(s) {
        var cat = (s.filters || {}).category;
        var onlyA1 = cat === 'A1', onlyA2 = cat === 'A2';
        // 除了年份以外都沒篩選時，占全市比例一定是 100%，不顯示
        var shareText = (s.share === null || s.total === s.base) ? '' :
            '占所選年份全市事故 ' + pct(s.total, s.base, 1);
        var items = [['事故案件數', fmt(s.total), shareText]];
        // 有篩選事故類別時，A1／A2 卡片不是 0 就是和事故案件數相同，所以不顯示
        if (!onlyA1 && !onlyA2) {
            items.push(['A1 死亡事故', fmt(s.a1), 'A1 占比 ' + pct(s.a1, s.total, 2)]);
            items.push(['A2 受傷事故', fmt(s.a2), 'A2 占比 ' + pct(s.a2, s.total, 1)]);
        }
        // A2 事故的死亡人數一定是 0（資料中 A2 沒有死亡），只看 A2 時不顯示
        if (!onlyA2) items.push(['死亡人數', fmt(s.deaths), '']);
        items.push(['受傷人數', fmt(s.injuries), s.total ? '平均每件事故 ' + (s.injuries / s.total).toFixed(2) + ' 人受傷' : '']);
        document.getElementById('sp-kpis').innerHTML = items.map(function (it) {
            return '<div class="sp-kpi"><div class="k-label">' + it[0] + '</div>' +
                   '<div class="k-value">' + it[1] + '</div>' +
                   '<div class="k-sub">' + it[2] + '</div></div>';
        }).join('');
    }

    // ===== 圖表檢視方式：事故件數／A1 死亡率／平均每件死傷人數 =====
    var MIN_N = 30;   // 比例類檢視時，件數少於這個數字的項目比例不穩定
    var METRICS = {
        count:    { label: '事故件數' },
        a1rate:   { label: 'A1 死亡率' },
        casualty: { label: '平均每件死傷人數' }
    };
    var metric = 'count';
    var lastStats = null;

    function metricValue(b) {
        if (metric === 'a1rate')   return b.count ? b.a1 / b.count * 100 : 0;
        if (metric === 'casualty') return b.count ? (b.deaths + b.injuries) / b.count : 0;
        return b.count;
    }
    function metricText(v) {
        if (metric === 'a1rate')   return v.toFixed(2) + '%';
        if (metric === 'casualty') return v.toFixed(2) + ' 人';
        return fmt(v);
    }
    // 排名型的圖（行政區、道路型態、肇因）：比例檢視時只留件數夠多的項目，並依比例重新排序
    function rankBuckets(list, limit) {
        if (metric === 'count') return list.slice(0, limit);
        return list.filter(function (b) { return b.count >= MIN_N; })
                   .sort(function (a, b) { return metricValue(b) - metricValue(a); })
                   .slice(0, limit);
    }
    function rankNote() {
        return metric === 'count' ? '' : '依' + METRICS[metric].label + '由高到低排序，只列出 ' + MIN_N + ' 件以上的項目。';
    }

    // ===== 危險熱點排行榜 =====
    function escapeHtml(t) {
        return String(t).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function renderRankList(ol, list) {
        if (!list || !list.length) { ol.innerHTML = '<li class="r-empty">沒有資料</li>'; return; }
        ol.innerHTML = list.map(function (p, i) {
            var place = escapeHtml(JSON.stringify({ label: p.label, lat: p.lat, lng: p.lng }));
            return '<li data-i="' + i + '" tabindex="0" title="點一下看詳細資訊"><span class="r-no">' + (i + 1) + '</span>' +
                   '<div class="r-main"><div class="r-name" title="' + escapeHtml(p.label) + '">' + escapeHtml(p.label) + '</div>' +
                   '<div class="r-meta">' + escapeHtml(p.district) + '｜' + fmt(p.count) + ' 件｜A1 ' + fmt(p.a1) + ' 件｜死傷 ' + fmt(p.deaths + p.injuries) + ' 人</div></div>' +
                   '<button type="button" class="r-go" data-place="' + place + '">地圖上查看</button></li>';
        }).join('');
    }
    // ===== 排行榜的詳細資訊小框 =====
    // 點排行榜的某一列，顯示該地點的細節，並和「目前篩選的整體」比較，列出比較突出的特徵與改善建議。
    // 建議表（肇因 → 建議）由市政分析傳入：renderRanking(container, stats, { suggest: function (cause) {...} })
    var FACTOR_TIPS = {
        vehicle: ['檢討機車待轉區、機車專用道與路口停等空間', '檢討汽車轉彎動線與車速管理', '檢討大型車內輪差警示與轉彎視距',
                  '檢討自行車道與慢車動線', '加強行人穿越設施、行人早開時相與照明', ''],
        period:  ['清晨車速較快，可加強速度管理', '通勤尖峰車流大，可檢討號誌時制與車道配置', '',
                  '傍晚尖峰視線轉暗，可檢查照明與號誌時制', '夜間可檢查路燈照明與標線反光，並加強酒駕取締'],
        rain:    '雨天事故比例偏高，可檢查路面排水、抗滑與標線反光'
    };
    function share(n, d) { return d ? n / d * 100 : 0; }
    function pctText(v) { return v.toFixed(1) + '%'; }

    function placeFactors(p, s) {
        var d = p.detail, out = [], tips = [];
        var avg = p.count ? (p.deaths + p.injuries) / p.count : 0;
        var allAvg = s.total ? (s.deaths + s.injuries) / s.total : 0;
        if (allAvg && avg > allAvg * 1.1)
            out.push('平均每件死傷 ' + avg.toFixed(2) + ' 人，高於目前篩選整體的 ' + allAvg.toFixed(2) + ' 人，事故嚴重度偏高。');
        if (p.a1 > 0) out.push('曾發生 A1 死亡事故 ' + p.a1 + ' 件，建議優先檢討。');
        // 比整體高出 10 個百分點以上、且至少 5 件，才算「突出」
        d.vehicle.forEach(function (n, i) {
            var a = share(n, p.count), b = share(s.byVehicle[i] ? s.byVehicle[i].count : 0, s.total);
            if (n >= 5 && a - b >= 10) {
                out.push(LABELS_VEH[i] + '事故比例 ' + pctText(a) + '，高於整體 ' + pctText(b) + '。');
                if (FACTOR_TIPS.vehicle[i]) tips.push(FACTOR_TIPS.vehicle[i]);
            }
        });
        d.period.forEach(function (n, i) {
            var a = share(n, p.count), b = share(s.byPeriod[i] ? s.byPeriod[i].count : 0, s.total);
            if (n >= 5 && a - b >= 10) {
                out.push(LABELS_PER[i] + '的事故比例 ' + pctText(a) + '，高於整體 ' + pctText(b) + '。');
                if (FACTOR_TIPS.period[i]) tips.push(FACTOR_TIPS.period[i]);
            }
        });
        var rainA = share(d.weather[2], p.count), rainB = share(s.byWeather[2] ? s.byWeather[2].count : 0, s.total);
        if (d.weather[2] >= 3 && rainA - rainB >= 5) {
            out.push('雨天事故比例 ' + pctText(rainA) + '，高於整體 ' + pctText(rainB) + '。');
            tips.push(FACTOR_TIPS.rain);
        }
        if (d.causes.length && d.causeRows) {
            var c = d.causes[0], all = (s.allCauses || []).filter(function (x) { return x.label === c.label; })[0];
            var a = share(c.count, d.causeRows), b = share(all ? all.count : 0, s.causeRows);
            if (c.count >= 3 && a - b >= 10)
                out.push('「' + c.label + '」占此地點肇因 ' + pctText(a) + '，明顯高於整體 ' + pctText(b) + '。');
        }
        return { factors: out, tips: tips };
    }

    function detailHtml(p, s, opts) {
        var d = p.detail, isInter = / 路口$/.test(p.label);
        var avg = p.count ? (p.deaths + p.injuries) / p.count : 0;
        var allAvg = s.total ? (s.deaths + s.injuries) / s.total : 0;
        var topIdx = function (arr) { var m = 0; arr.forEach(function (v, i) { if (v > arr[m]) m = i; }); return m; };
        var vi = topIdx(d.vehicle), pi = topIdx(d.period);
        var f = placeFactors(p, s);
        var h = [];
        h.push('<button type="button" class="pop-close" aria-label="關閉">×</button>');
        h.push('<div class="pop-title">' + escapeHtml(p.label) + '</div>');
        h.push('<div class="pop-sub">' + escapeHtml(p.district) + '｜' + (isInter ? '路口' : '路段') +
               (d.road ? '｜道路型態以' + escapeHtml(d.road.label) + '為主' : '') + '</div>');
        h.push('<div class="pop-sec"><b>事故概況</b><br>' + fmt(p.count) + ' 件，A1 死亡事故 ' + fmt(p.a1) + ' 件；死亡 ' +
               fmt(p.deaths) + ' 人、受傷 ' + fmt(p.injuries) + ' 人。<br>平均每件死傷 ' + avg.toFixed(2) +
               ' 人（目前篩選整體 ' + allAvg.toFixed(2) + ' 人）。</div>');
        h.push('<div class="pop-sec"><b>事故特徵</b><br>主要車種：' + LABELS_VEH[vi] + ' ' + pctText(share(d.vehicle[vi], p.count)) +
               '（整體 ' + pctText(share(s.byVehicle[vi].count, s.total)) + '）<br>最常發生時段：' + LABELS_PER[pi] + ' ' +
               pctText(share(d.period[pi], p.count)) + '（整體 ' + pctText(share(s.byPeriod[pi].count, s.total)) + '）<br>雨天比例：' +
               pctText(share(d.weather[2], p.count)) + '（整體 ' + pctText(share(s.byWeather[2].count, s.total)) + '）</div>');
        if (d.causeRows && d.causes.length) {
            h.push('<div class="pop-sec"><b>主要肇因</b>（有肇因資料 ' + fmt(d.causeRows) + ' 件，未判定 ' + fmt(d.undetermined) + ' 件）<ol>' +
                   d.causes.map(function (c) {
                       return '<li>' + escapeHtml(c.label) + '：' + fmt(c.count) + ' 件（' + pctText(share(c.count, d.causeRows)) + '）</li>';
                   }).join('') + '</ol></div>');
        } else {
            h.push('<div class="pop-sec"><b>主要肇因</b><br>所選年份沒有公開的肇因資料（2019 年以前）。</div>');
        }
        h.push('<div class="pop-sec"><b>可能相關因素</b>（與目前篩選整體比較）' + (f.factors.length
            ? '<ul>' + f.factors.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') + '</ul>'
            : '<br>此地點的車種、時段、天候等特徵與整體相近，事故多可能與車流量大有關（本資料不含車流量）。') + '</div>');
        var sugg = [];
        if (d.causes.length && opts && opts.suggest) {
            var r = opts.suggest(d.causes[0].label);
            if (r) sugg.push('針對主要肇因「' + d.causes[0].label + '」：' + r);
        }
        f.tips.forEach(function (t) { if (sugg.indexOf(t) === -1) sugg.push(t); });
        sugg.push(isInter ? '路口可檢討號誌時相、轉彎動線與行人穿越設計' : '路段可檢討速度管理、車道配置與路側停車');
        h.push('<div class="pop-sec"><b>改善建議</b><ul>' + sugg.map(function (t) { return '<li>' + escapeHtml(t) + '。</li>'; }).join('') + '</ul></div>');
        h.push('<div class="pop-note">' + (p.count < 30 ? '此地點件數較少，比例僅供參考。' : '') +
               '以上為描述性比較，不能推論因果，仍需現地調查確認。</div>');
        return h.join('');
    }

    function closePop(container) {
        var pop = container.querySelector('.sp-pop');
        if (pop) pop.remove();
        var act = container.querySelector('.sp-rank li.active');
        if (act) act.classList.remove('active');
    }
    function openPop(container, li) {
        var s = container._spStats, opts = container._spOpts;
        var list = li.parentNode.classList.contains('sp-rank-inter') ? s.topIntersections : s.topSegments;
        var p = list[+li.getAttribute('data-i')];
        if (!p || !p.detail) return;
        var wasActive = li.classList.contains('active');
        closePop(container);
        if (wasActive) return;   // 再點一次同一列就關閉
        li.classList.add('active');
        var card = container.querySelector('.sp-rank');
        var pop = el('div', 'sp-pop', detailHtml(p, s, opts));
        card.appendChild(pop);
        var col = li.parentNode.parentNode;
        pop.style.left = col.offsetLeft + 'px';
        pop.style.width = col.offsetWidth + 'px';
        pop.style.top = (li.offsetTop + li.offsetHeight + 4) + 'px';
    }

    // 在指定的容器畫出排行榜卡片（第一次呼叫時建立卡片）；stats 為 null 或 0 件時隱藏
    function renderRanking(container, s, opts) {
        if (!container) return;
        if (opts) container._spOpts = opts;
        injectCss();
        if (!container.querySelector('.sp-rank')) {
            container.innerHTML = '<div class="sp-rank"><h4>危險熱點排行榜 Top 5</h4>' +
                '<p class="c-note">依目前篩選條件下的事故件數排序（同件數時比 A1 件數，再比死傷人數）。' +
                '路口是「A 與 B 口」這類交叉口的事故，路段是不在路口的事故；同一個路口的不同寫法已合併。<b>點一下地點可看詳細資訊。</b></p>' +
                '<div class="sp-rank-cols"><div><h5>🚦 路口</h5><ol class="sp-rank-inter"></ol></div>' +
                '<div><h5>🛣️ 路段</h5><ol class="sp-rank-seg"></ol></div></div></div>';
            container.addEventListener('click', function (e) {
                var btn = e.target.closest('.r-go');
                if (btn) { focusPlace(JSON.parse(btn.getAttribute('data-place'))); return; }
                if (e.target.closest('.pop-close')) { closePop(container); return; }
                if (e.target.closest('.sp-pop')) return;
                var li = e.target.closest('.sp-rank li[data-i]');
                if (li) openPop(container, li);
            });
            container.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') closePop(container);
                if (e.target.closest && e.target.closest('button')) return;
                var li = e.target.closest && e.target.closest('.sp-rank li[data-i]');
                if (li && e.key === 'Enter') openPop(container, li);
            });
            document.addEventListener('click', function (e) {   // 點小框以外的地方就關閉
                if (!container.contains(e.target)) closePop(container);
            });
        }
        closePop(container);
        container._spStats = s;
        var show = !!(s && s.total);
        container.classList.toggle('sp-hidden', !show);
        if (!show) return;
        renderRankList(container.querySelector('.sp-rank-inter'), s.topIntersections);
        renderRankList(container.querySelector('.sp-rank-seg'), s.topSegments);
    }
    // 點「地圖上查看」：發出事件，由熱點地圖頁面負責移動地圖（地圖在 iframe 裡時也通知外層）
    function focusPlace(place) {
        try { global.dispatchEvent(new CustomEvent('accident-focus', { detail: place })); } catch (e) {}
        if (global.parent && global.parent !== global) global.parent.postMessage({ type: 'accident-focus', place: place }, '*');
    }

    // 每張圖要顯示的資料（buckets）、母數與說明文字
    function chartData(id, s) {
        var f = s.filters || {};
        switch (id) {
            case 'trend':
                if (s.byYear.length > 1) return { title: '年度事故趨勢', buckets: s.byYear, total: s.total, type: 'line' };
                return { title: '月份分布', buckets: s.byMonth, total: s.total, type: 'bar',
                         note: '只選了單一年份，改以月份呈現。' };
            // 已經篩選了某個條件時，那個條件的圖只會剩一條，所以不顯示
            case 'vehicle':
                if (isSet(f.vehicle)) return { hide: true };
                return { buckets: s.byVehicle, total: s.total };
            case 'period':
                if (isSet(f.period)) return { hide: true };
                return { buckets: s.byPeriod, total: s.total };
            case 'weather':
                if (isSet(f.weather)) return { hide: true };
                return { buckets: s.byWeather, total: s.total };
            case 'district':
                if (isSet(f.district)) return { hide: true };
                var dist = metric === 'count'
                    ? s.byDistrict.slice().sort(function (a, b) { return b.count - a.count; })
                    : rankBuckets(s.byDistrict, 12);
                return { title: '行政區' + METRICS[metric].label + '排名', buckets: dist, total: s.total, note: rankNote() };
            case 'road':
                return { buckets: rankBuckets(s.allRoadTypes || s.byRoadType, 10), total: s.total,
                         note: metric === 'count' ? '前十種道路型態。' : rankNote() };
            case 'cause':
                // 只選到 2016–2019 年（肇因未公開）時，整張圖不顯示
                if (!s.causeRows) return { hide: true };
                var note = '僅統計有肇因資料的 ' + fmt(s.causeRows) + ' 件（2020 年以後），占比以此為母數；' +
                           '其中 ' + fmt(s.undeterminedCauses) + ' 件未判定肇因，不列入排名。';
                if (s.undisclosedCauses) note += '另有 ' + fmt(s.undisclosedCauses) + ' 件為 2019 年以前資料，未公開肇因。';
                if (metric !== 'count') note = rankNote() + note;
                return { title: metric === 'count' ? '前十大肇因' : METRICS[metric].label + '最高的肇因',
                         buckets: rankBuckets(s.allCauses || s.topCauses, 10), total: s.causeRows, note: note };
        }
        return { buckets: [], total: 0 };
    }

    // showA1：有篩選事故類別時，A1 件數／A1 死亡率一定是全部或 0，不顯示這兩欄
    function renderTable(container, buckets, total, showA1) {
        var rows = buckets.map(function (b) {
            return '<tr><td>' + b.label + '</td><td>' + fmt(b.count) + '</td><td>' + pct(b.count, total, 1) + '</td>' +
                   (showA1 ? '<td>' + fmt(b.a1) + '</td><td>' + pct(b.a1, b.count, 2) + '</td>' : '') +
                   '<td>' + (b.count ? ((b.deaths + b.injuries) / b.count).toFixed(2) : '—') + '</td></tr>';
        }).join('');
        container.innerHTML = '<table><thead><tr><th>項目</th><th>件數</th><th>占比</th>' +
                              (showA1 ? '<th>A1 件數</th><th>A1 死亡率</th>' : '') +
                              '<th>平均每件死傷</th></tr></thead>' +
                              '<tbody>' + rows + '</tbody></table>';
    }

    function renderChart(cfg, s) {
        var card = document.getElementById('sp-card-' + cfg.id);
        var d = chartData(cfg.id, s);
        card.classList.toggle('sp-hidden', !!d.hide);
        if (d.hide) return;

        card.querySelector('h4').textContent = d.title || cfg.title;
        card.querySelector('.c-note').textContent = d.note || '';
        var canvas = card.querySelector('canvas');
        var nodata = card.querySelector('.sp-nodata');
        var hasData = !d.nodata && d.buckets.length > 0;
        canvas.classList.toggle('sp-hidden', !hasData);
        nodata.classList.toggle('sp-hidden', hasData);
        nodata.textContent = d.nodata || (metric === 'count' ? '沒有資料' : '沒有件數達 ' + MIN_N + ' 件的項目，無法比較比例。');
        card.querySelector('details').classList.toggle('sp-hidden', !hasData);
        if (!hasData) return;

        var showA1 = !isSet((s.filters || {}).category);
        renderTable(card.querySelector('.c-table'), d.buckets, d.total, showA1);

        var buckets = d.buckets, total = d.total;
        var type = d.type || cfg.type || 'bar';
        var labels = buckets.map(function (b) { return b.label; });
        var values = buckets.map(metricValue);
        // 比例檢視時，件數太少的項目用淺色表示「比例可能不穩定」
        var colors = buckets.map(function (b) {
            return (metric !== 'count' && b.count < MIN_N) ? COLOR_BAR_WEAK : COLOR_BAR;
        });

        var chart = charts[cfg.id];
        if (chart && chart.config.type !== type) { chart.destroy(); chart = null; }
        if (!chart) {
            var horizontal = !!cfg.horizontal;
            chart = new Chart(canvas, {
                type: type,
                data: { labels: [], datasets: [{
                    label: '事故件數', data: [],
                    backgroundColor: COLOR_BAR, borderColor: COLOR_BAR,
                    borderRadius: 4, borderSkipped: 'start',
                    borderWidth: type === 'line' ? 2 : 0,
                    pointRadius: 4, pointHoverRadius: 6, tension: 0,
                    maxBarThickness: 36
                }] },
                options: {
                    indexAxis: horizontal ? 'y' : 'x',
                    responsive: true, maintainAspectRatio: false,
                    animation: { duration: 300 },
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { display: false },
                        tooltip: { callbacks: {} }
                    },
                    scales: {
                        x: { grid: { color: horizontal ? COLOR_GRID : 'transparent' },
                             ticks: { color: COLOR_TEXT }, beginAtZero: true },
                        y: { grid: { color: horizontal ? 'transparent' : COLOR_GRID },
                             ticks: { color: COLOR_TEXT }, beginAtZero: true }
                    }
                }
            });
            charts[cfg.id] = chart;
        }

        // tooltip、座標軸格式會用到最新的 buckets 與檢視方式，所以每次更新時重新指定
        var catAxis = cfg.horizontal ? 'y' : 'x';
        var valAxis = cfg.horizontal ? 'x' : 'y';
        chart.options.scales[catAxis].ticks.callback = function (v) { return shortLabel(this.getLabelForValue(v), 12); };
        chart.options.scales[valAxis].ticks.callback = function (v) {
            return metric === 'a1rate' ? v + '%' : (metric === 'casualty' ? v : fmt(v));
        };
        chart.options.plugins.tooltip.callbacks = {
            title: function (items) { return buckets[items[0].dataIndex].label; },
            label: function (item) {
                var b = buckets[item.dataIndex];
                if (metric === 'a1rate')
                    return 'A1 死亡率 ' + pct(b.a1, b.count, 2) + '（A1 ' + fmt(b.a1) + ' 件／共 ' + fmt(b.count) + ' 件）';
                if (metric === 'casualty')
                    return '平均每件死傷 ' + metricText(metricValue(b)) + '（死亡 ' + fmt(b.deaths) + '、受傷 ' + fmt(b.injuries) + '，共 ' + fmt(b.count) + ' 件）';
                return '件數 ' + fmt(b.count) + '（占 ' + pct(b.count, total, 1) + '）';
            },
            afterLabel: function (item) {
                var b = buckets[item.dataIndex];
                if (metric !== 'count') return b.count < MIN_N ? '件數少於 ' + MIN_N + ' 件，比例可能不穩定' : '';
                if (!showA1) return '';
                return 'A1 死亡事故 ' + fmt(b.a1) + ' 件（A1 死亡率 ' + pct(b.a1, b.count, 2) + '）';
            }
        };
        chart.data.labels = labels;
        chart.data.datasets[0].data = values;
        chart.data.datasets[0].label = METRICS[metric].label;
        chart.data.datasets[0].backgroundColor = type === 'line' ? COLOR_BAR : colors;
        chart.data.datasets[0].pointBackgroundColor = colors;
        chart.data.datasets[0].pointBorderColor = colors;
        chart.update();
    }

    // 切換按鈕：只看 A1 或只看 A2 時，A1 死亡率一定是 100% 或 0%，所以停用
    function updateToolbar(s) {
        var cat = s && s.filters ? s.filters.category : null;
        var a1Disabled = isSet(cat);
        if (a1Disabled && metric === 'a1rate') metric = 'count';
        var btns = root.querySelectorAll('.sp-metric');
        for (var i = 0; i < btns.length; i++) {
            var m = btns[i].getAttribute('data-metric');
            btns[i].classList.toggle('active', m === metric);
            btns[i].disabled = (m === 'a1rate' && a1Disabled);
            btns[i].title = btns[i].disabled ? '已篩選事故類別，A1 死亡率沒有比較意義' : '';
        }
        var hint = document.getElementById('sp-metric-hint');
        hint.textContent = {
            count:    '顯示各項目的事故件數（絕對數量）。',
            a1rate:   'A1 死亡率＝該項目的 A1 死亡事故件數 ÷ 該項目的事故件數，用來比較哪一類事故一旦發生較容易致死。',
            casualty: '平均每件死傷人數＝（死亡＋受傷人數）÷ 事故件數，用來比較事故的嚴重程度。'
        }[metric] + (metric === 'count' ? '' : '淺色長條表示件數少於 ' + MIN_N + ' 件，比例可能不穩定。');
    }

    function setMetric(m) {
        metric = m;
        if (lastStats && lastStats.total) {
            updateToolbar(lastStats);
            CHARTS.forEach(function (c) { renderChart(c, lastStats); });
        } else {
            updateToolbar(lastStats);
        }
    }

    function render(stats) {
        if (!root) return;
        lastStats = stats;
        var empty = document.getElementById('sp-empty');
        var body = document.getElementById('sp-body');
        if (!stats || !stats.total) {
            body.classList.add('sp-hidden');
            empty.classList.remove('sp-hidden');
            empty.textContent = !stats
                ? '請在熱點地圖選擇條件並點擊「套用篩選」，統計資料會在這裡同步更新。'
                : '沒有符合目前條件的事故，請放寬篩選條件。';
            return;
        }
        empty.classList.add('sp-hidden');
        body.classList.remove('sp-hidden');
        renderKpis(stats);
        updateToolbar(stats);
        CHARTS.forEach(function (c) { renderChart(c, stats); });
    }

    function mount(container) {
        if (typeof Chart === 'undefined') {
            container.innerHTML = '<div class="sp-empty">找不到 Chart.js，請先載入 Chart.js 再載入 stats_panel.js。</div>';
            return;
        }
        root = container;
        injectCss();
        buildSkeleton();

        global.addEventListener('accident-stats', function (e) { render(e.detail); });
        global.addEventListener('message', function (e) {
            if (e.data && e.data.type === 'accident-stats') render(e.data.stats);
        });
        if (global.AccidentStats && global.AccidentStats.latest) render(global.AccidentStats.latest);
    }

    global.StatsPanel = { mount: mount, render: render, renderRanking: renderRanking };
})(window);
