from flask import render_template

from wolfworks.core import core_bp


@core_bp.route("/")
def home():
    return render_template("index.html")


@core_bp.get("/projects/")
def projects():
    # This is a shell only. Project names, notes and backups stay in the browser.
    return render_template("projects.html")
