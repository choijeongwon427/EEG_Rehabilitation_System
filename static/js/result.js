import { eegClient, authReady } from "./firebase-client.mjs";
import {
    waveform,
    bandHeatmap,
    spectrogram,
    BANDS
} from "./sdk/chart-adapters.mjs";
import { loadCortical } from "./cortical-store.mjs";

// =====================================
// DOM 요소
// =====================================

const panel = document.getElementById("assessmentPanel");

const cnnLabel = document.getElementById("cnnLabel");
const sessionSummary = document.getElementById("sessionSummary");
const dataSourceNote = document.getElementById("dataSourceNote");
const noticeText = document.getElementById("noticeText");
const fmaScore = document.getElementById("fmaScore");
const fmaSummary = document.getElementById("fmaSummary");
const fmaDetail = document.getElementById("fmaDetail");

const waveChannel = document.getElementById("waveChannel");
const waveMode = document.getElementById("waveMode");
const waveChart = document.getElementById("waveChart");
const waveNote = document.getElementById("waveNote");

const heatScale = document.getElementById("heatScale");
const heatChart = document.getElementById("heatChart");
const heatNote = document.getElementById("heatNote");

const specChannel = document.getElementById("specChannel");
const specChart = document.getElementById("specChart");
const specNote = document.getElementById("specNote");

const elecView = document.getElementById("elecView");
const elecPlay = document.getElementById("elecPlay");
const elecCanvas = document.getElementById("elecCanvas");
const elecWindow = document.getElementById("elecWindow");
const elecTime = document.getElementById("elecTime");
const elecRange = document.getElementById("elecRange");
const elecNote = document.getElementById("elecNote");

// PSD 곡선 요소 (HTML을 바꾸지 않고 히트맵 탭 아래에 만든다)
let psdChannel = null;
let psdChart = null;
let psdNote = null;

const BAND_LABELS = [
    "alpha (8~12Hz)",
    "mu (8~13Hz)",
    "beta (13~30Hz)",
    "low gamma (30~40Hz)"
];

let resultData = null;
let electrodeView = null;
let electrodeLoading = false;
let playTimer = null;

// 결과 ID가 없을 때 표시하는 오류 코드
const NO_ID_CODE = "NO_ASSESSMENT_ID";

// 3D 뇌 시각화 탭 요소 (HTML을 바꾸지 않고 탭과 화면을 만든다)
let corticalFrame = null;
let corticalNote = null;
let corticalState = "idle";

// CNN 예측 라벨을 한국어 손 이름으로 표시
const HAND_LABELS = {
    Left: "왼손",
    Right: "오른손"
};

function handName(label) {
    return HAND_LABELS[label] || label || "--";
}


// =====================================
// 공통 함수
// =====================================

function pct(value) {
    if (!Number.isFinite(Number(value))) return "--";
    return Math.round(Number(value) * 100) + "%";
}

function setLines(element, lines) {
    if (!element) return;

    element.replaceChildren(
        ...lines.map((value) => {
            const div = document.createElement("div");
            div.textContent = value;
            return div;
        })
    );
}

function plotlyReady(noteElement) {
    if (typeof Plotly === "undefined") {
        setLines(noteElement, [
            "차트 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."
        ]);
        return false;
    }

    return true;
}

function fillSelect(select, values, defaultValue) {
    if (!select) return;

    select.replaceChildren(
        ...values.map((item) => {
            const option = document.createElement("option");
            option.value = item.value;
            option.textContent = item.label;
            return option;
        })
    );

    if (defaultValue !== undefined) {
        select.value = defaultValue;
    }
}

// API 응답의 data 래퍼 처리
function unwrapResponse(response) {
    if (
        response &&
        response.data &&
        typeof response.data === "object"
    ) {
        return response.data;
    }

    return response;
}

// 메타데이터와 시각화 응답 결합
function combineResponses(metadataResponse, visualizationResponse) {
    const metadata = unwrapResponse(metadataResponse);
    const visualizationPayload = unwrapResponse(visualizationResponse);

    const visualization =
        visualizationPayload.visualization ||
        visualizationPayload;

    return {
        ...metadata,
        inputSummary:
            metadata.inputSummary ||
            visualizationPayload.inputSummary ||
            {},

        // 기본 정보에는 cnn만, 시각화 응답에는 cnn과 regression이 올 수 있어 합친다.
        results: {
            ...(visualizationPayload.results || {}),
            ...(metadata.results || {})
        },

        notices:
            metadata.notices ||
            visualizationPayload.notices ||
            [],

        visualization
    };
}

function getChannels() {
    if (!resultData) return [];

    const summaryChannels = resultData.inputSummary?.channels;
    const waveformChannels =
        resultData.visualization?.preprocessed_eeg?.channel_names;

    return summaryChannels || waveformChannels || [];
}


// =====================================
// CNN 결과 표시
// =====================================

function showCnn(cnn) {
    if (!cnnLabel || !sessionSummary) return;

    // 제목을 '예측한 손'으로 바꾼다 (HTML은 그대로 둔다)
    const cnnTitle = cnnLabel.closest(".score-item")?.querySelector("h4");

    if (cnnTitle) {
        cnnTitle.textContent = "예측한 손 (운동 상상)";
    }

    if (!cnn || cnn.status !== "completed") {
        cnnLabel.textContent = "--";

        setLines(sessionSummary, [
            "CNN 분석 결과를 확인할 수 없습니다.",
            "분석 상태 또는 백엔드 응답을 확인해 주세요."
        ]);

        return;
    }

    const label = cnn.predictedLabel || "--";
    const probabilities = cnn.probabilities || {};

    cnnLabel.replaceChildren();

    cnnLabel.appendChild(
        document.createTextNode(handName(label) + " ")
    );

    const small = document.createElement("small");
    small.textContent = pct(probabilities[label]);

    cnnLabel.appendChild(small);

    const lines = [];
    const summary = cnn.sessionSummary;

    if (summary) {
        const counts = summary.predictedCounts || {};

        lines.push(
            "Trial " + (summary.trialCount ?? "--") +
            "개 (왼손 " + (counts.Left ?? 0) +
            " / 오른손 " + (counts.Right ?? 0) + ")"
        );

        if (Number.isFinite(summary.meanTrialConfidence)) {
            lines.push(
                "평균 Trial 신뢰도 " +
                pct(summary.meanTrialConfidence)
            );
        }
    }

    lines.push(
        "확률 왼손 " + pct(probabilities.Left) +
        " / 오른손 " + pct(probabilities.Right)
    );

    setLines(sessionSummary, lines);
}


// =====================================
// FMA 연구용 추정치 표시
// 서버가 준 값만 표시하며, 값이 없으면 점수를 만들지 않는다.
// =====================================

function showFma(regression) {
    if (!fmaScore || !fmaSummary) return;

    if (fmaDetail) setLines(fmaDetail, []);

    fmaScore.replaceChildren(document.createTextNode("-- "));

    if (!regression) {
        setLines(fmaSummary, [
            "이 기록에는 FMA 추정 결과가 없습니다.",
            "FMA 자동 연동 이전에 저장된 기록일 수 있습니다."
        ]);
        return;
    }

    if (
        regression.status !== "experimental" ||
        regression.inferenceStatus !== "completed" ||
        !Number.isFinite(regression.estimatedScore)
    ) {
        const lines = ["FMA 점수 산출 불가"];

        if (regression.code) {
            lines.push("사유 코드: " + regression.code);
        }

        setLines(fmaSummary, lines);
        return;
    }

    const score = regression.estimatedScore;
    const scaleMax = Number.isFinite(regression.scaleMax)
        ? regression.scaleMax
        : 66;

    fmaScore.replaceChildren(
        document.createTextNode(score.toFixed(1) + " ")
    );

    const small = document.createElement("small");
    small.textContent = "/ " + scaleMax;
    fmaScore.appendChild(small);

    // FMA 칸: 짧은 요약
    const lines = ["연구용 추정치 (검증 전)"];

    // 아래 안내 상자: 자세한 수치와 서버 안내
    const details = [];

    const range = regression.validRange;

    if (Array.isArray(range) && range.length === 2) {
        lines.push("학습 관측 범위 " + range[0] + "~" + range[1] + "점");

        if (score < range[0] || score > range[1]) {
            lines.push("관측 범위 밖의 추정치");
        }
    }

    if (regression.beatsMedianBaseline === false) {
        lines.push("기준선보다 오차가 큰 모델");
    }

    if (Number.isFinite(regression.losoMae)) {
        let maeLine = "FMA 모델 평균 절대 오차(LOSO MAE) " + regression.losoMae + "점";

        if (Number.isFinite(regression.medianBaselineMae)) {
            maeLine += ", 중앙값 기준선 " + regression.medianBaselineMae + "점";
        }

        details.push(maeLine);
    }

    if (regression.modelVersion) {
        details.push("FMA 모델 " + regression.modelVersion);
    }

    if (typeof regression.notice === "string") {
        details.push(regression.notice);
    }

    setLines(fmaSummary, lines);

    if (fmaDetail) setLines(fmaDetail, details);
}


// =====================================
// 안내 문구
// =====================================

function showNotices(notices) {
    if (!noticeText) return;

    if (!notices) {
        setLines(noticeText, []);
        return;
    }

    const values = Array.isArray(notices)
        ? notices
        : Object.values(notices);

    const lines = values
        .filter((value) => typeof value === "string");

    setLines(noticeText, lines);
}


// =====================================
// 탭 전환
// =====================================

const renderers = {
    waveform: renderWaveform,
    electrodes: renderElectrodes,
    heatmap: renderHeatmap,
    spectrogram: renderSpectrogram,
    cortical: renderCortical
};

function setupTabs() {
    const tabs = document.querySelectorAll(".viz-tab");
    const panes = document.querySelectorAll(".viz-pane");

    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            if (tab.disabled) return;

            tabs.forEach((item) => {
                item.classList.toggle("active", item === tab);
            });

            panes.forEach((pane) => {
                pane.hidden =
                    pane.id !== "pane-" + tab.dataset.tab;
            });

            if (tab.dataset.tab !== "electrodes") {
                stopPlayback();
            }

            const render = renderers[tab.dataset.tab];

            if (render) render();

            window.dispatchEvent(new Event("resize"));
        });
    });
}


// =====================================
// EEG 파형
// =====================================

function setupWaveform() {
    if (!waveChannel || !waveMode) return;

    const w = resultData.visualization.preprocessed_eeg;
    const channels = getChannels();

    if (!w || !channels.length) {
        setLines(waveNote, [
            "EEG 파형 데이터 또는 채널 정보가 없습니다."
        ]);
        return;
    }

    fillSelect(
        waveChannel,
        channels.map((channel) => ({
            value: channel,
            label: channel
        })),
        channels.includes("C3") ? "C3" : undefined
    );

    waveChannel.addEventListener("change", renderWaveform);
    waveMode.addEventListener("change", renderWaveform);

    renderWaveform();
}

function renderWaveform() {
    if (!resultData || !waveChart) return;
    if (!plotlyReady(waveNote)) return;

    const w = resultData.visualization.preprocessed_eeg;

    if (!w || !waveChannel.value) return;

    const channel = waveChannel.value;

    const mode =
        waveMode.value === "trial" ? "trial" : "mean";

    try {
        const points = waveform(w, channel, mode);

        const trace = {
            x: points.map((point) => point[0]),
            y: points.map((point) => point[1]),
            type: "scatter",
            mode: "lines",
            line: {
                color: "#748E72",
                width: 1.6
            },
            hovertemplate:
                "%{x:.3f}초<br>%{y:.2f} µV<extra></extra>"
        };

        const duration =
            Number(w.duration_sec) ||
            Number(w.time_sec?.[w.time_sec.length - 1]) ||
            3;

        const layout = {
            margin: { l: 55, r: 15, t: 10, b: 45 },
            paper_bgcolor: "rgba(0,0,0,0)",
            plot_bgcolor: "rgba(0,0,0,0)",
            font: {
                family: "Noto Sans KR, sans-serif",
                size: 11,
                color: "#34483B"
            },
            xaxis: {
                title: { text: "시간 (초)" },
                range: [0, duration],
                gridcolor: "#DCE5D9"
            },
            yaxis: {
                title: { text: "진폭 (µV)" },
                gridcolor: "#DCE5D9",
                zerolinecolor: "#A9BEA4"
            }
        };

        Plotly.react(waveChart, [trace], layout, {
            responsive: true,
            displaylogo: false
        });

        setLines(waveNote, [
            mode === "mean"
                ? "전체 Trial의 평균 파형입니다."
                : "대표 Trial 파형입니다. Trial 번호: " +
                  (w.representative_trial_index ?? "--"),

            "전처리된 EEG 신호이며 단위는 µV입니다."
        ]);
    } catch (error) {
        console.error("EEG waveform error:", error);
        setLines(waveNote, [
            "EEG 파형을 표시하지 못했습니다: " + error.message
        ]);
    }
}


// =====================================
// 3D 전극 시각화
// =====================================

function electrodeWindows() {
    return resultData?.visualization?.visualization_3d
        ?.time_window_intensity;
}

function updateElectrodeTime(index) {
    const timeData = electrodeWindows();

    if (!timeData || !elecTime || !elecRange) return;

    const centers = timeData.window_centers_sec || [];
    const matrix = timeData.matrix_rms_uv || [];

    if (!centers.length || !centers[index]) return;

    const windowSec = timeData.window_duration_sec ?? 0.25;

    elecTime.textContent =
        "구간 " + (index + 1) + " / " + centers.length +
        " · 중심 " + centers[index].toFixed(3) +
        "초 (창 " + windowSec + "초)";

    const column = matrix
        .map((row) => row[index])
        .filter(Number.isFinite);

    if (column.length) {
        elecRange.textContent =
            "구간 RMS " +
            Math.min(...column).toFixed(3) +
            " ~ " +
            Math.max(...column).toFixed(3) +
            " µV";
    }
}

function applyElectrodeWindow(index) {
    updateElectrodeTime(index);

    if (electrodeView) {
        electrodeView.setWindow(index);
    }
}

function stopPlayback() {
    if (playTimer !== null) {
        clearInterval(playTimer);
        playTimer = null;
    }

    if (elecPlay) {
        elecPlay.textContent = "재생";
    }
}

function startPlayback() {
    const timeData = electrodeWindows();

    if (!timeData || !timeData.window_centers_sec?.length) {
        return;
    }

    const count = timeData.window_centers_sec.length;

    if (count <= 1) return;

    elecPlay.textContent = "정지";

    playTimer = setInterval(() => {
        const next =
            (Number(elecWindow.value) + 1) % count;

        elecWindow.value = String(next);

        applyElectrodeWindow(next);
    }, 700);
}

function setupElectrodes() {
    if (!elecWindow) return;

    const visualization3d =
        resultData.visualization.visualization_3d;

    const timeData =
        visualization3d?.time_window_intensity;

    if (!visualization3d || !timeData) {
        setLines(elecNote, [
            "3D 전극 시각화 데이터가 제공되지 않았습니다."
        ]);
        return;
    }

    const count = timeData.window_centers_sec?.length || 0;

    if (!count) {
        setLines(elecNote, [
            "시간 구간 데이터가 없습니다."
        ]);
        return;
    }

    elecWindow.max = String(count - 1);
    elecWindow.value = "0";

    updateElectrodeTime(0);

    elecWindow.addEventListener("input", () => {
        stopPlayback();
        applyElectrodeWindow(Number(elecWindow.value));
    });

    elecView?.addEventListener("change", () => {
        electrodeView?.setView(elecView.value);
    });

    elecPlay?.addEventListener("click", () => {
        if (playTimer !== null) {
            stopPlayback();
        } else {
            startPlayback();
        }
    });

    setLines(elecNote, [
        "전극의 위치에 표시되는 값은 신호 강도(RMS)입니다. 실제 뇌 활성화나 병변 위치를 의미하지 않습니다.",
        "색상은 세션 내 상대적인 강도(0~1)를 나타내며, 전극에 마우스를 올리면 해당 RMS(µV)를 확인할 수 있습니다.",
        "시간 구간 값은 세션 집계 데이터이며 EEG 파형과 동일한 단일 Trial의 동기화 신호가 아닙니다.",
        "마우스로 드래그하여 회전하고 휠로 확대·축소할 수 있습니다."
    ]);
}

async function renderElectrodes() {
    if (!resultData || !elecCanvas) return;

    if (electrodeView) {
        electrodeView.resize();
        return;
    }

    if (electrodeLoading) return;

    electrodeLoading = true;

    try {
        const module = await import("./electrodes3d.js");

        electrodeView = module.createElectrodeView(
            elecCanvas,
            resultData.visualization.visualization_3d
        );

        electrodeView.setView(elecView?.value || "top");

        electrodeView.setWindow(
            Number(elecWindow?.value || 0)
        );

        electrodeView.resize();
    } catch (error) {
        console.error("3D electrode error:", error);

        setLines(elecNote, [
            "3D 화면을 표시하지 못했습니다. WebGL 지원 및 브라우저 연결 상태를 확인해 주세요."
        ]);
    } finally {
        electrodeLoading = false;
    }
}


// =====================================
// 주파수 히트맵
// =====================================

function setupHeatmap() {
    heatScale?.addEventListener("change", renderHeatmap);
}

function renderHeatmap() {
    if (!resultData || !heatChart) return;
    if (!plotlyReady(heatNote)) return;

    const frequency =
        resultData.visualization.frequency_analysis;

    const channels = getChannels();

    if (!frequency?.channel_band_analysis || !channels.length) {
        setLines(heatNote, [
            "주파수 분석 데이터가 없습니다."
        ]);
        return;
    }

    const isLog = heatScale?.value === "log";

    let z;

    try {
        if (isLog) {
            z = channels.map((channel) => {
                return BANDS.map((band) => {
                    return frequency.channel_band_analysis
                        [channel].bands[band].log10_power_uv2;
                });
            });
        } else {
            z = bandHeatmap(frequency, channels).z;
        }
    } catch (error) {
        console.error("Heatmap error:", error);
        setLines(heatNote, [
            "주파수 히트맵을 구성하지 못했습니다."
        ]);
        return;
    }

    const unit = isLog
        ? "log10 (µV²)"
        : "µV²";

    const trace = {
        type: "heatmap",
        x: BAND_LABELS,
        y: channels,
        z,
        colorscale: [
            [0, "#F1F5EF"],
            [1, "#526B50"]
        ],
        colorbar: {
            title: { text: unit },
            thickness: 14
        },
        hovertemplate:
            "%{y} · %{x}<br>%{z:.4g} " +
            unit + "<extra></extra>"
    };

    const layout = {
        margin: { l: 50, r: 10, t: 10, b: 60 },
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: {
            family: "Noto Sans KR, sans-serif",
            size: 11,
            color: "#34483B"
        },
        xaxis: {
            title: { text: "주파수 대역" }
        },
        yaxis: {
            title: { text: "채널" },
            autorange: "reversed"
        }
    };

    Plotly.react(heatChart, [trace], layout, {
        responsive: true,
        displaylogo: false
    });

    setLines(heatNote, [
        "채널별 평균 대역 파워입니다. 단위는 " + unit + "입니다.",
        "Alpha(8~12Hz)와 Mu(8~13Hz)는 범위가 겹치므로 독립적인 대역으로 단순 비교하지 마세요.",
        "분석 범위는 8~40Hz이며 delta, theta, high gamma는 포함되지 않습니다."
    ]);

    // 같은 탭 아래의 PSD 곡선도 함께 그린다
    renderPsd();
}


// =====================================
// PSD 곡선 (8~40Hz, 서버 psd_spectrum_8_40hz 그대로 사용)
// =====================================

function setupPsd() {
    const heatPane = document.getElementById("pane-heatmap");

    if (!heatPane || psdChart) return;

    const section = document.createElement("div");
    section.style.marginTop = "22px";

    const controls = document.createElement("div");
    controls.className = "viz-controls";

    const label = document.createElement("label");
    label.htmlFor = "psdChannel";
    label.textContent = "PSD 채널";

    psdChannel = document.createElement("select");
    psdChannel.id = "psdChannel";

    controls.append(label, psdChannel);

    const body = document.createElement("div");
    body.className = "viz-body";

    psdChart = document.createElement("div");
    psdChart.className = "viz-chart";
    psdChart.id = "psdChart";

    body.appendChild(psdChart);

    psdNote = document.createElement("div");
    psdNote.className = "viz-note";
    psdNote.id = "psdNote";

    section.append(controls, body, psdNote);
    heatPane.appendChild(section);

    const channels = getChannels();

    fillSelect(
        psdChannel,
        channels.map((channel) => ({
            value: channel,
            label: channel
        })),
        channels.includes("C3") ? "C3" : undefined
    );

    psdChannel.addEventListener("change", renderPsd);
}

function renderPsd() {
    if (!resultData || !psdChart || !psdChannel) return;
    if (!plotlyReady(psdNote)) return;

    const spectrum =
        resultData.visualization.frequency_analysis
            ?.psd_spectrum_8_40hz;

    const channel = psdChannel.value;
    const freqs = spectrum?.freqs_hz;
    const values = spectrum?.psd_by_channel_uv2_per_hz?.[channel];

    if (
        !Array.isArray(freqs) ||
        !Array.isArray(values) ||
        freqs.length !== values.length
    ) {
        setLines(psdNote, [
            "이 기록에는 PSD 데이터가 없거나 형식이 맞지 않습니다."
        ]);
        return;
    }

    const unit = "µV²/Hz";

    const trace = {
        x: freqs,
        y: values,
        type: "scatter",
        mode: "lines+markers",
        line: {
            color: "#748E72",
            width: 1.8
        },
        marker: {
            color: "#526B50",
            size: 4
        },
        hovertemplate:
            "%{x} Hz<br>%{y:.4g} " + unit + "<extra></extra>"
    };

    const layout = {
        margin: { l: 60, r: 15, t: 10, b: 45 },
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: {
            family: "Noto Sans KR, sans-serif",
            size: 11,
            color: "#34483B"
        },
        xaxis: {
            title: { text: "주파수 (Hz)" },
            range: [8, 40],
            gridcolor: "#DCE5D9"
        },
        yaxis: {
            title: { text: "PSD (" + unit + ")" },
            gridcolor: "#DCE5D9",
            rangemode: "tozero"
        }
    };

    Plotly.react(psdChart, [trace], layout, {
        responsive: true,
        displaylogo: false
    });

    setLines(psdNote, [
        channel + " 채널의 파워 스펙트럼 밀도(PSD)입니다. 단위는 " + unit + "이며 " + freqs.length + "개 주파수 점을 그대로 연결했습니다.",
        "분석 범위는 8~40Hz입니다. 범위 밖 주파수는 분석하지 않았습니다."
    ]);
}


// =====================================
// 스펙트로그램
// =====================================

function setupSpectrogram() {
    if (!specChannel) return;

    const channels = getChannels();

    fillSelect(
        specChannel,
        [
            { value: "__global__", label: "전체 평균" },
            ...channels.map((channel) => ({
                value: channel,
                label: channel
            }))
        ],
        "__global__"
    );

    specChannel.addEventListener("change", renderSpectrogram);
}

function renderSpectrogram() {
    if (!resultData || !specChart) return;
    if (!plotlyReady(specNote)) return;

    const frequency =
        resultData.visualization.frequency_analysis;

    const tf = frequency?.time_frequency_energy;

    if (!tf) {
        setLines(specNote, [
            "기록에 스펙트로그램 데이터가 없습니다."
        ]);
        return;
    }

    const channel =
        specChannel.value === "__global__"
            ? null
            : specChannel.value;

    try {
        const sp = spectrogram(tf, channel);
        const unit = "µV²/Hz";

        const trace = {
            type: "heatmap",
            x: sp.x,
            y: sp.y,
            z: sp.z,
            colorscale: [
                [0, "#F1F5EF"],
                [1, "#526B50"]
            ],
            colorbar: {
                title: { text: unit },
                thickness: 14
            },
            hovertemplate:
                "%{x:.2f}초 · %{y} Hz<br>%{z:.4g} " +
                unit + "<extra></extra>"
        };

        const layout = {
            margin: { l: 55, r: 10, t: 10, b: 45 },
            paper_bgcolor: "rgba(0,0,0,0)",
            plot_bgcolor: "rgba(0,0,0,0)",
            font: {
                family: "Noto Sans KR, sans-serif",
                size: 11,
                color: "#34483B"
            },
            xaxis: {
                title: { text: "시간 (초)" }
            },
            yaxis: {
                title: { text: "주파수 (Hz)" }
            }
        };

        Plotly.react(specChart, [trace], layout, {
            responsive: true,
            displaylogo: false
        });

        const windowSec = tf.window_duration_sec ?? 0.5;
        const stepSec = tf.step_duration_sec ?? 0.1;
        const resolutionHz = tf.freq_resolution_hz ?? 2;

        setLines(specNote, [
            "STFT 기반 시간-주파수 에너지 분포입니다. 단위는 " + unit + "입니다.",
            "창 길이 " + windowSec +
            "초, 이동 간격 " + stepSec +
            "초, 주파수 해상도 " + resolutionHz + "Hz입니다.",
            "세션 집계 데이터이며 EEG 파형과 동일한 단일 Trial의 동기화 신호가 아닙니다."
        ]);
    } catch (error) {
        console.error("Spectrogram error:", error);

        setLines(specNote, [
            "스펙트로그램을 표시하지 못했습니다: " + error.message
        ]);
    }
}


// =====================================
// 3D 뇌 시각화 (서버 cortical_3d.html을 iframe srcdoc으로 표시)
// 업로드 직후 이 브라우저에 보관한 것만 표시할 수 있다.
// =====================================

function setupCorticalTab() {
    const tabs = document.querySelector(".viz-tabs");
    const panes = document.querySelectorAll(".viz-pane");

    if (!tabs || !panes.length || document.getElementById("pane-cortical")) {
        return;
    }

    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "viz-tab";
    tab.dataset.tab = "cortical";
    tab.textContent = "3D 뇌";
    tabs.appendChild(tab);

    const pane = document.createElement("div");
    pane.className = "viz-pane";
    pane.id = "pane-cortical";
    pane.hidden = true;

    // 전체 화면 버튼 (3D 뇌 화면을 크게 보기)
    const controls = document.createElement("div");
    controls.className = "viz-controls";

    const fullButton = document.createElement("button");
    fullButton.type = "button";
    fullButton.textContent = "전체 화면으로 보기";
    fullButton.style.padding = "7px 14px";
    fullButton.style.border = "1px solid #748E72";
    fullButton.style.borderRadius = "8px";
    fullButton.style.background = "#FFFFFF";
    fullButton.style.color = "#526B50";
    fullButton.style.fontFamily = "inherit";
    fullButton.style.fontWeight = "700";
    fullButton.style.cursor = "pointer";

    controls.appendChild(fullButton);

    const body = document.createElement("div");
    body.className = "viz-body";
    // 뇌 화면과 조절 메뉴가 한 번에 보이도록 높이를 넉넉하게 잡는다
    body.style.height = "min(880px, 85vh)";
    body.style.padding = "0";
    body.style.overflow = "hidden";
    body.style.background = "#111111";

    fullButton.addEventListener("click", () => {
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else if (body.requestFullscreen) {
            body.requestFullscreen().catch((error) => {
                console.error("전체 화면 전환 실패:", error);
            });
        }
    });

    document.addEventListener("fullscreenchange", () => {
        const isFull = document.fullscreenElement === body;

        fullButton.textContent = isFull
            ? "전체 화면 닫기"
            : "전체 화면으로 보기";

        // 전체 화면에서는 화면 전체를 채운다
        body.style.height = isFull ? "100vh" : "min(880px, 85vh)";
        body.style.borderRadius = isFull ? "0" : "";
    });

    corticalFrame = document.createElement("iframe");
    corticalFrame.id = "corticalFrame";
    corticalFrame.title = "3D 뇌 시각화";
    corticalFrame.setAttribute("sandbox", "allow-scripts");
    corticalFrame.style.width = "100%";
    corticalFrame.style.height = "100%";
    corticalFrame.style.border = "none";
    corticalFrame.style.display = "block";

    body.appendChild(corticalFrame);

    corticalNote = document.createElement("div");
    corticalNote.className = "viz-note";
    corticalNote.id = "corticalNote";

    setLines(corticalNote, [
        "탭을 누르면 3D 뇌 시각화를 불러옵니다."
    ]);

    pane.append(controls, body, corticalNote);
    panes[panes.length - 1].after(pane);
}

async function renderCortical() {
    if (!resultData || !corticalFrame) return;
    if (corticalState === "loading" || corticalState === "done") return;

    corticalState = "loading";

    setLines(corticalNote, [
        "3D 뇌 시각화를 불러오는 중입니다. 파일이 커서 몇 초 걸릴 수 있습니다."
    ]);

    try {
        const assessmentId = sessionStorage.getItem("eegAssessmentId");
        const saved = await loadCortical(assessmentId);

        if (!saved || !saved.html) {
            corticalState = "missing";

            setLines(corticalNote, [
                "이 기록의 3D 뇌 시각화가 이 브라우저에 없습니다.",
                "3D 뇌 시각화는 업로드 직후 응답에만 포함되어, 업로드한 브라우저에 최근 10개까지만 보관됩니다.",
                "다른 브라우저에서 올렸거나 이전 버전에서 올린 기록이면 다시 업로드해야 볼 수 있습니다."
            ]);
            return;
        }

        corticalFrame.srcdoc = saved.html;
        corticalState = "done";

        const meta = saved.meta || {};
        const lines = [
            "서버가 계산한 피질 소스 추정 결과를 그대로 표시합니다."
        ];

        if (meta.isPatientSpecific === false) {
            lines.push(
                "표준 뇌 모형" +
                (meta.geometry ? "(" + meta.geometry + ")" : "") +
                " 위의 추정치이며 환자 개인의 뇌 구조가 아닙니다."
            );
        }

        if (Number.isFinite(meta.sourceCount)) {
            lines.push("소스 지점 " + meta.sourceCount.toLocaleString("ko-KR") + "개");
        }

        lines.push(
            "연구용 실험 결과이며 실제 병변 위치나 임상 판단에 사용할 수 없습니다.",
            "마우스로 드래그하여 회전하고 휠로 확대·축소할 수 있습니다.",
            "'전체 화면으로 보기'를 누르면 크게 볼 수 있고, Esc 키로 돌아옵니다."
        );

        setLines(corticalNote, lines);
    } catch (error) {
        console.error("3D brain view error:", error);
        corticalState = "idle";

        setLines(corticalNote, [
            "3D 뇌 시각화를 불러오지 못했습니다: " + error.message
        ]);
    }
}


// =====================================
// 저장된 기록 선택 (새 탭 등 결과 ID가 없을 때)
// 이 브라우저에 저장된 업로드 기록만 보여 준다.
// =====================================

function getRecordStorageKey(uid) {
    return "eegSavedRecords:" + uid;
}

function getSavedRecords(uid) {
    try {
        const raw = localStorage.getItem(getRecordStorageKey(uid));

        if (!raw) return [];

        const records = JSON.parse(raw);

        if (!Array.isArray(records)) return [];

        return records.filter((record) =>
            record &&
            typeof record.id === "string" &&
            typeof record.fileName === "string"
        );
    } catch (error) {
        console.error("기록 목록 읽기 실패:", error);
        return [];
    }
}

function formatUploadedAt(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleString("ko-KR", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}

async function showRecordPicker() {
    if (!panel || document.getElementById("recordPicker")) return;

    const box = document.createElement("div");
    box.id = "recordPicker";
    box.style.background = "#F1F5EF";
    box.style.border = "1px solid #DCE5D9";
    box.style.borderRadius = "12px";
    box.style.padding = "18px 20px";
    box.style.marginBottom = "24px";
    box.style.color = "#34483B";

    const title = document.createElement("div");
    title.textContent = "저장된 기록 선택";
    title.style.fontWeight = "700";
    title.style.marginBottom = "6px";

    const guide = document.createElement("div");
    guide.style.fontSize = "13px";
    guide.style.marginBottom = "12px";

    box.append(title, guide);
    panel.prepend(box);

    let records = [];

    try {
        const user = await authReady;
        records = user && user.uid ? getSavedRecords(user.uid) : [];
    } catch (error) {
        console.error("인증 확인 실패:", error);
        guide.textContent =
            "로그인 상태를 확인하지 못했습니다. 페이지를 새로고침해 주세요.";
        return;
    }

    if (!records.length) {
        guide.textContent =
            "이 브라우저에 저장된 업로드 기록이 없습니다. 업로드 페이지에서 EEG 파일을 먼저 올려 주세요.";

        const link = document.createElement("a");
        link.href = "/";
        link.textContent = "업로드 페이지로 이동";
        link.style.color = "#526B50";
        link.style.fontWeight = "700";

        box.appendChild(link);
        return;
    }

    guide.textContent =
        "이 브라우저에서 업로드한 기록 " + records.length +
        "개가 있습니다. 확인할 기록을 고른 뒤 열기를 눌러 주세요.";

    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.flexWrap = "wrap";
    row.style.gap = "10px";
    row.style.alignItems = "center";

    const select = document.createElement("select");
    select.id = "recordSelect";
    select.style.flex = "1 1 260px";
    select.style.minWidth = "0";
    select.style.padding = "8px 10px";
    select.style.border = "1px solid #A9BEA4";
    select.style.borderRadius = "8px";
    select.style.background = "#FFFFFF";
    select.style.fontFamily = "inherit";

    fillSelect(
        select,
        records.map((record) => ({
            value: record.id,
            label:
                record.fileName +
                (formatUploadedAt(record.uploadedAt)
                    ? " (" + formatUploadedAt(record.uploadedAt) + ")"
                    : "")
        })),
        records[0].id
    );

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "이 기록 열기";
    button.style.padding = "8px 18px";
    button.style.border = "none";
    button.style.borderRadius = "8px";
    button.style.background = "#748E72";
    button.style.color = "#FFFFFF";
    button.style.fontFamily = "inherit";
    button.style.fontWeight = "700";
    button.style.cursor = "pointer";

    button.addEventListener("click", () => {
        const record = records.find((item) => item.id === select.value);

        if (!record) return;

        sessionStorage.setItem("eegAssessmentId", record.id);
        sessionStorage.setItem("eegFileName", record.fileName);

        window.location.reload();
    });

    row.append(select, button);
    box.appendChild(row);
}


// =====================================
// 실제 백엔드 결과 불러오기
// =====================================

async function loadResultData() {
    const assessmentId =
        sessionStorage.getItem("eegAssessmentId");

    if (!assessmentId) {
        const error = new Error(
            "열려 있는 분석 기록이 없습니다. 위에서 저장된 기록을 선택해 주세요."
        );
        error.code = NO_ID_CODE;
        throw error;
    }

    // 로그인 없음 (기존 코드 호환용, 바로 끝난다)
    await authReady;

    // 저장된 기록의 기본 정보와 시각화 데이터 조회
    const [metadataResponse, visualizationResponse] =
        await Promise.all([
            eegClient.metadata(assessmentId),
            eegClient.visualization(assessmentId)
        ]);

    const combined = combineResponses(
        metadataResponse,
        visualizationResponse
    );

    if (!combined.visualization?.preprocessed_eeg) {
        throw new Error(
            "백엔드 응답에 EEG 파형 데이터가 없습니다."
        );
    }

    return combined;
}


// =====================================
// 결과 불러오기 오류 안내
// 조회(GET)는 저장을 다시 하지 않으므로 새로고침해도 안전하다.
// =====================================

// 기록 선택 상자를 함께 보여 줄 오류 상태
const PICKER_STATUSES = [400, 403, 404];

function resultErrorMessage(error) {
    if (error.code === NO_ID_CODE) {
        return error.message;
    }

    const status = error.status;

    if (status === 400 || status === 404) {
        return "이 분석 기록을 찾을 수 없습니다(" + status + "). 위에서 저장된 기록을 다시 선택해 주세요.";
    }

    if (status === 401) {
        return "서버가 요청을 거부했습니다(401). 오류 시각을 백엔드 담당자에게 전달해 주세요.";
    }

    if (status === 403) {
        return "이 기록을 볼 권한이 없습니다(403). 다른 브라우저에서 올린 기록일 수 있으니 위에서 이 브라우저의 기록을 선택해 주세요.";
    }

    if (status === 429) {
        return "요청이 너무 많습니다(429). 잠시 후 새로고침해 주세요.";
    }

    if (status === 503) {
        return "서버가 바쁘거나 일시적으로 사용할 수 없습니다(503). 잠시 후 새로고침해 주세요.";
    }

    if (status === 502 || status === 504) {
        return "분석 서버가 응답하지 않았습니다(" + status + "). 무료 서버가 깨어나는 중일 수 있으니 1~2분 뒤 새로고침해 주세요.";
    }

    if (status >= 500) {
        return "서버 오류가 발생했습니다(" + status + "). 오류 시각을 백엔드 담당자에게 전달해 주세요.";
    }

    if (error.name === "AbortError") {
        return "서버 응답 시간이 초과되었습니다. 잠시 후 새로고침해 주세요.";
    }

    if (!status && error.name === "TypeError") {
        return "서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.";
    }

    return error.message || "분석 결과를 불러오지 못했습니다.";
}


// =====================================
// 초기 실행
// =====================================

async function init() {
    setupCorticalTab();
    setupTabs();
    setupHeatmap();

    if (!panel) return;

    setLines(sessionSummary, [
        "실제 분석 결과를 불러오는 중입니다."
    ]);

    try {
        resultData = await loadResultData();

        if (dataSourceNote) {
            dataSourceNote.textContent =
                "백엔드에서 저장된 EEG 분석 결과를 불러왔습니다.";
        }

        showCnn(resultData.results?.cnn);
        showFma(resultData.results?.regression);
        showNotices(resultData.notices);

        setupWaveform();
        setupSpectrogram();
        setupElectrodes();
        setupPsd();

        renderHeatmap();

    } catch (error) {
        console.error("Result loading error:", error);

        const message = resultErrorMessage(error);

        const needPicker =
            error.code === NO_ID_CODE ||
            PICKER_STATUSES.includes(error.status);

        setLines(sessionSummary, [message]);
        setLines(fmaSummary, [message]);
        setLines(waveNote, [message]);
        setLines(heatNote, [message]);
        setLines(specNote, [message]);
        setLines(elecNote, [message]);

        if (dataSourceNote) {
            dataSourceNote.textContent =
                error.code === NO_ID_CODE
                    ? "선택된 분석 기록이 없습니다."
                    : "실제 백엔드 결과를 불러오지 못했습니다.";
        }

        if (needPicker) {
            showRecordPicker();
        }
    }
}

init();