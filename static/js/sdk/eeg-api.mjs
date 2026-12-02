
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
    getAuth,
    signInAnonymously,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

export const BASE = "https://eeg-backend-71p2.onrender.com";

const EEG = "/api/eeg";

export function makeClient(firebaseConfig) {
    // Firebase 앱 중복 초기화 방지
    const app = getApps().length
        ? getApp()
        : initializeApp(firebaseConfig);

    const auth = getAuth(app);

    // 최초 인증 상태 확인 후 익명 로그인
    const authReady = new Promise((resolve, reject) => {
        let unsubscribe = () => {};

        unsubscribe = onAuthStateChanged(
            auth,
            async (user) => {
                unsubscribe();

                try {
                    if (user) {
                        resolve(user);
                    } else {
                        const credential = await signInAnonymously(auth);
                        resolve(credential.user);
                    }
                } catch (error) {
                    reject(error);
                }
            },
            (error) => {
                unsubscribe();
                reject(error);
            }
        );
    });

    // 인증 완료 보장
    async function ensureAuth() {
        let user = await authReady;

        if (!user) {
            const credential = await signInAnonymously(auth);
            user = credential.user;
        }

        return user;
    }

    // 공통 API 요청
    async function call(
        path,
        {
            method = "GET",
            body,
            publicRoute = false,
            timeoutMs = 180000,
            signal
        } = {}
    ) {
        const headers = new Headers({
            Accept: "application/json"
        });

        if (!publicRoute) {
            const user = await ensureAuth();

            headers.set(
                "Authorization",
                `Bearer ${await user.getIdToken()}`
            );
        }

        if (body !== undefined && !(body instanceof FormData)) {
            headers.set("Content-Type", "application/json");
            body = JSON.stringify(body);
        }

        const controller = new AbortController();

        const abort = () => controller.abort();

        if (signal?.aborted) {
            abort();
        } else {
            signal?.addEventListener("abort", abort, { once: true });
        }

        const timer = setTimeout(abort, timeoutMs);

        try {
            const response = await fetch(BASE + path, {
                method,
                headers,
                body,
                signal: controller.signal,
                cache: "no-store"
            });

            let data;

            try {
                data = await response.json();
            } catch {
                data = null;
            }

            if (!response.ok || !data || data.success !== true) {
                const error = new Error(
                    data?.message || `HTTP ${response.status}: 요청 실패`
                );

                error.status = response.status;
                error.code = data?.code;

                throw error;
            }

            return data;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
        }
    }

    // EEG 파일 업로드 형식 검사
    function multipart(file, analysis) {
        if (!file || !file.size) {
            throw new Error("업로드할 EEG 파일을 선택해 주세요.");
        }

        const limit = analysis === undefined ? 8 : 30;

        if (file.size > limit * 1024 * 1024) {
            throw new Error(`${limit} MiB 이하의 파일만 업로드할 수 있습니다.`);
        }

        if (!/\.(mat|npz|npy|csv)$/i.test(file.name)) {
            throw new Error("MAT, NPZ, NPY, CSV 파일만 지원합니다.");
        }

        const formData = new FormData();

        formData.append("eeg", file);

        if (analysis !== undefined) {
            formData.append("analysis", analysis);
        }

        return formData;
    }

    // 저장 기록 ID 검사
    const id = (value) => {
        if (
            typeof value !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
        ) {
            throw new Error("유효하지 않은 분석 기록 ID입니다.");
        }

        return encodeURIComponent(value);
    };

    return {
        auth,
        ensureAuth,
        watchAuth: (callback) => onAuthStateChanged(auth, callback),

        // 서버 상태 확인
        health: () =>
            call("/health", { publicRoute: true }),

        modelHealth: () =>
            call(EEG + "/health", { publicRoute: true }),

        // EEG 시각화 미리보기
        preview: (file, signal) =>
            call(EEG + "/visualization", {
                method: "POST",
                body: multipart(file),
                signal
            }),

        // EEG 업로드 및 시각화 결과 저장
        save: (file, signal) =>
            call(EEG + "/assessments/visualization", {
                method: "POST",
                body: multipart(file),
                signal
            }),

        // CNN 분석 요청
        assessCnn: (file, signal) =>
            call(EEG + "/assessments", {
                method: "POST",
                body: multipart(file, "cnn"),
                signal
            }),

        // 저장된 분석 기록의 기본 정보
        metadata: (value) =>
            call(EEG + "/assessments/" + id(value)),

        // 저장된 분석 기록의 시각화 데이터
        visualization: (value) =>
            call(EEG + "/assessments/" + id(value) + "/visualization"),

        // 필요한 시각화 데이터만 개별 조회
        section: (value, sectionName) => {
            if (
                ![
                    "waveform",
                    "electrodes",
                    "frequency",
                    "spectrogram",
                    "trials"
                ].includes(sectionName)
            ) {
                throw new Error("잘못된 시각화 항목입니다.");
            }

            return call(
                EEG + "/assessments/" + id(value) +
                "/visualization/" + sectionName
            );
        },

        // 두 분석 기록 비교
        compare: (beforeId, afterId, sameParticipantAndProtocol) => {
            id(beforeId);
            id(afterId);

            if (
                beforeId.toLowerCase() === afterId.toLowerCase() ||
                sameParticipantAndProtocol !== true
            ) {
                throw new Error(
                    "서로 다른 기록이며 동일 대상과 측정 조건인지 확인해야 합니다."
                );
            }

            return call(EEG + "/comparisons", {
                method: "POST",
                body: {
                    beforeId,
                    afterId,
                    sameParticipantAndProtocol
                }
            });
        },

        // 사전에 검증된 512개 특성값 전용 FMA 요청
        // 원시 EEG 데이터는 직접 전달하지 않음
        fma: (features) => {
            if (
                !Array.isArray(features) ||
                features.length !== 512 ||
                !features.every(Number.isFinite)
            ) {
                throw new Error("검증된 512개 특성값이 필요합니다.");
            }

            return call(EEG + "/fma", {
                method: "POST",
                body: { features }
            });
        }
    };
}
