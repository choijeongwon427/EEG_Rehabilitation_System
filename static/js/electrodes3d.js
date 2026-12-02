// =====================================
// 3D 전극 시각화 (Three.js)
// 좌표 변환은 sdk/chart-adapters.mjs의 electrodes()를 사용한다.
// RAS 좌표를 Three.js(Y-up)로 바꾸므로 전방은 -Z, 오른쪽은 +X이다.
// =====================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { electrodes } from "./sdk/chart-adapters.mjs";

const COLOR_LOW = new THREE.Color("#C5D6C0");
const COLOR_HIGH = new THREE.Color("#3A5A3D");

// 시점별 카메라 방향 (머리 중심에서 바라보는 방향 벡터)
const VIEWS = {
    top: [0, 0.96, 0.28],   // 위쪽·약간 뒤: 전방이 화면 위, 오른쪽이 화면 오른쪽
    front: [0, 0.15, -1],   // 앞에서 (피험자의 오른쪽이 화면 왼쪽에 보임)
    back: [0, 0.15, 1],
    left: [-1, 0.15, 0],
    right: [1, 0.15, 0]
};

// 글자 스프라이트 (항상 카메라를 향함)
function makeLabel(text, color, width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 64;

    const ctx = canvas.getContext("2d");
    ctx.font = "bold 34px 'Noto Sans KR', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, 64, 32);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false
    });

    const sprite = new THREE.Sprite(material);
    sprite.scale.set(width, height, 1);

    return sprite;
}

// container: 3D 캔버스를 넣을 요소, data: visualization.visualization_3d
export function createElectrodeView(container, data) {
    const t = data.time_window_intensity;

    // 전극 위치로 머리 반지름 추정
    const first = electrodes(data, 0, true);

    const radius =
        first.reduce(function (sum, p) {
            return sum + Math.hypot(p.position[0], p.position[1], p.position[2]);
        }, 0) / first.length;

    // ----- 장면 -----
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(40, 1, radius * 0.05, radius * 30);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";

    container.style.position = "relative";
    container.appendChild(canvas);

    scene.add(new THREE.AmbientLight(0xffffff, 1.9));

    const sun = new THREE.DirectionalLight(0xffffff, 1.3);
    sun.position.set(2, 3, 2);
    scene.add(sun);

    // ----- 머리 (단순 구형 모델) -----
    const head = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.97, 48, 32),
        new THREE.MeshLambertMaterial({ color: 0xf4f8f2 })
    );
    scene.add(head);

    const grid = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.972, 24, 16),
        new THREE.MeshBasicMaterial({
            color: 0xc9d6c5,
            wireframe: true,
            transparent: true,
            opacity: 0.55
        })
    );
    scene.add(grid);

    // ----- 방향 글자 (앞 / 좌 / 우) -----
    const dirLabels = [
        ["앞", [0, 0, -radius * 1.32]],
        ["좌", [-radius * 1.32, 0, 0]],
        ["우", [radius * 1.32, 0, 0]]
    ];

    dirLabels.forEach(function (item) {
        const label = makeLabel(item[0], "#526B50", radius * 0.34, radius * 0.17);
        label.position.set(item[1][0], item[1][1], item[1][2]);
        scene.add(label);
    });

    // ----- 전극 구슬 + 채널 이름 -----
    const markers = [];
    const markerByChannel = new Map();
    const markerGeometry = new THREE.SphereGeometry(radius * 0.06, 20, 14);

    first.forEach(function (p) {
        const mesh = new THREE.Mesh(
            markerGeometry,
            new THREE.MeshBasicMaterial({ color: COLOR_LOW.clone() })
        );

        mesh.position.set(p.position[0], p.position[1], p.position[2]);
        mesh.userData.channel = p.channel;
        mesh.userData.rms = null;

        scene.add(mesh);
        markers.push(mesh);
        markerByChannel.set(p.channel, mesh);

        const label = makeLabel(p.channel, "#34483B", radius * 0.34, radius * 0.17);
        label.position.set(
            p.position[0] * 1.16,
            p.position[1] * 1.16 + radius * 0.05,
            p.position[2] * 1.16
        );
        scene.add(label);
    });

    // ----- 카메라 조작 (회전, 확대/축소) -----
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = radius * 2;
    controls.maxDistance = radius * 8;

    // ----- 마우스를 올리면 절대 RMS(μV) 표시 -----
    const tip = document.createElement("div");
    tip.style.cssText =
        "position:absolute;display:none;pointer-events:none;background:#fff;" +
        "border:1px solid #DCE5D9;border-radius:6px;padding:4px 8px;" +
        "font-size:11px;color:#34483B;white-space:nowrap;z-index:2;";
    container.appendChild(tip);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let currentTime = t.window_centers_sec[0];

    canvas.addEventListener("pointermove", function (event) {
        const rect = canvas.getBoundingClientRect();

        pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);

        // 머리 뒤쪽에 가려진 전극은 제외하기 위해 머리도 함께 검사
        const hit = raycaster.intersectObjects(markers.concat([head]), false)[0];

        if (hit && hit.object !== head) {
            const rms = hit.object.userData.rms;

            tip.textContent =
                hit.object.userData.channel + " · " +
                currentTime.toFixed(3) + "초 · RMS " +
                (Number.isFinite(rms) ? Number(rms.toPrecision(4)) : "--") + " μV";

            tip.style.left = (event.clientX - rect.left + 12) + "px";
            tip.style.top = (event.clientY - rect.top + 12) + "px";
            tip.style.display = "block";
        } else {
            tip.style.display = "none";
        }
    });

    canvas.addEventListener("pointerleave", function () {
        tip.style.display = "none";
    });

    // ----- 그리기 -----
    function render() {
        renderer.render(scene, camera);
    }

    controls.addEventListener("change", render);

    function resize() {
        const w = container.clientWidth;
        const h = container.clientHeight;

        if (w === 0 || h === 0) return;

        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        render();
    }

    new ResizeObserver(resize).observe(container);

    // k번째 시간 구간의 색 갱신
    function setWindow(k) {
        const normalized = electrodes(data, k, true);   // 세션 내부 상대 강도 0~1
        const absolute = electrodes(data, k, false);    // 절대 RMS (μV)

        currentTime = t.window_centers_sec[k];

        normalized.forEach(function (p, i) {
            const mesh = markerByChannel.get(p.channel);

            const v = Number.isFinite(p.value)
                ? Math.min(1, Math.max(0, p.value))
                : 0;

            mesh.material.color.copy(COLOR_LOW).lerp(COLOR_HIGH, v);
            mesh.scale.setScalar(0.8 + 0.6 * v);
            mesh.userData.rms = absolute[i].value;
        });

        render();
    }

    // 시점 변경
    function setView(name) {
        const v = VIEWS[name] || VIEWS.top;
        const direction = new THREE.Vector3(v[0], v[1], v[2]).normalize();

        camera.position.copy(direction.multiplyScalar(radius * 3.6));
        camera.lookAt(0, 0, 0);

        controls.target.set(0, 0, 0);
        controls.update();
        render();
    }

    return { setWindow: setWindow, setView: setView, resize: resize };
}