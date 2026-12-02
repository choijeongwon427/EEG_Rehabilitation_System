// =====================================
// 재활 전후 비교 화면 (compare.html 전용)
// 사용자가 고른 두 저장 기록으로 실제 비교 API(POST /api/eeg/comparisons)를 호출한다.
// 변화량은 서버가 계산한 값(후 - 전)을 그대로 사용한다.
// =====================================
 
import { BANDS } from "./sdk/chart-adapters.mjs";
import { eegClient, authReady } from "./firebase-client.mjs";
 
const panel = document.getElementById("comparePanel");
const metaBox = document.getElementById("compareMeta");
const messageBox = document.getElementById("compareMessages");
const cnnTable = document.getElementById("cnnTable");
const bandChart = document.getElementById("bandChart");
const bandNote = document.getElementById("bandNote");
const bandTable = document.getElementById("bandTable");
 
const beforeSelect = document.getElementById("beforeSelect");
const afterSelect = document.getElementById("afterSelect");
const beforeIdInput = document.getElementById("beforeIdInput");
const afterIdInput = document.getElementById("afterIdInput");
const recordNote = document.getElementById("recordNote");
const sameProtocolCheck = document.getElementById("sameProtocolCheck");
const compareButton = document.getElementById("compareButton");
const resultArea = document.getElementById("compareResult");
 
const BAND_LABELS = {
    alpha: "alpha (8~12Hz)",
    mu: "mu (8~13Hz)",
    beta: "beta (13~30Hz)",
    low_gamma: "low gamma (30~40Hz)"
};
 
const COLOR_UP = "#526B50";
const COLOR_DOWN = "#9A6B3F";
const COLOR_ZERO = "#A9BEA4";
 
// 항상 보여 주는 안내 문구
const BASE_NOTICES = [
    "변화량은 후 − 전입니다. 색은 증가(초록)와 감소(갈색)만 뜻하며 개선이나 악화를 판정하지 않습니다.",
    "전·후 순서와 두 기록이 같은 참가자·같은 프로토콜인지는 사용자가 확인해야 하며, 서버가 검증하지 못합니다.",
    "저장 시각은 업로드·저장 시각이며 측정 시각이 아닙니다.",
    "연구용 프로토타입이며 임상 진단이나 재활 판정에 사용할 수 없습니다."
];
 
let authReadyDone = false;
let requestRunning = false;
 
 
// ---------- 공통 ----------
 
function setLines(element, lines) {
    if (!element) return;
 
    element.replaceChildren(
        ...lines.map(function (text) {
            const div = document.createElement("div");
            div.textContent = text;
            return div;
        })
    );
}
 
// 0~1 확률을 % 문자열로
function pct(p) {
    return Number.isFinite(p) ? Math.round(100 * p) + "%" : "-";
}
 
// 숫자를 유효숫자 4자리로 표시
function fmtNum(v) {
    return Number.isFinite(v) ? String(Number(v.toPrecision(4))) : "-";
}
 
// 변화량: 부호 붙이기, -0과 +0은 0으로 정리, 계산 불가는 문구로
function fmtDelta(v, digits, unit) {
    if (!Number.isFinite(v)) return "계산 불가";
 
    let n = Number(v.toFixed(digits));
 
    if (n === 0) n = 0;
 
    return (n > 0 ? "+" : "") + n.toFixed(digits) + unit;
}
 
// 변화 방향 클래스 (증가/감소만 뜻하며 개선/악화 판정이 아님)
function deltaClass(v, digits) {
    if (!Number.isFinite(v)) return "delta-zero";
 
    const n = Number(v.toFixed(digits));
 
    if (n > 0) return "delta-up";
    if (n < 0) return "delta-down";
    return "delta-zero";
}
 
function formatDate(iso) {
    if (!iso) return "알 수 없음";
 
    const d = new Date(iso);
 
    return Number.isNaN(d.getTime()) ? "알 수 없음" : d.toLocaleString("ko-KR");
}
 
// 경고/안내 값을 문자열 목록으로
function toTexts(value) {
    if (!value) return [];
 
    const items = Array.isArray(value) ? value : Object.values(value);
 
    return items
        .map(function (item) {
            if (typeof item === "string") return item;
            if (item && typeof item.message === "string") return item.message;
            return null;
        })
        .filter(Boolean);
}
 
// 표 만들기: rows의 각 칸은 { text, cls }
function buildTable(headers, rows) {
    const table = document.createElement("table");
    table.className = "compare-table";
 
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
 
    headers.forEach(function (h) {
        const th = document.createElement("th");
        th.textContent = h;
        headRow.appendChild(th);
    });
 
    thead.appendChild(headRow);
    table.appendChild(thead);
 
    const tbody = document.createElement("tbody");
 
    rows.forEach(function (row) {
        const tr = document.createElement("tr");
 
        row.forEach(function (cell) {
            const td = document.createElement("td");
            td.textContent = cell.text;
 
            if (cell.cls) td.className = cell.cls;
 
            tr.appendChild(td);
        });
 
        tbody.appendChild(tr);
    });
 
    table.appendChild(tbody);
 
    return table;
}
 
function plotlyReady(noteElement) {
    if (typeof Plotly === "undefined") {
        setLines(noteElement, ["차트 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."]);
        return false;
    }
 
    return true;
}
 
 
// ---------- 기록 목록 (script.js와 같은 저장 키를 읽기만 함) ----------
 
function getRecordStorageKey(uid) {
    return "eegSavedRecords:" + uid;
}
 
function getSavedRecords(uid) {
    try {
        const raw = localStorage.getItem(getRecordStorageKey(uid));
 
        if (!raw) return [];
 
        const records = JSON.parse(raw);
 
        if (!Array.isArray(records)) return [];
 
        return records.filter(function (record) {
            return record &&
                typeof record.id === "string" &&
                typeof record.fileName === "string";
        });
    } catch (error) {
        console.error("기록 목록 읽기 실패:", error);
        return [];
    }
}
 
function recordLabel(record) {
    const uploaded = record.uploadedAt ? formatDate(record.uploadedAt) : "시각 미상";
 
    return record.fileName + " · 업로드 " + uploaded + " · " + record.id.slice(0, 8);
}
 
function fillSelect(select, records) {
    const first = document.createElement("option");
    first.value = "";
    first.textContent = records.length
        ? "목록에서 선택"
        : "이 브라우저에 저장된 기록이 없습니다";
 
    const options = records.map(function (record) {
        const option = document.createElement("option");
        option.value = record.id;
        option.textContent = recordLabel(record);
        return option;
    });
 
    select.replaceChildren(first, ...options);
}
 
// 직접 입력한 ID가 있으면 우선 사용
function chosenId(select, input) {
    const typed = input.value.trim();
 
    return typed || select.value;
}
 
 
// ---------- 화면 ----------
 
function metaCard(title, record) {
    const card = document.createElement("div");
    card.className = "meta-card";
 
    const h = document.createElement("h4");
    h.textContent = title;
    card.appendChild(h);
 
    const trialCount = Number.isFinite(record?.trialCount) ? record.trialCount : "-";
    const label = record?.predictedLabel || "-";
 
    [
        "기록 ID " + (record?.id || "-"),
        "저장 시각 " + formatDate(record?.createdAt),
        "Trial " + trialCount + "개 · 예측 " + label
    ].forEach(function (text) {
        const div = document.createElement("div");
        div.textContent = text;
        card.appendChild(div);
    });
 
    return card;
}
 
function showMeta(data) {
    metaBox.replaceChildren(
        metaCard("전 기록", data.before),
        metaCard("후 기록", data.after)
    );
}
 
function showMessages(data) {
    const lines = ["백엔드 비교 API에서 받은 실제 비교 결과입니다. 이 비교 결과는 서버에 저장되지 않습니다."];
 
    lines.push(...BASE_NOTICES);
 
    toTexts(data.warnings).forEach(function (text) {
        lines.push("경고: " + text);
    });
 
    toTexts(data.notices).forEach(function (text) {
        lines.push(text);
    });
 
    setLines(messageBox, lines);
}
 
function renderCnn(data) {
    const b = data.before || {};
    const a = data.after || {};
    const c = data.comparison?.cnn || {};
 
    const bp = b.probabilities || {};
    const ap = a.probabilities || {};
    const pp = c.probabilityDeltaPercentagePoints || {};
    const share = c.predictedTrialShareDeltaPercentagePoints || {};
    const conf = c.meanTrialConfidenceDeltaPercentagePoints;
 
    const rows = [
        [
            { text: "예측 라벨" },
            { text: b.predictedLabel || "-" },
            { text: a.predictedLabel || "-" },
            { text: "-", cls: "delta-zero" }
        ],
        [
            { text: "Left 확률" },
            { text: pct(bp.Left) },
            { text: pct(ap.Left) },
            { text: fmtDelta(pp.Left, 1, "%p"), cls: deltaClass(pp.Left, 1) }
        ],
        [
            { text: "Right 확률" },
            { text: pct(bp.Right) },
            { text: pct(ap.Right) },
            { text: fmtDelta(pp.Right, 1, "%p"), cls: deltaClass(pp.Right, 1) }
        ],
        [
            { text: "Left 예측 trial 비율" },
            { text: "-" },
            { text: "-" },
            { text: fmtDelta(share.Left, 1, "%p"), cls: deltaClass(share.Left, 1) }
        ],
        [
            { text: "Right 예측 trial 비율" },
            { text: "-" },
            { text: "-" },
            { text: fmtDelta(share.Right, 1, "%p"), cls: deltaClass(share.Right, 1) }
        ],
        [
            { text: "평균 trial 신뢰도" },
            { text: pct(b.meanTrialConfidence) },
            { text: pct(a.meanTrialConfidence) },
            { text: fmtDelta(conf, 1, "%p"), cls: deltaClass(conf, 1) }
        ]
    ];
 
    cnnTable.replaceChildren(
        buildTable(["항목", "전", "후", "변화 (후 − 전)"], rows)
    );
}
 
function renderBands(data) {
    const g = data.comparison?.frequency?.global_band_changes || {};
 
    // 표
    const rows = BANDS.map(function (band) {
        const item = g[band] || {};
 
        return [
            { text: BAND_LABELS[band] || band },
            { text: fmtNum(item.before) },
            { text: fmtNum(item.after) },
            { text: fmtDelta(item.delta, 3, ""), cls: deltaClass(item.delta, 3) },
            { text: fmtDelta(item.percentChange, 1, "%"), cls: deltaClass(item.percentChange, 1) }
        ];
    });
 
    bandTable.replaceChildren(
        buildTable(
            ["대역", "전 (μV²)", "후 (μV²)", "변화량 (μV²)", "변화율"],
            rows
        )
    );
 
    // 막대 그래프 (0 중심, 증가/감소 색 구분)
    if (!plotlyReady(bandNote)) return;
 
    const deltas = BANDS.map(function (band) {
        const v = g[band]?.delta;
        return Number.isFinite(v) ? v : null;
    });
 
    const trace = {
        type: "bar",
        x: BANDS.map(function (band) { return BAND_LABELS[band] || band; }),
        y: deltas,
        marker: {
            color: deltas.map(function (v) {
                if (v === null) return COLOR_ZERO;
                const n = Number(v.toFixed(4));
                return n > 0 ? COLOR_UP : n < 0 ? COLOR_DOWN : COLOR_ZERO;
            })
        },
        hovertemplate: "%{x}<br>변화량 %{y:.3f} μV²<extra></extra>"
    };
 
    const layout = {
        margin: { l: 60, r: 15, t: 10, b: 60 },
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: { family: "Noto Sans KR, sans-serif", size: 11, color: "#34483B" },
        xaxis: { title: { text: "주파수 대역" } },
        yaxis: {
            title: { text: "변화량 (μV², 후 − 전)" },
            gridcolor: "#DCE5D9",
            zeroline: true,
            zerolinecolor: "#34483B"
        }
    };
 
    Plotly.react(bandChart, [trace], layout, {
        responsive: true,
        displaylogo: false
    });
 
    setLines(bandNote, [
        "대역 평균 파워의 전후 변화량입니다. 초록 막대는 증가, 갈색 막대는 감소를 뜻합니다.",
        "Alpha(8~12Hz)와 Mu(8~13Hz)는 범위가 겹치므로 합산하거나 비율로 해석하지 마세요.",
        "분석 범위는 8~40Hz입니다. 변화율이 '계산 불가'인 경우는 기준값이 0이거나 비율을 구할 수 없는 경우입니다."
    ]);
}
 
 
// ---------- 오류 안내 ----------
 
function errorLines(error) {
    const status = error?.status;
    const detail = error?.message ? "서버 메시지: " + error.message : null;
    let main;
 
    if (status === 400) {
        main = "요청 형식이 올바르지 않습니다. 두 기록 ID와 확인 체크를 다시 확인해 주세요.";
    } else if (status === 401) {
        main = "인증이 만료되었습니다. 페이지를 새로고침한 뒤 다시 비교해 주세요.";
    } else if (status === 404) {
        main = "기록을 찾을 수 없습니다. ID가 맞는지, 이 브라우저에서 저장한 기록인지 확인해 주세요.";
    } else if (status === 415) {
        main = "요청 형식(JSON)을 서버가 받지 못했습니다.";
    } else if (status === 422) {
        main = "두 기록을 비교할 수 없습니다. 채널 구성, 모델 버전, 단위 등이 서로 호환되는지 확인해 주세요.";
    } else if (status === 429) {
        main = "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
    } else if (status === 502) {
        main = "서버가 내부 처리 중 오류를 받았습니다(502). 잠시 후 다시 시도하고, 계속되면 백엔드 담당자에게 알려 주세요.";
    } else if (status === 503) {
        main = "서버가 준비 중이거나 다른 요청을 처리하고 있습니다(503). 잠시 후 다시 시도해 주세요.";
    } else if (status >= 500) {
        main = "서버 오류가 발생했습니다(" + status + "). 기록 ID와 오류 시각을 백엔드 담당자에게 전달해 주세요.";
    } else if (error?.name === "AbortError") {
        main = "응답 시간이 초과되었습니다. 서버가 깨어나는 중일 수 있으니 잠시 후 다시 시도해 주세요.";
    } else if (!status) {
        main = error?.message || "네트워크 오류가 발생했습니다. 인터넷 연결을 확인해 주세요.";
        return [main];
    } else {
        main = "비교 요청에 실패했습니다. (HTTP " + status + ")";
    }
 
    return detail ? [main, detail] : [main];
}
 
 
// ---------- 실행 ----------
 
function updateButtonState() {
    const beforeId = chosenId(beforeSelect, beforeIdInput);
    const afterId = chosenId(afterSelect, afterIdInput);
 
    compareButton.disabled =
        !authReadyDone ||
        requestRunning ||
        !beforeId ||
        !afterId ||
        !sameProtocolCheck.checked;
}
 
async function runCompare() {
    if (requestRunning) return;
 
    const beforeId = chosenId(beforeSelect, beforeIdInput);
    const afterId = chosenId(afterSelect, afterIdInput);
 
    if (beforeId.toLowerCase() === afterId.toLowerCase()) {
        setLines(messageBox, ["전 기록과 후 기록이 같습니다. 서로 다른 두 기록을 선택해 주세요."]);
        return;
    }
 
    requestRunning = true;
    updateButtonState();
    resultArea.hidden = true;
    setLines(messageBox, ["비교 결과를 불러오는 중입니다. 서버가 깨어나는 중이면 1분 이상 걸릴 수 있습니다."]);
 
    try {
        const data = await eegClient.compare(beforeId, afterId, sameProtocolCheck.checked);
 
        resultArea.hidden = false;
 
        showMeta(data);
        showMessages(data);
        renderCnn(data);
        renderBands(data);
    } catch (error) {
        console.error("비교 요청 실패:", error);
        resultArea.hidden = true;
        setLines(messageBox, errorLines(error));
    } finally {
        requestRunning = false;
        updateButtonState();
    }
}
 
async function init() {
    if (!panel) return;
 
    [beforeSelect, afterSelect, beforeIdInput, afterIdInput, sameProtocolCheck].forEach(function (el) {
        el.addEventListener("input", updateButtonState);
        el.addEventListener("change", updateButtonState);
    });
 
    compareButton.addEventListener("click", runCompare);
 
    setLines(recordNote, [
        "목록은 이 브라우저에서 업로드한 기록만 보여 줍니다. 서버의 전체 기록 목록이 아닙니다.",
        "다른 브라우저나 기기에서 저장한 기록은 목록에 나오지 않으며, 익명 계정이 다르면 ID를 입력해도 조회되지 않습니다.",
        "전·후 순서는 직접 지정해 주세요. 업로드 순서로 자동 판단하지 않습니다."
    ]);
 
    try {
        const user = await authReady;
        const records = getSavedRecords(user.uid);
 
        fillSelect(beforeSelect, records);
        fillSelect(afterSelect, records);
 
        authReadyDone = true;
 
        setLines(messageBox, [
            "전 기록과 후 기록을 고르고, 같은 참가자·같은 프로토콜인지 확인한 뒤 비교하기를 눌러 주세요.",
            ...BASE_NOTICES
        ]);
    } catch (error) {
        console.error("Firebase 인증 실패:", error);
        setLines(messageBox, ["인증에 실패했습니다. 페이지를 새로고침해 주세요."]);
    }
 
    updateButtonState();
}
 
init();
 