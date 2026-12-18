import csv
from io import StringIO

from flask import Response, render_template, request

from . import networking_bp
from .calculations import (
    MAX_VLANS, Block, integer, parse_address, plan_vlans, size_lan, split_network,
)


PAGE_SIZE = 16
CSV_LIMIT = 4096
SAMPLE_VLANS = [("10", "Office", "50"), ("20", "Controls", "20"), ("30", "Guests", "100")]


@networking_bp.before_request
def limit_request_size():
    request.max_content_length = 64 * 1024


@networking_bp.after_request
def no_cache(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _form(**sample):
    if request.method == "GET":
        return sample
    return {field: request.form.get(field, "").strip() for field in sample}


def _csv(filename, header, rows):
    buffer = StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(header)
    writer.writerows(rows)
    return Response(
        buffer.getvalue(), content_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'},
    )


def _csv_label(name):
    # Do not let a user-entered VLAN name become a spreadsheet formula.
    return "'" + name if name.startswith(("=", "+", "-", "@")) else name


@networking_bp.route("/", methods=["GET", "POST"])
def index():
    fields = _form(network="192.168.10.37/26")
    try:
        address, network = parse_address(fields["network"])
    except ValueError as exc:
        return render_template("networking/analyze.html", fields=fields, error=str(exc))
    return render_template(
        "networking/analyze.html", fields=fields,
        address=address, block=Block(network), bits=f"{int(address):032b}",
    )


@networking_bp.route("/subnets/", methods=["GET", "POST"])
def subnets():
    fields = _form(network="192.168.10.0/24", target="4")
    try:
        _, parent = parse_address(fields["network"])
        split = split_network(parent, fields["target"])
        pages = (split.count + PAGE_SIZE - 1) // PAGE_SIZE
        page = integer(request.form.get("page", 1), "Page", 1, pages)
        first = (page - 1) * PAGE_SIZE
        stop = min(first + PAGE_SIZE, split.count)
    except ValueError as exc:
        return render_template("networking/subnets.html", fields=fields, error=str(exc))

    if request.form.get("export") == "csv":
        if split.count <= CSV_LIMIT:
            first, stop = 0, split.count
        rows = []
        for i in range(first, stop):
            block = split.block(i)
            rows.append([
                i + 1, "Planned" if i < split.requested else "Spare", block.network,
                block.network.netmask, block.first, block.last, block.broadcast, block.usable,
            ])
        return _csv(
            f"subnets-{first + 1}-{stop}",
            ["Number", "Status", "CIDR", "Mask", "First host", "Last host", "Broadcast", "Usable"],
            rows,
        )

    return render_template(
        "networking/subnets.html", fields=fields, split=split, page=page, pages=pages,
        first=first, stop=stop, csv_limit=CSV_LIMIT,
        blocks=[split.block(i) for i in range(first, stop)],
    )


@networking_bp.route("/hosts/", methods=["GET", "POST"])
def hosts():
    fields = _form(hosts="50", growth="20", gateway="yes", network="")
    parent = None
    try:
        lan = size_lan(fields["hosts"], fields["growth"] or 0, fields["gateway"] == "yes")
        if fields["network"]:
            _, parent = parse_address(fields["network"])
            if lan.prefix < parent.prefixlen:
                raise ValueError(f"A /{lan.prefix} LAN will not fit inside {parent}. Choose a larger parent block.")
    except ValueError as exc:
        return render_template("networking/hosts.html", fields=fields, error=str(exc))

    example = split_network(parent, f"/{lan.prefix}").block(0) if parent else None
    return render_template(
        "networking/hosts.html", fields=fields, lan=lan, parent=parent, example=example,
    )


@networking_bp.route("/vlans/", methods=["GET", "POST"])
def vlans():
    fields = _form(network="10.42.0.0/24", growth="0")
    rows = SAMPLE_VLANS
    error = plan = None
    if request.method == "POST":
        columns = [request.form.getlist(name) for name in ("vlan_id", "name", "devices")]
        if len({len(column) for column in columns}) != 1 or not 1 <= len(columns[0]) <= MAX_VLANS:
            error = f"Send 1 to {MAX_VLANS} rows with an ID, a name field and a device count."
            rows = [("", "", "")]
        else:
            rows = list(zip(*columns))
    if not error:
        try:
            _, parent = parse_address(fields["network"])
            plan = plan_vlans(parent, rows, fields["growth"] or 0)
        except ValueError as exc:
            error = str(exc)

    if plan and request.form.get("export") == "csv":
        return _csv(
            "vlan-plan",
            ["VLAN", "Name", "Devices", "Growth", "CIDR", "Subnet mask", "Gateway",
             "First device", "Last device", "Broadcast", "Spare hosts"],
            ([
                vlan.vlan_id, _csv_label(vlan.name), vlan.lan.devices, vlan.lan.growth,
                vlan.block.network, vlan.block.network.netmask, vlan.block.first,
                vlan.block.first + 1, vlan.block.last, vlan.block.broadcast, vlan.lan.spare,
            ] for vlan in plan.vlans),
        )

    return render_template(
        "networking/vlans.html", fields=fields, rows=rows, max_vlans=MAX_VLANS,
        plan=plan, error=error,
    )
