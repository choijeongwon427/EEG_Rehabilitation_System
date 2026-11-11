
document.addEventListener("DOMContentLoaded", function () {
    const video = document.getElementById("brainVideo");
    const gif = document.getElementById("brainGif");
    const errorMessage = document.getElementById("mediaError");

    if (!video || !gif) return;

    // MP4 재생 실패 시 GIF로 전환
    video.addEventListener("error", function () {
        video.style.display = "none";
        gif.style.display = "block";

        if (errorMessage) {
            errorMessage.style.display = "block";
        }
    });

    // GIF 파일도 불러오지 못하면 안내
    gif.addEventListener("error", function () {
        gif.style.display = "none";

        if (errorMessage) {
            errorMessage.textContent =
                "MP4와 GIF 파일을 모두 불러오지 못했습니다.";
            errorMessage.style.display = "block";
        }
    });
});
