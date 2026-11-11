
// =====================================
// EEG Rehabilitation Assessment
// =====================================

// HTML 요소 가져오기
const eegFile = document.getElementById("eegFile");
const fileInfo = document.getElementById("fileInfo");
const analyzeButton = document.getElementById("analyzeButton");
const uploadBox = document.getElementById("uploadBox");


// =====================================
// 1. 파일 선택 기능
// =====================================

if (eegFile) {

    eegFile.addEventListener("change", function () {

        handleFile(this.files[0]);

    });

}


// 파일 검사
function handleFile(file) {

    if (!file) return;

    const allowedExtensions = ["edf", "bdf", "txt"];

    const extension = file.name
        .split(".")
        .pop()
        .toLowerCase();

    if (!allowedExtensions.includes(extension)) {

        alert("지원하지 않는 파일 형식입니다.");

        eegFile.value = "";

        if (analyzeButton) {
            analyzeButton.disabled = true;
        }

        if (fileInfo) {
            fileInfo.textContent =
                "지원 형식: .edf, .bdf, .txt";
        }

        return;
    }

    // 파일 이름 표시
    if (fileInfo) {
        fileInfo.textContent =
            "선택된 파일: " + file.name;
    }

    // 분석 버튼 활성화
    if (analyzeButton) {
        analyzeButton.disabled = false;
    }

    // 선택한 파일 이름 저장
    sessionStorage.setItem(
        "eegFileName",
        file.name
    );

}


// =====================================
// 2. 드래그 앤 드롭
// =====================================

if (uploadBox) {

    uploadBox.addEventListener("dragover", function(e) {

        e.preventDefault();

        uploadBox.classList.add("dragover");

    });


    uploadBox.addEventListener("dragleave", function() {

        uploadBox.classList.remove("dragover");

    });


    uploadBox.addEventListener("drop", function(e) {

        e.preventDefault();

        uploadBox.classList.remove("dragover");

        const file = e.dataTransfer.files[0];

        if (!file) return;

        const dataTransfer = new DataTransfer();

        dataTransfer.items.add(file);

        eegFile.files = dataTransfer.files;

        handleFile(file);

    });

}


// =====================================
// 3. 결과 페이지로 이동
// =====================================

function goToResult() {
    const eegFile = document.getElementById("eegFile");

    if (!eegFile || eegFile.files.length === 0) {
        alert("EEG 파일을 먼저 선택해주세요.");
        return;
    }

    sessionStorage.setItem(
        "eegFileName",
        eegFile.files[0].name
    );

    window.location.href = "/result";
}


// =====================================
// 4. 결과 페이지 파일 이름 표시
// =====================================

const selectedFileName =
    document.getElementById("selectedFileName");

if (selectedFileName) {

    const savedFileName =
        sessionStorage.getItem("eegFileName");

    if (savedFileName) {

        selectedFileName.textContent = savedFileName;

    } else {

        selectedFileName.textContent =
            "선택된 파일이 없습니다.";

    }

}


// =====================================
// 5. 뇌 활성화 영상 출력 기능
// =====================================

function displayBrainVideo(videoUrl, type = "video") {

    const display =
        document.getElementById("brainDisplay");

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

}


// =====================================
// 6. 재활 평가 점수 출력 기능
// =====================================

function displayAssessmentResult(score, status) {

    const fmScore =
        document.getElementById("fmScore");

    const resultStatus =
        document.getElementById("resultStatus");

    if (fmScore) {

        fmScore.innerHTML =
            `${score} <small>/ 100</small>`;

    }

    if (resultStatus) {

        resultStatus.textContent = status;

    }

}
