// =====================================
// 3D 뇌 시각화(cortical_3d) 브라우저 보관
// cortical_3d.html은 업로드 직후 응답에만 들어 있고,
// ID로 다시 불러오는 응답에는 없어서 이 브라우저의 IndexedDB에 보관한다.
// 크기가 커서(약 8MB) sessionStorage/localStorage에는 넣지 않는다.
// =====================================

const DB_NAME = "eegCortical3d";
const STORE = "views";
const ORDER_KEY = "eegCortical3dOrder";
const MAX_VIEWS = 10;

function openDb() {
    return new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) {
            reject(new Error("이 브라우저는 IndexedDB를 지원하지 않습니다."));
            return;
        }

        const request = indexedDB.open(DB_NAME, 1);

        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE, { keyPath: "id" });
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function runStore(mode, work) {
    return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        const request = work(store);

        tx.oncomplete = () => {
            db.close();
            resolve(request ? request.result : undefined);
        };

        tx.onerror = () => {
            db.close();
            reject(tx.error);
        };
    }));
}

function readOrder() {
    try {
        const order = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]");
        return Array.isArray(order) ? order : [];
    } catch {
        return [];
    }
}

// 업로드 응답의 cortical_3d를 결과 ID로 보관한다. (최근 10개만 유지)
export async function saveCortical(id, cortical) {
    if (!id || !cortical || typeof cortical.html !== "string" || !cortical.html) {
        return false;
    }

    const { html, ...meta } = cortical;

    await runStore("readwrite", (store) =>
        store.put({ id, html, meta, savedAt: new Date().toISOString() })
    );

    const order = [id, ...readOrder().filter((value) => value !== id)];
    const removed = order.slice(MAX_VIEWS);

    localStorage.setItem(ORDER_KEY, JSON.stringify(order.slice(0, MAX_VIEWS)));

    for (const oldId of removed) {
        await runStore("readwrite", (store) => store.delete(oldId));
    }

    return true;
}

// 결과 ID로 보관된 3D 뇌 시각화를 꺼낸다. 없으면 null
export async function loadCortical(id) {
    if (!id) return null;

    const item = await runStore("readonly", (store) => store.get(id));

    return item || null;
}