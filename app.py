import os
import mimetypes
from flask import Flask, render_template, url_for

# .mjs 파일을 JavaScript 모듈로 인식하도록 등록 (브라우저가 ES 모듈로 읽으려면 필요)
mimetypes.add_type("text/javascript", ".mjs")

app = Flask(__name__)

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/result")
def result():
    video_folder = os.path.join(app.static_folder, "videos")

    mp4_path = os.path.join(video_folder, "brain_activation.mp4")
    gif_path = os.path.join(video_folder, "brain_activation.gif")

    media_url = None
    media_type = None

    if os.path.isfile(mp4_path):
        media_url = url_for(
            "static",
            filename="videos/brain_activation.mp4"
        )
        media_type = "mp4"

    elif os.path.isfile(gif_path):
        media_url = url_for(
            "static",
            filename="videos/brain_activation.gif"
        )
        media_type = "gif"

    return render_template(
        "result.html",
        media_url=media_url,
        media_type=media_type
    )


@app.route("/compare")
def compare():
    return render_template("compare.html")


if __name__ == "__main__":
    app.run(debug=True)