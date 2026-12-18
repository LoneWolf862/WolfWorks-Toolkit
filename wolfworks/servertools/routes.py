from flask import jsonify, render_template, request

from . import servertools_bp
from .calculations import COMMON_VOLTS, MAX_ROWS, calculate_plan, display
from .ups import MAX_CURVE_LENGTH, MAX_LOAD, MAX_POINTS, PROFILES, calculate_ups


DEFAULTS = {
    "voltage": "120", "circuit_amps": "20", "limit_percent": "80",
    "power_factor": "0.95", "headroom": "20", "rate": "0.12",
}
EMPTY_ROW = {"name": "", "quantity": "1", "watts": "", "peak": "", "hours": "24"}
EXAMPLE = [
    dict(name="Storage server", quantity="1", watts="180", peak="300", hours="24"),
    dict(name="Compute node", quantity="2", watts="125", peak="240", hours="24"),
    dict(name="PoE switch", quantity="1", watts="70", peak="100", hours="24"),
    dict(name="Workstation", quantity="1", watts="250", peak="450", hours="8"),
]
UPS_DEFAULTS = {
    "profile": "9px2200", "typical": "750", "peak": "1330", "power_factor": "0.95",
    "headroom": "20", "shutdown": "5", "reduction": "0", "rated_w": "", "rated_va": "",
    "curve": "", "battery_wh": "", "efficiency": "",
}


@servertools_bp.after_request
def no_cache(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


def submitted_rows():
    columns = {field: request.form.getlist(field) for field in EMPTY_ROW}
    size = len(columns["name"])
    if not 1 <= size <= MAX_ROWS or any(len(values) != size for values in columns.values()):
        raise ValueError(f"Submit 1 to {MAX_ROWS} complete equipment rows.")
    return [{field: values[i].strip() for field, values in columns.items()} for i in range(size)]


@servertools_bp.route("/", methods=["GET", "POST"])
def index():
    request.max_content_length = 128 * 1024
    blank = request.method == "GET" and request.args.get("empty") == "1"
    settings = DEFAULTS
    rows = [EMPTY_ROW] if blank else EXAMPLE
    plan = error = None
    try:
        if request.method == "POST":
            settings = {key: request.form.get(key, "").strip() for key in DEFAULTS}
            rows = [EMPTY_ROW]
            rows = submitted_rows()
        if not blank:
            plan = calculate_plan(rows, settings)
    except ValueError as exc:
        error = str(exc)

    if plan and request.method == "POST" and request.form.get("export") == "json":
        response = jsonify(type="wolfworks.rack", version=1, settings=settings, equipment=rows)
        response.headers["Content-Disposition"] = 'attachment; filename="power-plan.rack.json"'
        return response

    return render_template(
        "servertools/index.html", settings=settings, rows=rows, plan=plan, error=error,
        empty_row=EMPTY_ROW, max_rows=MAX_ROWS, common_volts=COMMON_VOLTS, fmt=display,
    )


@servertools_bp.route("/ups-runtime/", methods=["GET", "POST"])
def ups_runtime():
    request.max_content_length = 16 * 1024
    values = UPS_DEFAULTS.copy()
    from_rack = request.form.get("from_rack") == "1"
    if request.method == "POST":
        # Only carry the aggregate loads and capacity assumptions across the two forms.
        fields = ("typical", "peak", "power_factor", "headroom") if from_rack else UPS_DEFAULTS
        values.update({key: request.form.get(key, "").strip() for key in fields})

    result = error = None
    try:
        result = calculate_ups(values)
    except ValueError as exc:
        error = str(exc)
    return render_template(
        "servertools/ups.html", values=values, from_rack=from_rack, result=result,
        error=error, profiles=PROFILES, max_load=MAX_LOAD, max_points=MAX_POINTS,
        max_curve_length=MAX_CURVE_LENGTH, fmt=display,
    )
