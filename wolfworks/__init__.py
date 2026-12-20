import mimetypes

from flask import Flask, request

from wolfworks.extensions import db, migrate
from wolfworks.electrical.formatting import format_engineering


def create_app(test_config=None):
    # Some Windows installations still serve the app icon as octet-stream.
    mimetypes.add_type("image/webp", ".webp")
    app = Flask(__name__)

    # Database configuration
    app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///wolfworks.db"
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

    # Allow configuration overrides for testing
    if test_config is not None:
        app.config.update(test_config)

    db.init_app(app)
    migrate.init_app(app, db)

    # Jinja filters
    app.jinja_env.filters["engineering"] = format_engineering

    # Blueprints
    from wolfworks.core import core_bp
    from wolfworks.core.offline import is_offline_download
    app.register_blueprint(core_bp)

    from wolfworks.electrical import electrical_bp
    app.register_blueprint(electrical_bp)

    from wolfworks.plc import plc_bp
    app.register_blueprint(plc_bp)

    from wolfworks.networking import networking_bp
    app.register_blueprint(networking_bp)

    from wolfworks.servertools import servertools_bp
    app.register_blueprint(servertools_bp)

    from wolfworks.file_formats import file_formats_bp
    app.register_blueprint(file_formats_bp)

    @app.after_request
    def private_pages(response):
        # A shared proxy must never reuse a calculation, export, or error page.
        if request.endpoint != "static":
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
            if is_offline_download(response):
                response.headers["X-Toolkit-Offline"] = "shell"
                response.headers["Cache-Control"] = "private, max-age=0, must-revalidate"
                response.vary.add("X-Toolkit-Offline")
        # The Projects page can reopen an existing calculator with a same-site
        # POST. Local editors have no reason to send a form or fetch any data.
        if request.endpoint in {
            "core.projects", "plc.index", "plc.register_decoder", "electrical.unit_converter",
            "file_formats.json_tools", "file_formats.csv_tools",
        }:
            forms = "'self'" if request.endpoint == "core.projects" else "'none'"
            response.headers["Content-Security-Policy"] = (
                f"default-src 'self'; connect-src 'none'; form-action {forms}; "
                "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
            )
        return response

    return app
