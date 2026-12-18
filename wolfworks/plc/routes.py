"""Serve the local project editor. PLC point data stays in the browser."""

import json

import click
from flask import make_response, render_template

from . import plc_bp
from .models import IOPoint


@plc_bp.get("/")
def index():
    response = make_response(render_template("plc/index.html"))
    # Even if a script fails, forms and project files must never be posted.
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; connect-src 'none'; form-action 'none'; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@plc_bp.cli.command("export-legacy")
@click.argument("destination", type=click.Path(dir_okay=False, path_type=str))
def export_legacy(destination):
    """Save the old shared SQLite list privately as a browser-importable project."""
    fields = [column.name for column in IOPoint.__table__.columns if column.name != "id"]
    points = [
        {field: getattr(point, field) for field in fields}
        for point in IOPoint.query.order_by(IOPoint.id)
    ]
    project = {"version": 1, "name": "Legacy I/O", "points": points}
    try:
        payload = json.dumps(project, indent=2, ensure_ascii=False, allow_nan=False)
        with open(destination, "x", encoding="utf-8") as output:
            output.write(payload + "\n")
    except FileExistsError as exc:
        raise click.ClickException("File already exists. Choose a new filename.") from exc
    except (ValueError, OSError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(f"Exported {len(points)} I/O points. Keep this file private.")
