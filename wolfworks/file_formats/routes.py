from flask import abort, make_response, render_template, request

from . import file_formats_bp
from .formats import FILE_FORMATS


FEATURES = [
    ("Best for", "best_for"),
    ("Trade-off", "tradeoff"),
    ("Full name", "full_name"),
    ("Extensions", "extensions"),
    ("Category", "category"),
    ("Storage", "storage"),
    ("Human readable", "human_readable"),
    ("Comments in text syntax", "supports_comments"),
    ("Common uses", "common_uses"),
]


@file_formats_bp.get("/")
def index():
    return render_template("file_formats/index.html", file_formats=FILE_FORMATS)


def _editor(kind):
    # Editors have no upload or form endpoints, even when JavaScript fails.
    response = make_response(render_template("file_formats/editor.html", kind=kind))
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; connect-src 'none'; form-action 'none'; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    )
    response.headers["Cache-Control"] = "private, no-store"
    return response


@file_formats_bp.get("/json/")
def json_tools():
    return _editor("json")


@file_formats_bp.get("/csv/")
def csv_tools():
    return _editor("csv")


@file_formats_bp.get("/compare/")
def compare():
    left = request.args.get("left", "json").lower()
    partner = {"csv": "tsv", "tsv": "csv", "json": "yaml"}.get(left, "json")
    right = request.args.get("right", partner).lower()
    differences = request.args.get("differences") == "1"
    error = None
    rows = []
    if left not in FILE_FORMATS or right not in FILE_FORMATS:
        error = "Choose two formats from the catalog."
    elif left == right:
        error = "Choose two different formats to compare."
    else:
        first, second = FILE_FORMATS[left], FILE_FORMATS[right]
        for label, key in FEATURES:
            different = first[key] != second[key]
            if different or not differences:
                rows.append((label, first[key], second[key], different))
    return render_template(
        "file_formats/compare.html", file_formats=FILE_FORMATS, left=left, right=right,
        rows=rows, differences=differences, error=error,
    )


@file_formats_bp.get("/reference/")
def reference():
    return render_template("file_formats/reference.html", file_formats=FILE_FORMATS)


@file_formats_bp.get("/reference/<format_id>/")
def format_detail(format_id):
    format_id = format_id.lower()
    format_data = FILE_FORMATS.get(format_id)
    if format_data is None:
        abort(404)
    return render_template(
        "file_formats/format_detail.html", format_id=format_id,
        format_data=format_data, features=FEATURES,
    )
