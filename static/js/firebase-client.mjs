
import { makeClient } from "./sdk/eeg-api.mjs";

// 기존 Firebase 설정 유지
const firebaseConfig = {
    apiKey: "AIzaSyDTI9wLAuAx1VhdudQEkoXntkD_t93iAho",
    authDomain: "sinusitis.firebaseapp.com",
    projectId: "sinusitis",
    storageBucket: "sinusitis.firebasestorage.app",
    messagingSenderId: "816225201879",
    appId: "1:816225201879:web:ff2570f43c6ded3fea8a92"
};

// 공통 API 클라이언트 생성
export const eegClient = makeClient(firebaseConfig);

// 페이지에서 인증 완료를 기다릴 때 사용
export const authReady = eegClient.ensureAuth();

// 인증 상태 확인용
export const auth = eegClient.auth;