"""Allow only anonymous, fixed GET pages in an optional offline download."""

from hashlib import sha256
from pathlib import Path

from flask import Response, current_app, jsonify, render_template, request

from wolfworks.file_formats.formats import FILE_FORMATS
from . import core_bp


PAGES = (
    "/", "/?view=favorites", "/?view=recent", "/offline/", "/projects/",
    "/plc/", "/plc/register-decoder/", "/electrical/", "/electrical/unit-converter/",
    "/electrical/analog-scaling/", "/file-formats/", "/file-formats/json/",
    "/file-formats/csv/", "/file-formats/reference/",
    *(f"/file-formats/reference/{key}/" for key in FILE_FORMATS),
)
ASSETS = (
    "images/wolfworks.webp", "images/hexagons.svg",
    "images/wolfworks-192.png", "images/wolfworks-512.png",
    *(f"css/{name}.css" for name in (
        "style", "shell", "directory", "electrical", "local_tools", "projects", "reports", "file_formats",
    )),
    *(f"js/{name}.js" for name in (
        "theme", "tool_search", "results", "plc_io", "analog_scaling", "format_filter", "offline",
    )),
    *(f"js/{name}.mjs" for name in (
        "calculations", "projects", "workspace_dialog", "project_templates", "save_calculation",
        "plc_projects", "plc_csv", "file_data", "file_editor", "local_tools", "registers", "units", "reports",
    )),
)


def is_offline_download(response):
    return (
        request.method == "GET" and request.headers.get("X-Toolkit-Offline") == "install"
        and request.full_path.removesuffix("?") in PAGES
        and not request.headers.get("Cookie") and not request.headers.get("Authorization")
        and response.status_code == 200 and response.mimetype == "text/html"
        and "Set-Cookie" not in response.headers
    )


@core_bp.get("/offline/")
def offline():
    return render_template("offline.html")


@core_bp.get("/manifest.webmanifest")
def manifest():
    result = jsonify(
        id="/", name="WolfWorks Engineering Toolkit", short_name="WolfWorks",
        description="Engineering calculations, PLC I/O and local projects.",
        start_url="/", scope="/", display="standalone", theme_color="#171719",
        background_color="#111113",
        icons=[{"src": f"/static/images/wolfworks-{size}.png", "sizes": f"{size}x{size}",
                "type": "image/png", "purpose": "any"} for size in (192, 512)],
    )
    result.mimetype = "application/manifest+json"
    return result


@core_bp.get("/service-worker.js")
def worker():
    # A change to a page, its data, or an included asset changes the worker
    # script so browsers install an independent new cache before replacing it.
    root = Path(current_app.root_path)
    digest = sha256()
    files = [root / "static" / asset for asset in ASSETS]
    files.extend((root / "templates").rglob("*.*"))
    files.extend(root.glob("**/*.py"))
    for path in sorted(files):
        if path.is_file() and not path.is_symlink():
            digest.update(path.relative_to(root).as_posix().encode())
            digest.update(path.read_bytes())
    script = render_template(
        "service-worker.js", version=digest.hexdigest()[:20], pages=PAGES,
        assets=["/static/" + asset for asset in ASSETS] + ["/manifest.webmanifest"],
    )
    return Response(script, mimetype="application/javascript")
