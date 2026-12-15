/*
 * accident_stats.js
 * 常見事故統計分析：計算模組（只負責「算」，不負責「畫」）
 *
 * 熱點地圖 (index.html) 每次套用篩選後呼叫：
 *     AccidentStats.publish(filtered, dataset, filters)
 *   - filtered：符合篩選條件的事故陣列（與熱點地圖顯示的是同一份）
 *   - dataset ：所選年份的全市事故陣列（用來算「占全市比例」）
 *   - filters ：目前的篩選值 { year, district, vehicle, period, weather, category }
 *
 * 統計結果（小型物件）會用兩種方式送出，前端頁面任選一種接收即可：
 *   1. 同一頁面：window.addEventListener('accident-stats', e => e.detail)
 *   2. 地圖放在 iframe 裡：父頁面 window.addEventListener('message', ...)，
 *      e.data = { type: 'accident-stats', stats: {...} }
 *   清除重設時送出的 stats 為 null。
 *
 * 每筆事故資料欄位（由 notebook 產生的 data_20xx.js）：
 *   [0]緯度 [1]經度 [2]年份 [3]行政區索引 [4]車種大類索引 [5]時段索引
 *   [6]天候大類索引 [7]是否A1(1/0) [8]"0死 1傷" [9]"2024年06月06日 21點40分"
 *   [10]地點 [11]第一當事人車種 [12]"天候 / 路型" [13]主要肇因
 */
(function (global) {
    'use strict';

    var LABELS = {
        district: ['中山區', '中正區', '信義區', '內湖區', '北投區', '南港區',
                   '士林區', '大同區', '大安區', '文山區', '松山區', '萬華區'],
        vehicle:  ['機車', '小客車', '大客／貨車', '慢車／自行車', '行人', '其他／未知'],
        period:   ['清晨 (04-06時)', '上午通勤 (07-11時)', '下午 (12-16時)',
                   '傍晚尖峰 (17-19時)', '夜間深夜 (20-03時)'],
        weather:  ['晴', '陰', '雨', '其他／未知']
    };

    // 肇因欄位：2016–2019 年資料為「2019年前未公開」（沒有肇因資料，不納入肇因統計）
    var UNDISCLOSED_CAUSE = /未公開/;
    // 有資料但「沒有判定出原因」的值，不列入前十大肇因排名，另外計數
    var UNDETERMINED_CAUSE = /^(不明原因肇事|尚未發現肇事因素|原因待查)$|無法釐清|無法查明/;

    // 肇因名稱標準化：舊名稱換成新名稱（對照表在 cause_mapping.js，沒載入時就不換）
    function normalizeCause(cause) {
        var map = global.CAUSE_NAME_MAP || {};
        return map[cause] || cause;
    }

    // 每個分組記錄：件數、A1 件數、死亡人數、受傷人數
    function newBucket(label) { return { label: label, count: 0, a1: 0, deaths: 0, injuries: 0 }; }

    function fixedBuckets(labels) {
        return labels.map(function (l) { return newBucket(l); });
    }

    function addTo(bucket, isA1, deaths, injuries) {
        bucket.count += 1;
        if (isA1) bucket.a1 += 1;
        bucket.deaths += deaths || 0;
        bucket.injuries += injuries || 0;
    }

    function addToMap(map, key, isA1, deaths, injuries) {
        if (!map[key]) map[key] = newBucket(key);
        addTo(map[key], isA1, deaths, injuries);
    }

    function topN(map, n) {
        return Object.keys(map)
            .map(function (k) { return map[k]; })
            .sort(function (a, b) { return b.count - a.count; })
            .slice(0, n);
    }

    // 年份文字：支援年份範圍（yearFrom～yearTo），也相容舊的單一年份 year
    function yearLabel(f) {
        var from = f.yearFrom, to = f.yearTo;
        if (!from && !to) {
            if (!f.year || f.year === 'ALL') return '2016–2025 全部年份';
            return f.year + ' 年';
        }
        if (from === to) return from + ' 年';
        if (String(from) === '2016' && String(to) === '2025') return '2016–2025 全部年份';
        return from + '–' + to + ' 年';
    }

    function filterLabels(f) {
        f = f || {};
        function pick(key, val, allText) {
            if (val === undefined || val === null || val === 'ALL') return allText;
            return LABELS[key] ? (LABELS[key][parseInt(val, 10)] || val) : val;
        }
        var labels = {
            year:     yearLabel(f),
            district: pick('district', f.district, '全台北市'),
            vehicle:  pick('vehicle', f.vehicle, '全部交通工具'),
            period:   pick('period', f.period, '全時段'),
            weather:  pick('weather', f.weather, '全部天候'),
            category: (!f.category || f.category === 'ALL') ? 'A1 + A2'
                      : (f.category === 'A1' ? '僅 A1（死亡）' : '僅 A2（受傷）')
        };
        if (f.road) labels.road = '路名含「' + String(f.road).trim() + '」';   // 有搜尋路名時才加
        return labels;
    }

    function compute(rows, baseRows, filters) {
        rows = rows || [];
        var s = {
            filters: filters || {},
            filterLabels: filterLabels(filters),
            total: rows.length,
            base: baseRows ? baseRows.length : null,   // 所選年份全市事故件數
            a1: 0, a2: 0,
            deaths: 0, injuries: 0,
            byVehicle:  fixedBuckets(LABELS.vehicle),
            byPeriod:   fixedBuckets(LABELS.period),
            byWeather:  fixedBuckets(LABELS.weather),
            byDistrict: fixedBuckets(LABELS.district),
            byMonth:    fixedBuckets(Array.apply(null, Array(12)).map(function (_, m) { return (m + 1) + '月'; })),
            byYear:     [],
            byRoadType: [],
            topCauses:  [],
            causeRows: 0,           // 有肇因資料的件數（2020 年以後）
            undisclosedCauses: 0,   // 肇因未公開的件數（2019 年以前）
            undeterminedCauses: 0   // 有資料但未判定肇因的件數
        };

        var yearMap = {}, roadMap = {}, causeMap = {};
        var interMap = {}, segMap = {};   // 危險熱點排行榜：路口、路段

        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var isA1 = r[7] === 1;
            if (isA1) s.a1 += 1; else s.a2 += 1;

            var dm = /(\d+)\s*死\s*(\d+)\s*傷/.exec(r[8] || '');
            var d = dm ? parseInt(dm[1], 10) : 0, inj = dm ? parseInt(dm[2], 10) : 0;
            s.deaths += d; s.injuries += inj;

            if (s.byVehicle[r[4]])  addTo(s.byVehicle[r[4]], isA1, d, inj);
            if (s.byPeriod[r[5]])   addTo(s.byPeriod[r[5]], isA1, d, inj);
            if (s.byWeather[r[6]])  addTo(s.byWeather[r[6]], isA1, d, inj);
            if (s.byDistrict[r[3]]) addTo(s.byDistrict[r[3]], isA1, d, inj);
            addToMap(yearMap, String(r[2]), isA1, d, inj);

            // 時間字串固定格式 "YYYY年MM月DD日 HH點MM分"
            var mo = parseInt(String(r[9] || '').substr(5, 2), 10);
            if (!isNaN(mo) && s.byMonth[mo - 1]) addTo(s.byMonth[mo - 1], isA1, d, inj);

            var parts = String(r[12] || '').split(' / ');
            addToMap(roadMap, parts.length > 1 ? parts[1] : '未知', isA1, d, inj);

            var pk = placeKey(r[10]);
            var pmap = pk.type === 'intersection' ? interMap : segMap;
            if (!pmap[pk.key]) {
                pmap[pk.key] = newBucket(pk.key);
                pmap[pk.key].lats = []; pmap[pk.key].lngs = []; pmap[pk.key].dist = {}; pmap[pk.key].names = {};
            }
            var pb = pmap[pk.key];
            var nm = pk.label || pk.key;
            pb.names[nm] = (pb.names[nm] || 0) + 1;
            addTo(pb, isA1, d, inj);
            pb.lats.push(r[0]); pb.lngs.push(r[1]);
            pb.dist[r[3]] = (pb.dist[r[3]] || 0) + 1;

            var cause = r[13] || '';
            if (!cause || UNDISCLOSED_CAUSE.test(cause)) {
                s.undisclosedCauses += 1;
            } else {
                s.causeRows += 1;
                cause = normalizeCause(cause);
                if (UNDETERMINED_CAUSE.test(cause)) s.undeterminedCauses += 1;
                else addToMap(causeMap, cause, isA1, d, inj);
            }
        }

        s.a1Rate = s.total ? s.a1 / s.total : 0;
        s.share = s.base ? s.total / s.base : null;
        s.byYear = Object.keys(yearMap).sort().map(function (k) { return yearMap[k]; });
        s.byRoadType = topN(roadMap, 15);
        s.topCauses = topN(causeMap, 10);
        // 全部道路型態與肇因（依件數排序），切換成「A1 死亡率」等比例檢視時，從這裡重新排名
        s.allRoadTypes = topN(roadMap, Infinity);
        s.allCauses = topN(causeMap, Infinity);
        s.topIntersections = topPlaces(interMap, 5);
        s.topSegments = topPlaces(segMap, 5);
        // 路口事故、路段事故各自的總件數（市政分析用來算前五名的集中程度）
        s.intersectionRows = Object.keys(interMap).reduce(function (n, k) { return n + interMap[k].count; }, 0);
        s.segmentRows = s.total - s.intersectionRows;
        addPlaceDetails(rows, s.topIntersections.concat(s.topSegments));
        return s;
    }

    function emit(stats) {
        AccidentStats.latest = stats;
        try {
            global.dispatchEvent(new CustomEvent('accident-stats', { detail: stats }));
        } catch (e) { /* 舊瀏覽器不支援 CustomEvent 時略過 */ }
        if (global.parent && global.parent !== global) {
            global.parent.postMessage({ type: 'accident-stats', stats: stats }, '*');
        }
    }

    // 篩選規則與熱點地圖 (index.html) 的 runFilter 相同，供獨立的統計頁面使用
    // ===== 路名搜尋 =====
    // 資料裡的地點寫法不一致（「指南路1段」「重慶北路一段」、臺／台、全形數字、空白），
    // 搜尋時把關鍵字和地點都換成同一種寫法再比對。
    var CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
    function normalizePlace(text) {
        return String(text || '')
            .replace(/\s+/g, '')
            .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
            .replace(/臺/g, '台')
            .replace(/([一二三四五六七八九十])段/g, function (m, c) { return CN_NUM[c] + '段'; });
    }

    // ===== 危險熱點排行榜：把地點歸類成「路口」或「路段」 =====
    // 例：「文山區木新路2段與指南路1段口」和「文山區指南路1段與木新路2段口口」都歸成同一個路口；
    //     「北投區承德路7段14號燈桿前」歸成路段「承德路7段」。
    var DISTRICT_PREFIX = /^(台北市)?(中山|中正|信義|內湖|北投|南港|士林|大同|大安|文山|松山|萬華)區/;
    var ROAD_RE = /[\u4e00-\u9fff]+?(?:大道|路|街)(?:\d+段)?(?:\d+巷)?(?:\d+弄)?/;
    var FACILITY_RE = /[\u4e00-\u9fff]+?(?:大橋|橋|隧道|高架道路|高架|快速道路|地下道|涵洞|圓環)/;
    function placeToken(part) {
        var m = ROAD_RE.exec(part) || FACILITY_RE.exec(part);
        return m ? m[0] : null;
    }
    var placeCache = {};
    function placeKey(addr) {
        if (placeCache[addr]) return placeCache[addr];
        var t = normalizePlace(addr).replace(DISTRICT_PREFIX, '').replace(/^[(（]/, '');
        var result;
        if (t.indexOf('與') !== -1) {
            var names = [];
            t.split('與').forEach(function (p) {
                var n = placeToken(p);
                if (n && names.indexOf(n) === -1) names.push(n);
            });
            if (names.length >= 2) {
                var pair = names.slice(0, 2).sort();
                // 同一個路口常因為道路剛好在這裡換段而有不同寫法（例如辛亥路6段／7段），
                // 歸類時不看「段」；有巷弄的不拿掉，因為不同段的同號巷子是不同地方。
                var base = names.slice(0, 2).map(function (n) {
                    return /巷|弄/.test(n) ? n : n.replace(/\d+段$/, '');
                }).sort();
                result = { type: 'intersection', key: base[0] + '與' + base[1],
                           label: pair[0] + ' 與 ' + pair[1] + ' 路口' };
            } else if (names.length === 1) {
                result = { type: 'segment', key: names[0].replace(/\d+弄$/, '') };   // 例：文昌路62號與文昌路口
            }
        }
        if (!result) {
            var n = placeToken(t);
            result = { type: 'segment', key: n ? n.replace(/\d+弄$/, '') : (t.split(/[\d號前旁往(（]/)[0] || '未知地點') };
        }
        placeCache[addr] = result;
        return result;
    }

    function median(arr) {
        var a = arr.slice().sort(function (x, y) { return x - y; });
        return a[Math.floor(a.length / 2)];
    }
    // 依件數排序（同件數時比 A1，再比死傷人數），取前 n 名；座標用中位數，避免少數標錯的點拉偏
    function topPlaces(map, n) {
        return Object.keys(map).map(function (k) { return map[k]; })
            .sort(function (a, b) {
                return (b.count - a.count) || (b.a1 - a.a1) ||
                       ((b.deaths + b.injuries) - (a.deaths + a.injuries));
            })
            .slice(0, n)
            .map(function (b) {
                var dist = Object.keys(b.dist).sort(function (x, y) { return b.dist[y] - b.dist[x]; })[0];
                var label = Object.keys(b.names).sort(function (x, y) { return b.names[y] - b.names[x]; })[0];
                return { key: b.label, label: label, count: b.count, a1: b.a1, deaths: b.deaths, injuries: b.injuries,
                         district: LABELS.district[dist] || '', lat: median(b.lats), lng: median(b.lngs) };
            });
    }

    // 排行榜每個熱點的細節（點開小框時顯示）：車種、時段、天候、道路型態、主要肇因、年份
    function addPlaceDetails(rows, places) {
        var byKey = {};
        places.forEach(function (p) {
            p.detail = {
                vehicle: LABELS.vehicle.map(function () { return 0; }),
                period:  LABELS.period.map(function () { return 0; }),
                weather: LABELS.weather.map(function () { return 0; }),
                road: {}, causes: {}, years: {},
                causeRows: 0, undetermined: 0
            };
            byKey[p.key] = p.detail;
        });
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var d = byKey[placeKey(r[10]).key];
            if (!d) continue;
            if (d.vehicle[r[4]] !== undefined) d.vehicle[r[4]] += 1;
            if (d.period[r[5]] !== undefined) d.period[r[5]] += 1;
            if (d.weather[r[6]] !== undefined) d.weather[r[6]] += 1;
            var parts = String(r[12] || '').split(' / ');
            var rt = parts.length > 1 ? parts[1] : '未知';
            d.road[rt] = (d.road[rt] || 0) + 1;
            d.years[r[2]] = (d.years[r[2]] || 0) + 1;
            var cause = r[13] || '';
            if (cause && !UNDISCLOSED_CAUSE.test(cause)) {
                d.causeRows += 1;
                cause = normalizeCause(cause);
                if (UNDETERMINED_CAUSE.test(cause)) d.undetermined += 1;
                else d.causes[cause] = (d.causes[cause] || 0) + 1;
            }
        }
        // 肇因只留前三名，道路型態只留最多的一種，減少傳送的資料量
        places.forEach(function (p) {
            var d = p.detail;
            d.causes = Object.keys(d.causes).sort(function (a, b) { return d.causes[b] - d.causes[a]; })
                .slice(0, 3).map(function (k) { return { label: k, count: d.causes[k] }; });
            var rk = Object.keys(d.road).sort(function (a, b) { return d.road[b] - d.road[a]; })[0];
            d.road = rk ? { label: rk, count: d.road[rk] } : null;
        });
    }

    // ===== 座標可疑檢查 =====
    // 原始資料有少數事故的座標定位錯誤（地點文字正確、座標落在別處）。
    // 同一個路口或巷弄的事故座標應該集中在一起，所以把每一筆和同組其他事故的座標中位數比較，
    // 離太遠的標為「座標可能有誤」。只檢查路口和巷弄；很長的道路本來就分散，不檢查。
    var SUSPECT_DIST = { intersection: 300, lane: 800 };   // 公尺
    function locationChecker(rows) {
        var groups = {};
        for (var i = 0; i < rows.length; i++) {
            var pk = placeKey(rows[i][10]);
            var kind = pk.type === 'intersection' ? 'intersection' : (/巷$/.test(pk.key) ? 'lane' : null);
            if (!kind) continue;
            var g = groups[kind + '|' + pk.key] || (groups[kind + '|' + pk.key] = { kind: kind, lats: [], lngs: [] });
            g.lats.push(rows[i][0]); g.lngs.push(rows[i][1]);
        }
        Object.keys(groups).forEach(function (k) {
            var g = groups[k];
            g.n = g.lats.length;
            if (g.n >= 3) { g.lat = median(g.lats); g.lng = median(g.lngs); }
            g.lats = g.lngs = null;
        });
        // 回傳檢查函式：可疑時回傳 { distance: 公尺, others: 同組其他筆數 }，否則回傳 null
        return function (r) {
            var pk = placeKey(r[10]);
            var kind = pk.type === 'intersection' ? 'intersection' : (/巷$/.test(pk.key) ? 'lane' : null);
            var g = kind && groups[kind + '|' + pk.key];
            if (!g || g.n < 3) return null;
            var dist = Math.sqrt(Math.pow((r[0] - g.lat) * 111000, 2) + Math.pow((r[1] - g.lng) * 101000, 2));
            return dist > SUSPECT_DIST[kind] ? { distance: Math.round(dist), others: g.n - 1 } : null;
        };
    }

    function filterRows(rows, f) {
        f = f || {};
        var road = f.road ? normalizePlace(f.road) : '';
        function on(v) { return v !== undefined && v !== null && v !== 'ALL'; }
        var dist = on(f.district) ? parseInt(f.district, 10) : null,
            veh  = on(f.vehicle)  ? parseInt(f.vehicle, 10)  : null,
            per  = on(f.period)   ? parseInt(f.period, 10)   : null,
            wea  = on(f.weather)  ? parseInt(f.weather, 10)  : null,
            cat  = on(f.category) ? f.category : null;
        return (rows || []).filter(function (r) {
            if (dist !== null && r[3] !== dist) return false;
            if (veh  !== null && r[4] !== veh)  return false;
            if (per  !== null && r[5] !== per)  return false;
            if (wea  !== null && r[6] !== wea)  return false;
            if (cat === 'A1' && r[7] !== 1) return false;
            if (cat === 'A2' && r[7] !== 0) return false;
            if (road && normalizePlace(r[10]).indexOf(road) === -1) return false;
            return true;
        });
    }

    var AccidentStats = {
        LABELS: LABELS,
        latest: null,
        compute: compute,
        filterRows: filterRows,
        normalizeCause: normalizeCause,
        normalizePlace: normalizePlace,
        placeKey: placeKey,
        locationChecker: locationChecker,
        publish: function (filtered, dataset, filters) {
            var stats = compute(filtered, dataset, filters);
            emit(stats);
            return stats;
        },
        reset: function () { emit(null); }
    };

    global.AccidentStats = AccidentStats;
    if (typeof module !== 'undefined' && module.exports) module.exports = AccidentStats;
})(typeof window !== 'undefined' ? window : globalThis);
