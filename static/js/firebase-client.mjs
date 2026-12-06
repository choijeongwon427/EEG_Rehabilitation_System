// =====================================
// EEG API 클라이언트 (로그인 없음)
// 백엔드에서 로그인과 토큰 기능을 제거했다. (2026-12-06)
// 다른 파일의 import 경로가 바뀌지 않도록 파일 이름은 그대로 둔다.
// =====================================

import { makeClient } from "./sdk/eeg-api.mjs";

// 공통 API 클라이언트
export const eegClient = makeClient();

// 로그인이 없으므로 이 브라우저 전체를 한 사용자로 본다.
// 기존 코드가 user.uid로 기록 목록을 찾기 때문에 고정값을 쓴다.
const LOCAL_USER = { uid: "local" };

const RECORD_PREFIX = "eegSavedRecords:";
const LOCAL_KEY = RECORD_PREFIX + LOCAL_USER.uid;

// 예전 익명 로그인 시절의 기록 목록을 하나로 합친다.
function mergeOldRecords() {
    try {
        let merged = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");

        if (!Array.isArray(merged)) merged = [];

        const oldKeys = [];

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);

            if (key && key.startsWith(RECORD_PREFIX) && key !== LOCAL_KEY) {
                oldKeys.push(key);
            }
        }

        if (!oldKeys.length) return;

        oldKeys.forEach((key) => {
            const records = JSON.parse(localStorage.getItem(key) || "[]");

            if (Array.isArray(records)) {
                merged = merged.concat(records);
            }
        });

        // 같은 ID는 하나만 남기고 최신순으로 정렬
        const seen = new Set();

        merged = merged
            .filter((record) => {
                if (!record || typeof record.id !== "string") return false;
                if (seen.has(record.id)) return false;
                seen.add(record.id);
                return true;
            })
            .sort((a, b) =>
                String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || ""))
            )
            .slice(0, 100);

        localStorage.setItem(LOCAL_KEY, JSON.stringify(merged));
        oldKeys.forEach((key) => localStorage.removeItem(key));
    } catch (error) {
        console.error("기존 기록 목록 정리 실패:", error);
    }
}

mergeOldRecords();

// 기존 코드 호환용: 로그인 대기 없이 바로 끝난다.
eegClient.ensureAuth = async () => LOCAL_USER;

export const authReady = Promise.resolve(LOCAL_USER);