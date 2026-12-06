// =====================================
// EEG Rehabilitation Assessment
// EEG 업로드 연동 (2026-12-06 백엔드 로그인 제거에 맞춰 수정)
// =====================================

const eegFile = document.getElementById("eegFile");
const fileInfo = document.getElementById("fileInfo");
const analyzeButton = document.getElementById("analyzeButton");
const uploadBox = document.getElementById("uploadBox");

const ALLOWED_EXTENSIONS = ["mat", "npz", "npy", "csv"];
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_SAVED_RECORDS = 100;

// 업로드 요청 중복 방지 (저장 POST는 자동 재시도하지 않는다)
let uploadInProgress = false;

// API 클라이언트 로딩 (로그인 없음)
const clientPromise = import("/static/js/firebase-client.mjs")
    .then(({ eegClient }) => eegClient);

clientPromise.catch((error) => {
    console.error("API 클라이언트 불러오기 실패:", error);
});

// 3D 뇌 시각화 보관 모듈 (업로드 응답에만 있는 cortical_3d.html 저장)
const corticalStorePromise = import("/static/js/cortical-store.mjs");

corticalStorePromise.catch((error) => {
    console.error("3D 뇌 보관 모듈 불러오기 실패:", error);
});


// =====================================
// 1. 사용자별 기록 관리
// =====================================

// 기록 목록 저장 키 생성 (로그인이 없어 uid는 "local" 고정)
function getRecordStorageKey(uid) {
    return "eegSavedRecords:" + uid;
}

// 저장된 기록 목록 불러오기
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

// 업로드 성공 기록 추가
function saveRecordToHistory(uid, resultId, fileName) {
    const records = getSavedRecords(uid);

    // 동일 ID 중복 저장 방지
    const filtered = records.filter(
        (record) => record.id !== resultId
    );

    const newRecord = {
        id: resultId,
        fileName: fileName,
        uploadedAt: new Date().toISOString()
    };

    // 최신 기록을 맨 앞에 추가
    filtered.unshift(newRecord);

    // 최대 100개 유지
    const limitedRecords = filtered.slice(0, MAX_SAVED_RECORDS);

    localStorage.setItem(
        getRecordStorageKey(uid),
        JSON.stringify(limitedRecords)
    );

    return newRecord;
}


// =====================================
// 2. 파일 선택 및 검증
// =====================================

function handleFile(file) {
    if (!file) return;

    // 업로드 중에는 파일 변경을 막는다
    if (uploadInProgress) {
        alert("업로드가 진행 중입니다. 완료된 뒤 다른 파일을 선택해 주세요.");
        return;
    }

    const extension = file.name.split(".").pop().toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
        alert("MAT, NPZ, NPY, CSV 파일만 업로드할 수 있습니다.");

        eegFile.value = "";

        if (analyzeButton) {
            analyzeButton.disabled = true;
        }

        if (fileInfo) {
            fileInfo.textContent =
                "지원 형식: .mat, .npz, .npy, .csv";
        }

        return;
    }

    if (file.size > MAX_FILE_SIZE) {
        alert("파일 크기는 8 MiB 이하여야 합니다.");

        eegFile.value = "";

        if (analyzeButton) {
            analyzeButton.disabled = true;
        }

        return;
    }

    if (fileInfo) {
        fileInfo.textContent = "선택한 파일: " + file.name;
    }

    if (analyzeButton) {
        analyzeButton.disabled = false;
    }

    sessionStorage.setItem("eegFileName", file.name);
    sessionStorage.removeItem("eegAssessmentId");
}

if (eegFile) {
    eegFile.addEventListener("change", function () {
        handleFile(this.files[0]);
    });
}


// =====================================
// 3. 드래그 앤 드롭
// =====================================

if (uploadBox) {
    uploadBox.addEventListener("dragover", function (event) {
        event.preventDefault();
        uploadBox.classList.add("dragover");
    });

    uploadBox.addEventListener("dragleave", function () {
        uploadBox.classList.remove("dragover");
    });

    uploadBox.addEventListener("drop", function (event) {
        event.preventDefault();
        uploadBox.classList.remove("dragover");

        const file = event.dataTransfer.files[0];

        if (!file || !eegFile) return;

        // 업로드 중에는 파일 변경을 막는다
        if (uploadInProgress) {
            alert("업로드가 진행 중입니다. 완료된 뒤 다른 파일을 선택해 주세요.");
            return;
        }

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);

        eegFile.files = dataTransfer.files;

        handleFile(file);
    });
}


// =====================================
// 4. EEG 업로드 및 결과 페이지 이동
// =====================================

window.goToResult = async function () {
    // 업로드 중 중복 요청 차단
    if (uploadInProgress) return;

    if (!eegFile || eegFile.files.length === 0) {
        alert("먼저 EEG 파일을 선택해 주세요.");
        return;
    }

    const file = eegFile.files[0];
    const extension = file.name.split(".").pop().toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
        alert("지원하지 않는 파일 형식입니다.");
        return;
    }

    if (file.size > MAX_FILE_SIZE) {
        alert("파일 크기는 8 MiB 이하여야 합니다.");
        return;
    }

    uploadInProgress = true;

    if (analyzeButton) {
        analyzeButton.disabled = true;
        analyzeButton.textContent = "업로드 및 분석 요청 중...";
    }

    if (fileInfo) {
        fileInfo.textContent = "서버 연결 확인 중... 서버가 깨어나는 중이면 1~2분 걸릴 수 있습니다.";
    }

    try {
        const eegClient = await clientPromise;

        // 기록 목록 저장용 사용자 (로그인이 없어 브라우저 단위 고정값)
        const user = await eegClient.ensureAuth();

        if (fileInfo) {
            fileInfo.textContent = "EEG 파일 업로드 중...";
        }

        // 백엔드에 EEG 파일 저장 및 분석 요청 (한 번만 보낸다)
        // 응답: id, results.cnn(예측한 손), results.regression(FMA), visualization.cortical_3d
        const result = await eegClient.save(file);

        if (!result || !result.id) {
            throw new Error(
                "서버 응답에서 결과 ID를 확인할 수 없습니다."
            );
        }

        // 현재 결과 페이지용 정보
        sessionStorage.setItem("eegAssessmentId", result.id);
        sessionStorage.setItem("eegFileName", file.name);

        // 3D 뇌 시각화는 다시 불러오는 응답에 없으므로 지금 브라우저에 보관한다.
        try {
            const { saveCortical } = await corticalStorePromise;
            const cortical = result.visualization?.cortical_3d;

            if (cortical && cortical.status === "completed") {
                await saveCortical(result.id, cortical);
            }
        } catch (corticalError) {
            console.error("3D 뇌 시각화 보관 실패:", corticalError);
        }

        // 기록 목록에 메타데이터 저장
        try {
            saveRecordToHistory(user.uid, result.id, file.name);
            console.log("EEG 기록 목록 저장 완료");
        } catch (storageError) {
            console.error(
                "브라우저 기록 목록 저장 실패:",
                storageError
            );

            alert(
                "EEG 분석은 서버에 저장되었지만 브라우저 기록 목록에는 추가하지 못했습니다."
            );
        }

        if (fileInfo) {
            fileInfo.textContent =
                "업로드 완료. 결과 페이지로 이동합니다.";
        }

        window.location.href = "/result";

    } catch (error) {
        console.error("EEG 업로드 오류:", error);

        let message = error.message ||
            "EEG 업로드에 실패했습니다.";

        if (error.status === 401 || error.status === 403) {
            message =
                "서버가 요청을 거부했습니다(" + error.status + "). 백엔드 담당자에게 오류 시각을 전달해 주세요.";
        } else if (error.status === 413) {
            message = "업로드 용량 제한을 초과했습니다.";
        } else if (error.status === 415) {
            message = "지원하지 않는 파일 형식입니다.";
        } else if (error.status === 422) {
            message =
                "EEG 데이터 형식이나 내부 데이터 구성을 확인해 주세요.";
        } else if (error.status === 429) {
            message =
                "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
        } else if (error.status === 503) {
            message =
                "서버가 바쁘거나 저장 기능을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.";
        } else if (error.status === 502 || error.status === 504) {
            message =
                "분석 서버가 응답하지 않았습니다(" + error.status + "). 무료 서버가 깨어나는 중일 수 있으니 1~2분 뒤 한 번만 다시 시도해 주세요.";
        } else if (error.status >= 500) {
            message =
                "서버 오류가 발생했습니다(" + error.status + "). 오류 시각을 백엔드 담당자에게 전달해 주세요.";
        } else if (error.name === "AbortError") {
            message =
                "응답 시간이 초과되었습니다. 서버에는 저장되었을 수 있으니, 다시 올리기 전에 잠시 기다려 주세요.";
        } else if (!error.status && error.name === "TypeError") {
            message =
                "서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.";
        }

        alert(message);

        if (fileInfo) {
            fileInfo.textContent = "업로드 실패: " + message;
        }

    } finally {
        uploadInProgress = false;

        if (analyzeButton) {
            analyzeButton.disabled =
                !eegFile || !eegFile.files.length;

            analyzeButton.textContent =
                "분석 결과 페이지로 이동";
        }
    }
};


// =====================================
// 5. 결과 페이지 파일명 표시
// =====================================

const selectedFileName =
    document.getElementById("selectedFileName");

if (selectedFileName) {
    const savedFileName =
        sessionStorage.getItem("eegFileName");

    selectedFileName.textContent = savedFileName
        ? savedFileName
        : "선택한 파일이 없습니다.";
}


// =====================================
// 6. 뇌 활성화 영상 출력 기능
// =====================================

window.displayBrainVideo = function (
    videoUrl,
    type = "video"
) {
    const display = document.getElementById("brainDisplay");

    if (!display) return;

    display.innerHTML = "";

    if (type === "gif") {
        const img = document.createElement("img");

        img.src = videoUrl;
        img.alt = "뇌 활성화 시각화";

        display.appendChild(img);

    } else {
        const video = document.createElement("video");

        video.src = videoUrl;
        video.controls = true;
        video.autoplay = true;
        video.loop = true;
        video.muted = true;

        display.appendChild(video);
    }
};